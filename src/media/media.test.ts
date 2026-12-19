import sharp from 'sharp';
import { expect, it } from 'vitest';
import { photoMetadata, videoMetadata, withFileName } from './metadata';
import { readMp4Info, scrubMp4 } from './mp4';

it('不拿上传日期替代缺失的拍摄时间；保留 EXIF 当地时间和私有坐标', async () => {
  const image = sharp({ create: { width: 8, height: 8, channels: 3, background: 'white' } });
  const bare = await image.jpeg().toBuffer();
  expect(await photoMetadata(bare)).toEqual({ takenAtSource: 'unknown' });
  const tagged = await image.withExif({
    IFD2: { DateTimeOriginal: '2020:02:29 00:03:04' },
    IFD3: {
      GPSLatitude: '22/1 30/1 0/1', GPSLatitudeRef: 'S',
      GPSLongitude: '114/1 30/1 0/1', GPSLongitudeRef: 'E',
    },
  }).jpeg().toBuffer();
  expect(await photoMetadata(tagged)).toEqual({
    takenAtSource: 'exif', takenAt: { value: '2020-02-29T00:03' }, originalGeo: { lat: -22.5, lng: 114.5 },
  });
});

function box(type: string, ...parts: Buffer[]) {
  const result = Buffer.concat([Buffer.alloc(8), ...parts]);
  result.writeUInt32BE(result.length);
  result.write(type, 4, 'latin1');
  return result;
}

function fixture() {
  const ticks = Date.parse('2020-01-01T23:59:59Z') / 1000 + 2082844800;
  const mvhd = Buffer.alloc(100);
  mvhd.writeUInt32BE(ticks, 4);
  mvhd.writeUInt32BE(ticks, 8);
  mvhd.writeUInt32BE(1000, 12);
  mvhd.writeUInt32BE(2500, 16);
  const tkhd = Buffer.alloc(96);
  tkhd[0] = 1;
  tkhd.writeBigUInt64BE(BigInt(ticks), 4);
  tkhd.writeBigUInt64BE(BigInt(ticks), 12);
  const entry = Buffer.alloc(78);
  entry.writeUInt16BE(640, 24);
  entry.writeUInt16BE(480, 26);
  const stsd = box('stsd', Buffer.from('0000000000000001', 'hex'), box('hvc1', entry));
  const handler = Buffer.alloc(24);
  handler.write('vide', 8);
  const track = box('trak', box('tkhd', tkhd),
    box('mdia', box('mdhd', mvhd.subarray(0, 24)), box('hdlr', handler),
      box('minf', box('stbl', stsd))));
  const metadata = box('udta', box('©xyz', Buffer.from('+22.3333+114.5555/')));
  return Buffer.concat([box('moov', box('mvhd', mvhd), track, metadata), box('mdat', Buffer.from('sample'))]);
}

it('视频时间只能算大约，分享副本去掉定位和 32/64 位时间戳，不改变偏移或原件', () => {
  const original = fixture();
  const info = readMp4Info(original);
  expect(info).toMatchObject({ width: 640, height: 480, videoCodec: 'hvc1', durationS: 2.5 });
  // 容器时间是世界时 2020-01-01 23:59:59；定位在东经 114.5°（约 UTC+8），当地已经是 1 月 2 日早上。
  expect(videoMetadata(info)).toEqual({
    takenAtSource: 'file', takenAt: { value: '2020-01-02', approx: true }, originalGeo: { lat: 22.3333, lng: 114.5555 },
  });
  // 没有定位时推不出时区，只能用世界时的日期，同样只算大约。
  expect(videoMetadata({ createdAt: info.createdAt }).takenAt).toEqual({ value: '2020-01-01', approx: true });
  const { bytes, ok } = scrubMp4(original);
  expect(ok).toBe(true);
  const cleaned = Buffer.from(bytes);
  expect(cleaned.length).toBe(original.length);
  expect(cleaned.indexOf('sample')).toBe(original.indexOf('sample'));
  expect(cleaned.includes('114.5555')).toBe(false);
  for (const [type, size] of [['mvhd', 8], ['mdhd', 8], ['tkhd', 16]] as const) {
    const offset = original.indexOf(type) + 8;
    expect(cleaned.subarray(offset, offset + size)).toEqual(Buffer.alloc(size));
  }
  expect(videoMetadata(readMp4Info(bytes)).takenAtSource).toBe('unknown');
  expect(original.equals(fixture())).toBe(true);
});

it('截断、未知结构、单独的数据轨道不允许分享', () => {
  const data = fixture();
  const track = fixture();
  track.write('meta', track.indexOf('vide'));
  for (const input of [data.subarray(0, -1), Buffer.concat([data, box('exif')]), track]) {
    expect(scrubMp4(input)).toEqual({ bytes: new Uint8Array(), ok: false });
  }
});

