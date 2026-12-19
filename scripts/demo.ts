/**
 * 生成一本本机演示用的回忆册：npm run demo:seed
 *
 * 写到 .demo/vault/（已被 git 忽略），配合 npm run dev:demo 使用，不碰真实的 vault/。
 * 照片是用 sharp 现场画出来的风景色块，不含任何真实照片。另在 .demo/samples/ 放几张样张，
 * 用来试「先放照片再识别」的记录流程：带拍摄时间与定位的、只有相机文件名的、微信保存的、
 * 只写了年月的扫描老照片，以及什么信息都没有的。
 */
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import {
  createKeyslot, deriveVaultKeys, encryptBytes, encryptJson, generateMasterKey, randomHex, utf8, wipe,
} from '../src/crypto';
import { nowIso } from '../src/model/clock';
import {
  addMedia, addVisit, createAlbum, createExperience, createPlace, createWish, fulfilWish, setYearReview,
  updateCouple, upsertVoice, type PlaceInput,
} from '../src/model/ops';
import {
  emptyIndex, type BlobRef, type Experience, type FuzzyDate, type FuzzyTime, type PersonId, type VaultHeader,
} from '../src/model/types';
import { commitLocal } from '../src/storage/localFiles';
import { blobPath, type FileChange } from '../src/storage/types';

const root = resolve('.demo');
const PASSPHRASES = { a: 'demo-xiaoman-sea-breeze-2019', b: 'demo-ayu-rain-shelter-2019' };

type Palette = [sky: string, glow: string, ground: string, accent: string];
const palettes: Record<string, Palette> = {
  rain: ['#5d6f84', '#a9b8c6', '#3c4654', '#e8c46a'],
  sea: ['#8fb3cf', '#f3d9b1', '#3f6f8f', '#f6efe2'],
  dusk: ['#d98b6f', '#f6c99a', '#5b4a63', '#fff1d6'],
  lake: ['#a7c4d3', '#eef2ec', '#6c8f7d', '#dfe8e2'],
  street: ['#c9b79c', '#efe2c8', '#7b6a57', '#9b3b3b'],
  sakura: ['#bcd3e6', '#f6e1e6', '#8a6f7d', '#f2b8c6'],
  snow: ['#c9d6e3', '#f4f6f8', '#8e9fb2', '#ffffff'],
  noodle: ['#8a5a3c', '#f0c48a', '#3f2a20', '#f7e6c4'],
  night: ['#1f2a44', '#5a6b8c', '#141b2b', '#f3d27a'],
};

