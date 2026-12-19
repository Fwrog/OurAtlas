import type { Mp4Info } from './types';

// ISO BMFF：盒子的 size 包含头部。微信导出的视频即使很小也会用 64 位 mdat。
const containers = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'dinf', 'mvex', 'moof', 'traf', 'mfra']);
const privateBoxes = new Set(['udta', 'meta', 'ilst', 'uuid', 'free', 'skip', 'wide', '©xyz', 'loci', 'XMP ']);
const videoEntries = new Set(['avc1', 'avc3', 'hvc1', 'hev1', 'av01', 'vp09']);
// 清理时只放行已知的音视频结构。遇到额外轨道、未知盒或越界，整份文件都不交给分享端。
const mediaBoxes = new Set([
  'ftyp', 'mdat', 'elst', 'vmhd', 'smhd', 'stts', 'ctts', 'stss', 'stsc', 'stsz', 'stco', 'co64',
  'sgpd', 'sbgp', 'sdtp', 'stz2', 'cslg', 'esds', 'avcC', 'hvcC', 'av1C', 'vpcC', 'colr', 'pasp',
  'clap', 'fiel', 'btrt', 'trex', 'mehd', 'mfhd', 'tfhd', 'tfdt', 'trun', 'tfra', 'mfro', 'sidx',
]);

function parse(bytes: Uint8Array, scrub: boolean): Mp4Info {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const info: Mp4Info = {};
  const typeAt = (i: number) => String.fromCharCode(...bytes.subarray(i, i + 4));
  const u32 = (i: number) => view.getUint32(i);
  const u64 = (i: number) => Number(view.getBigUint64(i));
  const invalid = new Error('这段视频读不出来：文件可能不完整，或者不是 MP4、MOV 格式。可以先在相册里导出一份再放进来。');
  let movie = false;
  let samples = false;
  let video = false;

  function walk(start: number, end: number, depth: number) {
    if (depth > 10 || start > end) throw invalid;
    let i = start;
    while (i < end) {
      if (end - i < 8) throw invalid;
      const size = u32(i);
      const type = typeAt(i + 4);
      const p = i + (size === 1 ? 16 : 8);
      if (p > end) throw invalid;
      const next = size === 0 ? end : i + (size === 1 ? u64(i + 8) : size);
      if (next < p || next > end) throw invalid;
      const length = next - p;

      if (containers.has(type)) {
        walk(p, next, depth + 1);
      } else if (privateBoxes.has(type)) {
        if (scrub) {
          bytes.set([102, 114, 101, 101], i + 4); // free；原位清零以保持所有采样偏移
          bytes.fill(0, p, next);
        } else if (type === 'udta' || type === 'meta' || type === '©xyz') {
          // QuickTime 的 ©xyz 或 mdta 里使用 ISO 6709 的带符号经纬度。
          const metadata = new TextDecoder().decode(bytes.subarray(p, next));
          const match = /([+-]\d{2}\.\d+)([+-]\d{3}\.\d+)(?:[+-]\d+(?:\.\d+)?)?\//.exec(metadata);
          if (match && Math.abs(+match[1]) <= 90 && Math.abs(+match[2]) <= 180) {
            info.geo = { lat: +match[1], lng: +match[2] };
          }
        }
      } else if (type === 'mvhd' || type === 'mdhd' || type === 'tkhd') {
        const wide = bytes[p] === 1;
        const scale = p + (wide ? 20 : 12);
        if (bytes[p] > 1 || next < scale + (wide ? 12 : 8)) throw invalid;
        if (type === 'mvhd') {
          movie = true;
          const created = wide ? u64(p + 4) : u32(p + 4);
          // 1904 年纪元；0 是未写入的时间，不是 1904 年的一段回忆。
          const date = new Date((created - 2082844800) * 1000);
          if (created > 0 && created !== 0xffffffff && date.getUTCFullYear() <= 9999) info.createdAt = date;
          const ticks = wide ? u64(scale + 4) : u32(scale + 4);
          if (u32(scale) && ticks && ticks < (wide ? Number.MAX_SAFE_INTEGER : 0xffffffff)) {
            info.durationS = ticks / u32(scale);
          }
        }
        if (scrub) bytes.fill(0, p + 4, scale);
      } else if (type === 'hdlr') {
        if (length < 24) throw invalid;
        const handler = typeAt(p + 8);
        if (scrub) {
          if (handler !== 'vide' && handler !== 'soun') throw invalid;
          bytes.fill(0, p + 24, next);
        }
      } else if (type === 'stsd') {
        if (length < 8 || (scrub && u32(p + 4) !== 1)) throw invalid;
        walk(p + 8, next, depth + 1);
      } else if (videoEntries.has(type)) {
        if (length < 78) throw invalid;
        info.videoCodec = type;
        info.width = view.getUint16(p + 24);
        info.height = view.getUint16(p + 26);
        video = true;
        if (scrub) {
          bytes.fill(0, p + 42, p + 74); // compressorname
          walk(p + 78, next, depth + 1);
        }
      } else if (type === 'mp4a') {
        if (scrub) walk(p + 28, next, depth + 1);
      } else if (type === 'dref') {
        // 仅允许一个指向文件自身的引用，不带原文件路径或网络地址。
        if (scrub && !(length === 20 && u32(p + 4) === 1 && typeAt(p + 12) === 'url ' && u32(p + 16) === 1)) {
          throw invalid;
        }
      } else if (scrub && !mediaBoxes.has(type)) {
        throw invalid;
      }
      if (type === 'mdat' && length > 0) samples = true;
      i = next;
    }
  }

  walk(0, bytes.length, 0);
  if (!movie || !samples || (scrub && !video)) throw invalid;
  return info;
}

export function readMp4Info(bytes: Uint8Array): Mp4Info {
  return parse(bytes, false);
}

export function scrubMp4(bytes: Uint8Array): { bytes: Uint8Array; ok: boolean } {
  // Node Buffer.slice() 共用内存；显式复制，绝不修改待归档的原件。
  const copy = new Uint8Array(bytes);
  try {
    parse(copy, true);
    return { bytes: copy, ok: true };
  } catch {
    return { bytes: new Uint8Array(), ok: false };
  }
}