const blank = () => sharp({ create: { width: 8, height: 8, channels: 3, background: 'white' } });
const xmp = (attrs: string) => '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
  + '<rdf:Description rdf:about="" xmlns:exif="http://ns.adobe.com/exif/1.0/" xmlns:xmp="http://ns.adobe.com/xap/1.0/"'
  + ` xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" ${attrs}/></rdf:RDF></x:xmpmeta>`;

it('拍摄时间按顺序取：原始时间、内容日期、数字化时间、卫星日期；墙上时间不换算时区', async () => {
  const taken = async (image: ReturnType<typeof sharp>) => (await photoMetadata(await image.jpeg().toBuffer())).takenAt;
  // 相机原始时间优先，带时区偏移也按墙上时间记。
  expect(await taken(blank().withExif({
    IFD2: { DateTimeOriginal: '2021:05:20 18:30:12', OffsetTimeOriginal: '+09:00', DateTimeDigitized: '2022:01:01 00:00:00' },
  }).withXmp(xmp('photoshop:DateCreated="1998-05"')))).toEqual({ value: '2021-05-20T18:30' });
  // 扫描件：数字化时间是扫描那天，内容日期（只到月）更接近事情发生的时候。
  expect(await taken(blank().withExif({ IFD2: { DateTimeDigitized: '2024:02:02 10:11:12' } })
    .withXmp(xmp('photoshop:DateCreated="1998-05"')))).toEqual({ value: '1998-05' });
  expect(await taken(blank().withXmp(xmp('photoshop:DateCreated="1998"')))).toEqual({ value: '1998' });
  expect(await taken(blank().withExif({ IFD2: { DateTimeDigitized: '2024:02:02 10:11:12' } })))
    .toEqual({ value: '2024-02-02T10:11' });
  expect(await taken(blank().withXmp(xmp('exif:DateTimeOriginal="2003-04-05T06:07:08+08:00"'))))
    .toEqual({ value: '2003-04-05T06:07' });
  // 只标了 Z 的世界时换不回墙上时间：只留日期，标大约。
  expect(await taken(blank().withXmp(xmp('xmp:CreateDate="2010-06-01T23:00:00Z"'))))
    .toEqual({ value: '2010-06-01', approx: true });
  // 卫星时间是世界时：东经 114° 约 +8 小时，17:30 已经是当地第二天，只到日、大约。
  const gps = { GPSDateStamp: '2021:05:20', GPSTimeStamp: '17/1 30/1 0/1' };
  expect(await taken(blank().withExif({ IFD3: {
    ...gps, GPSLatitude: '22/1 30/1 0/1', GPSLatitudeRef: 'N', GPSLongitude: '114/1 0/1 0/1', GPSLongitudeRef: 'E',
  } }))).toEqual({ value: '2021-05-21', approx: true });
  expect(await taken(blank().withExif({ IFD3: gps }))).toEqual({ value: '2021-05-20', approx: true });
  // 写坏的、全零的时间不算；只有修改时间（DateTime）也不算拍摄时间。
  expect(await photoMetadata(await blank().withExif({
    IFD0: { DateTime: '2024:01:01 00:00:00' }, IFD2: { DateTimeOriginal: '0000:00:00 00:00:00' },
  }).jpeg().toBuffer())).toEqual({ takenAtSource: 'unknown' });
  expect(await photoMetadata(new Uint8Array([1, 2, 3]))).toEqual({ takenAtSource: 'unknown' });
});

it('文件名：相机命名写进拍摄时间（大约），微信、导出命名只当弱建议，文件里有时间时不看文件名', () => {
  const none = { takenAtSource: 'unknown' as const };
  const camera = withFileName(none, 'IMG_20210520_183012.jpg');
  expect(camera).toEqual({
    takenAtSource: 'file',
    takenAt: { value: '2021-05-20T18:30', approx: true },
    takenAtFile: { value: '2021-05-20T18:30', approx: true },
  });
  expect(camera.takenAtFile).not.toBe(camera.takenAt);
  for (const name of ['微信图片_20210520183012.jpg', 'mmexport1621506612345.jpg']) {
    const saved = withFileName(none, name);
    expect(saved.takenAt).toBeUndefined();
    expect(saved.takenAtFile).toBeUndefined();
    expect(saved.takenAtSource).toBe('unknown');
    expect(saved.fileNameHint).toMatchObject({ value: expect.stringMatching(/^2021-05-2\d$/), approx: true });
  }
  expect(withFileName(none, '海边.jpg')).toEqual(none);
  const exif = { takenAtSource: 'exif' as const, takenAt: { value: '2019-06-14T17:42' } };
  expect(withFileName(exif, 'IMG_20210520_183012.jpg')).toEqual({ ...exif, takenAtFile: { value: '2019-06-14T17:42' } });
  expect(withFileName(exif, '微信图片_20210520183012.jpg').fileNameHint).toBeUndefined();
  // 视频容器没有时间时，相机命名同样可用。
  expect(withFileName(videoMetadata({}), 'VID_20210520_183012.mp4')).toMatchObject({
    takenAtSource: 'file', takenAt: { value: '2021-05-20T18:30', approx: true },
  });
});