function sceneSvg(kind: keyof typeof palettes, w: number, h: number, seed: number) {
  const [sky, glow, ground, accent] = palettes[kind];
  const r = (n: number) => ((Math.sin(seed * 9301 + n * 49297) + 1) / 2);
  const horizon = h * (0.55 + r(1) * 0.15);
  const sunX = w * (0.2 + r(2) * 0.6);
  const hills = Array.from({ length: 5 }, (_, i) => {
    const x = (i / 4) * w;
    return `${x},${horizon - r(i + 3) * h * 0.12}`;
  }).join(' ');
  const dots = kind === 'rain' || kind === 'snow'
    ? Array.from({ length: 70 }, (_, i) => `<circle cx="${r(i + 20) * w}" cy="${r(i + 90) * h}" r="${kind === 'snow' ? 3 + r(i) * 4 : 1.5}" fill="${accent}" opacity="${kind === 'snow' ? 0.85 : 0.35}"/>`).join('')
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs>
      <linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky}"/><stop offset="1" stop-color="${glow}"/></linearGradient>
      <radialGradient id="g" cx="${sunX / w}" cy="${(horizon - h * 0.12) / h}" r="0.45"><stop offset="0" stop-color="${accent}" stop-opacity="0.9"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient>
      <filter id="n"><feTurbulence baseFrequency="0.9" numOctaves="2" seed="${seed}"/><feColorMatrix values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0.08 0"/></filter>
    </defs>
    <rect width="${w}" height="${h}" fill="url(#s)"/>
    <rect width="${w}" height="${h}" fill="url(#g)"/>
    <circle cx="${sunX}" cy="${horizon - h * 0.12}" r="${h * 0.06}" fill="${accent}" opacity="0.9"/>
    <polygon points="0,${h} ${hills} ${w},${h}" fill="${ground}" opacity="0.55"/>
    <rect y="${horizon}" width="${w}" height="${h - horizon}" fill="${ground}"/>
    <path d="M0 ${horizon + 12} Q ${w / 2} ${horizon - 6} ${w} ${horizon + 10}" stroke="${glow}" stroke-width="3" fill="none" opacity="0.4"/>
    ${dots}
    <rect width="${w}" height="${h}" filter="url(#n)"/>
  </svg>`;
}

async function render(kind: keyof typeof palettes, w: number, h: number, seed: number) {
  const svg = Buffer.from(sceneSvg(kind, w, h, seed));
  const view = await sharp(svg).jpeg({ quality: 84 }).toBuffer();
  const thumb = await sharp(view).resize(480, 480, { fit: 'inside' }).jpeg({ quality: 78 }).toBuffer();
  return { view, thumb };
}

const changes: FileChange[] = [];

async function main() {
  await rm(join(root, 'vault'), { recursive: true, force: true });
  await mkdir(join(root, 'vault'), { recursive: true });
  const now = nowIso();
  const index = emptyIndex(now, ['小满', '阿屿']);
  const master = generateMasterKey();
  const header: VaultHeader = {
    schema: 1,
    keyslots: [await createKeyslot(master, PASSPHRASES.a, 'a'), await createKeyslot(master, PASSPHRASES.b, 'b')],
  };
  const keys = await deriveVaultKeys(master);
  wipe(master);

  async function blob(bytes: Uint8Array, mime: string): Promise<BlobRef> {
    const id = randomHex();
    changes.push({ area: 'vault', path: blobPath(id), data: await encryptBytes(keys.blob, bytes, `blob:${id}`) });
    return { id, size: bytes.length, mime };
  }

  const d = (value: string, extra: Partial<FuzzyDate> = {}): FuzzyDate => ({ value, ...extra });
  const t = (start?: FuzzyDate, end?: FuzzyDate): FuzzyTime => ({ start, end });
  let seed = 1;

  /**
   * 有拍摄时间的照片当作相机记录（exif），同时记下 takenAtFile。
   * opts.camera：相机记录与后来改过的时间不同（例如相机慢了一小时），用来试「恢复相机时间」。
   */
  async function photo(
    visitId: string, kind: keyof typeof palettes, by: PersonId, takenAt?: FuzzyDate,
    opts: { caption?: string; portrait?: boolean; camera?: FuzzyDate } = {},
  ) {
    const [w, h] = opts.portrait ? [1200, 1600] : [1600, 1200];
    const { view, thumb } = await render(kind, w, h, seed++);
    const original = opts.camera ?? takenAt;
    addMedia(index, {
      kind: 'image', visitId, width: w, height: h,
      takenAt, takenAtSource: opts.camera ? 'manual' : takenAt ? 'exif' : 'unknown',
      ...(original && { takenAtFile: { ...original } }),
      caption: opts.caption, fileName: `IMG_${2000 + seed}.jpg`,
      variants: { thumb: await blob(thumb, 'image/jpeg'), view: await blob(view, 'image/jpeg') },
    }, by);
  }

  updateCouple(index, { since: d('2019-05-20') });

  const place = (input: PlaceInput) => createPlace(index, input, 'a');
  const shelter = place({ name: '第一次一起躲雨的屋檐', officialName: '街角的旧书店', kind: 'spot', note: '门口有一盆快要枯掉的绣球。' });
  const westLake = place({ name: '断桥边的长椅', kind: 'spot', geo: { point: { lat: 30.2588, lng: 120.1515 }, precision: 'street', source: 'map' }, area: { country: '中国', region: '浙江', city: '杭州', district: '西湖区' } });
  const wukang = place({ name: '武康路的转角', kind: 'street', geo: { point: { lat: 31.2064, lng: 121.4378 }, precision: 'street', source: 'map' }, area: { country: '中国', region: '上海', city: '上海', district: '徐汇区' } });
  const qingdao = place({ name: '看日出的礁石', kind: 'spot', geo: { point: { lat: 36.0560, lng: 120.3420 }, precision: 'exact', source: 'photo' }, area: { country: '中国', region: '山东', city: '青岛' } });
  const erhai = place({ name: '洱海', kind: 'region', geo: { point: { lat: 25.76, lng: 100.19 }, precision: 'city', source: 'search' }, area: { country: '中国', region: '云南', city: '大理' } });
  const asakusa = place({ name: '浅草寺的灯笼下', kind: 'spot', geo: { point: { lat: 35.7148, lng: 139.7967 }, precision: 'exact', source: 'photo' }, area: { country: '日本', region: '东京都', city: '东京' } });
  const kamakura = place({ name: '镰仓的海边电车', kind: 'spot', geo: { point: { lat: 35.3087, lng: 139.5016 }, precision: 'street', source: 'photo' }, area: { country: '日本', region: '神奈川县', city: '镰仓' } });
  const noodle = place({ name: '楼下那家面馆', kind: 'spot', geo: { point: { lat: 31.2304, lng: 121.4737 }, precision: 'exact', source: 'map' }, shareCap: 'hidden', note: '加一份煎蛋，老板总会多给一勺葱。' });
  const harbin = place({ name: '中央大街', kind: 'street', geo: { point: { lat: 45.7731, lng: 126.6170 }, precision: 'street', source: 'search' }, area: { country: '中国', region: '黑龙江', city: '哈尔滨' } });

  const story = (title: string, time: FuzzyTime, by: PersonId, moment?: Experience['moment']) =>
    createExperience(index, { title, time, moment }, by);
  const voice = (kind: 'experience' | 'visit' | 'place' | 'wish' | 'review', id: string, author: PersonId, text: string) =>
    upsertVoice(index, { kind, id }, author, text);

  // 2019：躲雨
  const e1 = story('那天一起躲的雨', t(d('2019-06-14')), 'b', { label: '第一次躲雨' });
  const v1 = addVisit(index, e1.id, { placeId: shelter.id }, 'b');
  await photo(v1.id, 'rain', 'b', d('2019-06-14T17:42'), { caption: '雨下得比我们想的久' });
  await photo(v1.id, 'street', 'a', d('2019-06-14T18:05'), { portrait: true });
  voice('experience', e1.id, 'a', '本来只是想等雨停。后来书店老板关门了，我们还站在屋檐下说话。');
  voice('experience', e1.id, 'b', '那天你的伞是坏的，我们谁也没提要不要去买一把。');

  // 2019 秋：杭州（只记得季节）
  const e2 = story('第一次一起出远门', t(d('2019', { season: 'autumn' })), 'a');
  const v2 = addVisit(index, e2.id, { placeId: westLake.id }, 'a');
  await photo(v2.id, 'lake', 'a', undefined, { caption: '湖面上全是雾' });
  await photo(v2.id, 'lake', 'b');
  voice('experience', e2.id, 'b', '具体哪天已经想不起来了，只记得桂花开得正好。');

  // 2020：楼下面馆（日常，时间到月）
  const e3 = story('下班后的一碗面', t(d('2020-11')), 'a');
  const v3 = addVisit(index, e3.id, { placeId: noodle.id }, 'a');
  await photo(v3.id, 'noodle', 'a', d('2020-11-03T20:14'));
  voice('experience', e3.id, 'a', '那段时间天天加班，回家前一起吃一碗面，就觉得这一天还不错。');

  // 2021：青岛日出
  const e4 = story('凌晨四点的日出', t(d('2021-07-18')), 'b', { label: '第一次看日出' });
  const v4 = addVisit(index, e4.id, { placeId: qingdao.id }, 'b');
  await photo(v4.id, 'dusk', 'b', d('2021-07-18T04:52'), { caption: '太阳出来前的五分钟' });
  await photo(v4.id, 'sea', 'a', d('2021-07-18T05:20'));
  await photo(v4.id, 'sea', 'b', d('2021-07-18T05:31'), { portrait: true });
  voice('experience', e4.id, 'a', '在礁石上坐了一个小时，你说以后每年夏天都要来看一次。');
  voice('experience', e4.id, 'b', '其实我困得不行，但是不想错过你看日出的样子。');

  // 2022：武康路（大约）
  const e5 = story('武康路散步', t(d('2022-04', { approx: true })), 'a');
  const v5 = addVisit(index, e5.id, { placeId: wukang.id }, 'a');
  await photo(v5.id, 'street', 'a', undefined);
  await photo(v5.id, 'sakura', 'b', undefined, { portrait: true });

  // 2023：回到躲雨的屋檐过生日
  const e6 = story('回到躲雨的屋檐过生日', t(d('2023-06-12')), 'a', { label: '回到原点' });
  const v6 = addVisit(index, e6.id, { placeId: shelter.id }, 'a');
  await photo(v6.id, 'street', 'a', d('2023-06-12T19:30'), { caption: '书店还在，绣球换成了新的' });
  await photo(v6.id, 'dusk', 'b', d('2023-06-12T19:48'));
  voice('experience', e6.id, 'b', '我偷偷订了蛋糕送到书店，老板居然还记得我们。');
  voice('experience', e6.id, 'a', '四年前在这里等雨停，四年后在这里许愿。');

  // 2024：东京樱花（一次经过多个地方的出行，确认过先后）
  const e7 = createExperience(index, { title: '去东京看樱花', time: t(d('2024-04-02'), d('2024-04-06')), orderConfirmed: true }, 'b');
  const v7a = addVisit(index, e7.id, { placeId: asakusa.id, time: t(d('2024-04-02')) }, 'b');
  // 阿屿的相机还停在国内时间，比东京慢一小时；两个人改过之后，相机记录仍留在 takenAtFile。
  await photo(v7a.id, 'sakura', 'b', d('2024-04-02T15:10'), { caption: '人好多，但是灯笼很好看', camera: d('2024-04-02T14:10') });
  await photo(v7a.id, 'night', 'a', d('2024-04-02T19:40'));
  const v7b = addVisit(index, e7.id, { placeId: kamakura.id, time: t(d('2024-04-04')) }, 'b');
  await photo(v7b.id, 'sea', 'a', d('2024-04-04T11:02'), { portrait: true });
  await photo(v7b.id, 'sakura', 'b', d('2024-04-04T16:25'));
  voice('experience', e7.id, 'a', '在海边电车上，你靠着窗睡着了。');

  // 2025：大理（地点精度到城市）
  const e8 = story('在洱海边住了一周', t(d('2025-03')), 'a');
  const v8 = addVisit(index, e8.id, { placeId: erhai.id }, 'a');
  await photo(v8.id, 'lake', 'a', d('2025-03-09T08:12'));
  await photo(v8.id, 'dusk', 'b', d('2025-03-11T18:40'), { caption: '每天傍晚都去看同一片云' });

  // 2025 冬：哈尔滨
  const e9 = story('第一次看到真正的雪', t(d('2025-12-28')), 'b');
  const v9 = addVisit(index, e9.id, { placeId: harbin.id }, 'b');
  await photo(v9.id, 'snow', 'b', d('2025-12-28T15:00'));
  await photo(v9.id, 'night', 'a', d('2025-12-28T21:30'), { portrait: true });
  voice('experience', e9.id, 'b', '你说南方人的第一场雪要拍一百张照片，结果手机冻得关机了。');

  // 时间和地点都想不起来的一段
  const e10 = story('那张在路边拍的合照', t(), 'a');
  const v10 = addVisit(index, e10.id, {}, 'a');
  await photo(v10.id, 'street', 'a', undefined, { caption: '想不起是哪一年了，先放在这里' });

  // 2026：再回青岛（同一地点的第二次）
  const e11 = story('又一个夏天的日出', t(d('2026-07-20')), 'a');
  const v11 = addVisit(index, e11.id, { placeId: qingdao.id }, 'a');
  await photo(v11.id, 'dusk', 'a', d('2026-07-20T04:58'));
  voice('experience', e11.id, 'a', '说好每年夏天都来，第五年才兑现。');

  // 2026：只有一段话的随手记，没有照片，也没有地点
  const e12 = story('', t(d('2026-11-08')), 'b');
  voice('experience', e12.id, 'b', '今天一起把阳台的花换了盆。旧盆底下压着一张去年的电影票。');

  // 心愿
  const w1 = createWish(index, { title: '去东京看一次樱花', note: '想在树下吃一次便当。' }, 'b');
  fulfilWish(index, w1.id, e7.id, 'b');
  createWish(index, { title: '一起去看极光', note: '冰岛或者芬兰都可以。' }, 'a');
  createWish(index, { title: '回杭州找那张长椅', placeId: westLake.id }, 'b');

  // 相册与年度回顾
  const seaMedia = Object.values(index.media).filter(m => [v4.id, v7b.id, v11.id].includes(m.visitId)).map(m => m.id);
  createAlbum(index, { title: '一起看过的海', note: '青岛、镰仓，还有下一片。', mediaIds: seaMedia }, 'a');
  setYearReview(index, 2023, [
    { kind: 'experience', id: e6.id, note: '回到原点' },
    { kind: 'place', id: shelter.id },
  ], 'a');

  index.rev = 1;
  changes.push(
    { area: 'vault', path: 'vault.json', data: utf8(JSON.stringify(header)) },
    { area: 'vault', path: 'public.json', data: utf8(JSON.stringify({ schema: 1, names: ['小满', '阿屿'], since: '2019-05-20', featured: [] })) },
    { area: 'vault', path: 'index.enc', data: await encryptJson(keys.index, index, 'index') },
  );
  await commitLocal(join(root, 'vault'), 'vault', changes);

  // 样张：试「先放照片再识别」。文件名本身也是样张的一部分（相机命名、微信保存命名）。
  await rm(join(root, 'samples'), { recursive: true, force: true });
  await mkdir(join(root, 'samples'), { recursive: true });
  const scanned = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
    + '<rdf:Description rdf:about="" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" photoshop:DateCreated="2008-07"/>'
    + '</rdf:RDF></x:xmpmeta>';
  const samples: { name: string; kind: keyof typeof palettes; when?: string; gps?: [number, number]; xmp?: string; scannedAt?: string }[] = [
    { name: '杭州-湖边-1.jpg', kind: 'lake', when: '2026:10:03 09:12:00', gps: [30.2587, 120.1517] },
    { name: '杭州-湖边-2.jpg', kind: 'lake', when: '2026:10:03 09:40:00', gps: [30.2592, 120.1522] },
    { name: '杭州-晚上.jpg', kind: 'night', when: '2026:10:03 20:05:00', gps: [30.2468, 120.1680] },
    // 只有相机文件名：拍摄时间按文件名记成「大约」。
    { name: 'IMG_20261101_173045.jpg', kind: 'dusk' },
    // 微信保存的：文件名里是保存时间，只作为弱建议，不当拍摄时间。
    { name: '微信图片_20261105213307.jpg', kind: 'noodle' },
    // 扫描的老照片：扫描那天写在数字化时间里，照片本身只知道是 2008 年 7 月。
    { name: '扫描-老照片.jpg', kind: 'sea', xmp: scanned, scannedAt: '2026:09:20 15:02:11' },
    { name: '没有信息的老照片.jpg', kind: 'street' },
  ];
  const dms = (v: number) => {
    const a = Math.abs(v);
    const deg = Math.floor(a);
    const min = Math.floor((a - deg) * 60);
    return `${deg}/1 ${min}/1 ${Math.round(((a - deg) * 60 - min) * 60 * 100)}/100`;
  };
  for (const { name, kind, when, gps, xmp, scannedAt } of samples) {
    const { view } = await render(kind, 1600, 1200, seed++);
    const exif: Record<string, Record<string, string>> = {};
    if (when) exif.IFD0 = { DateTime: when };
    if (when || scannedAt) exif.IFD2 = when ? { DateTimeOriginal: when } : { DateTimeDigitized: scannedAt! };
    if (gps) exif.IFD3 = { GPSLatitudeRef: gps[0] >= 0 ? 'N' : 'S', GPSLatitude: dms(gps[0]), GPSLongitudeRef: gps[1] >= 0 ? 'E' : 'W', GPSLongitude: dms(gps[1]) };
    let image = sharp(view);
    if (Object.keys(exif).length) image = image.withExif(exif);
    if (xmp) image = image.withXmp(xmp);
    await writeFile(join(root, 'samples', name), await image.jpeg({ quality: 84 }).toBuffer());
  }

  await writeFile(join(root, 'README.txt'), [
    'OurAtlas 演示回忆册（仅本机开发使用，已被 git 忽略）',
    '',
    '启动：npm run dev:demo -- --port 5274',
    `小满的口令：${PASSPHRASES.a}`,
    `阿屿的口令：${PASSPHRASES.b}`,
    '',
    'samples/ 里是试记录流程用的样张：带拍摄时间与定位的、只有相机文件名的、微信保存的、',
    '只写了年月的扫描老照片，以及什么信息都没有的。',
  ].join('\n'));
  console.log(`演示回忆册已生成：${Object.keys(index.experiences).length} 段回忆，${Object.keys(index.media).length} 张照片。口令见 .demo/README.txt`);
}

await main();
