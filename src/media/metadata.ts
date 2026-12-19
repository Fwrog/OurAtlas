import exifr from 'exifr';
import { fuzzyDateFromParts, isValidFuzzyDate } from '../model/fuzzyDate';
import { parseFileNameDate } from '../model/suggest';
import type { FuzzyDate } from '../model/types';
import type { IngestedMedia, Mp4Info } from './types';

type Metadata = Pick<IngestedMedia, 'takenAt' | 'takenAtSource' | 'originalGeo'>;
type Tags = Record<string, unknown> | undefined;

const HOUR_MS = 3_600_000;

/** 从高精度往低精度试：时刻写坏了还能留下日期，IPTC 用 00 表示不知道的月和日时停在年或月。 */
function fromParts(y: string, mo?: string, d?: string, hh?: string, mm?: string): FuzzyDate | undefined {
  const values = [
    mo && d && hh && mm ? `${y}-${mo}-${d}T${hh}:${mm}` : '',
    mo && d ? `${y}-${mo}-${d}` : '',
    mo ? `${y}-${mo}` : '',
    y,
  ];
  for (const value of values) if (value && isValidFuzzyDate({ value })) return { value };
  return undefined;
}

/** EXIF 的 "YYYY:MM:DD HH:MM:SS" 是相机的墙上时间，原样取到分钟，不换算到上传设备的时区。 */
function exifDate(value: unknown): FuzzyDate | undefined {
  const m = typeof value === 'string' ? /^\s*(\d{4})[:\-/](\d{2})[:\-/](\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(value) : null;
  return m ? fromParts(m[1], m[2], m[3], m[4], m[5]) : undefined;
}

/** XMP 的日期可以只写到年或月（扫描的老照片常这样），保留写到的精度。 */
function xmpDate(value: unknown): FuzzyDate | undefined {
  const text = typeof value === 'number' && Number.isInteger(value) ? String(value) : value;
  if (typeof text !== 'string') return undefined;
  const m = /^\s*(\d{4})(?:[-:](\d{2})(?:[-:](\d{2})(?:[T ](\d{2}):(\d{2}))?)?)?/.exec(text);
  if (!m) return undefined;
  // 只标了 Z 的是世界时，换不回当时的墙上时间：只留日期，标「大约」。
  if (m[4] && /\d\s*Z\s*$/i.test(text)) {
    const day = fromParts(m[1], m[2], m[3]);
    return day && { ...day, approx: true };
  }
  return fromParts(m[1], m[2], m[3], m[4], m[5]);
}

function iptcDate(date: unknown, time: unknown): FuzzyDate | undefined {
  const m = typeof date === 'string' ? /^\s*(\d{4})-?(\d{2})-?(\d{2})/.exec(date) : null;
  const t = typeof time === 'string' ? /^\s*(\d{2}):?(\d{2})/.exec(time) : null;
  return m ? fromParts(m[1], m[2], m[3], t?.[1], t?.[2]) : undefined;
}

/** 世界时 → 按经度粗估时区（每 15° 一小时）推出的当地日期，只到日、标「大约」。 */
function localDayByLongitude(utc: Date, lng: number): FuzzyDate {
  const local = new Date(utc.getTime() + Math.round(lng / 15) * HOUR_MS);
  return { ...fuzzyDateFromParts(local.getUTCFullYear(), local.getUTCMonth() + 1, local.getUTCDate()), approx: true };
}

/**
 * 卫星时间是世界时。按经度粗估时区推出当地日期，只到日、标「大约」；
 * 没有经度或没有时刻时直接用卫星记录的日期，同样标「大约」。
 */
function gpsDate(stamp: unknown, time: unknown, lng: number | undefined): FuzzyDate | undefined {
  const m = typeof stamp === 'string' ? /^\s*(\d{4})[:\-](\d{2})[:\-](\d{2})/.exec(stamp) : null;
  const day = m && fromParts(m[1], m[2], m[3]);
  if (!m || !day || day.value.length !== 10) return undefined;
  const [h, min] = Array.isArray(time) ? time.map(Number) : typeof time === 'string' ? time.split(':').map(Number) : [];
  if (lng === undefined || !(h! >= 0 && h! < 24)) return { ...day, approx: true };
  const t = new Date(0);
  t.setUTCFullYear(+m[1], +m[2] - 1, +m[3]);
  t.setUTCHours(h!, Number.isFinite(min) ? min! : 0);
  return localDayByLongitude(t, lng);
}

/**
 * 拍摄时间按这个顺序取第一个读得到的：
 *  1. DateTimeOriginal（SubSecDateTimeOriginal 只多了秒以下的部分，取到分钟时两者相同），再看 XMP 里的同名字段；
 *  2. XMP photoshop:DateCreated、IPTC DateCreated —— 内容本身的日期，扫描的老照片常只写到年或月；
 *  3. CreateDate / DateTimeDigitized、XMP xmp:CreateDate —— 数字化的时间，扫描件上这是扫描那天，所以排在 2 之后；
 *  4. GPSDateStamp + GPSTimeStamp —— 只能推出大概的当地日期。
 * OffsetTimeOriginal 不参与换算：库里记的是事发当地的墙上时间。都读不到时留空，不用文件时间兜底。
 */
export async function photoMetadata(bytes: Uint8Array): Promise<Metadata> {
  // TIFF 段和 XMP 段分两次读：XMP 也有叫 exif 的命名空间，合在一次里读会互相覆盖。
  const [tiff, extra]: Tags[] = await Promise.all([
    exifr.parse(bytes, {
      reviveValues: false,
      pick: ['DateTimeOriginal', 'CreateDate', 'GPSDateStamp', 'GPSTimeStamp',
        'GPSLatitude', 'GPSLongitude', 'GPSLatitudeRef', 'GPSLongitudeRef'],
    }).catch(() => undefined),
    exifr.parse(bytes, { reviveValues: false, tiff: false, xmp: true, iptc: true, mergeOutput: false })
      .catch(() => undefined),
  ]);
  const ns = (name: string) => extra?.[name] as Tags;
  const lat = tiff?.latitude as number;
  const lng = tiff?.longitude as number;
  const located = Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const takenAt = exifDate(tiff?.DateTimeOriginal)
    ?? xmpDate(ns('exif')?.DateTimeOriginal)
    ?? xmpDate(ns('photoshop')?.DateCreated)
    ?? iptcDate(ns('iptc')?.DateCreated, ns('iptc')?.TimeCreated)
    ?? exifDate(tiff?.CreateDate)
    ?? xmpDate(ns('xmp')?.CreateDate)
    ?? gpsDate(tiff?.GPSDateStamp, tiff?.GPSTimeStamp, located ? lng : undefined);
  const meta: Metadata = { takenAtSource: 'unknown' };
  if (takenAt) {
    meta.takenAt = takenAt;
    meta.takenAtSource = 'exif';
  }
  if (located) meta.originalGeo = { lat, lng };
  return meta;
}

export function videoMetadata(info: Mp4Info): Metadata {
  // 容器时间可能是转发或转码时间，只取日期、标「大约」，不当作精确的拍摄时刻。
  // 它是世界时：带定位时按经度推出当地日期（与卫星时间同一做法），否则只能用世界时的日期。
  const lng = info.geo && Math.abs(info.geo.lng) <= 180 ? info.geo.lng : undefined;
  const created = info.createdAt;
  return {
    takenAt: created && (lng !== undefined
      ? localDayByLongitude(created, lng)
      : { value: created.toISOString().slice(0, 10), approx: true }),
    takenAtSource: created ? 'file' : 'unknown',
    originalGeo: info.geo,
  };
}

/**
 * 文件里读不到时间时再看文件名：相机、截屏的命名记的是拍摄时刻，写进 takenAt（来源 file、大约）；
 * 微信图片_…、mmexport… 这类记的是保存时间，只放进 fileNameHint 当弱建议，绝不写进 takenAt。
 * 最后把读到的原值复制一份作为 takenAtFile。
 */
export function withFileName(
  meta: Metadata, fileName: string,
): Metadata & Pick<IngestedMedia, 'takenAtFile' | 'fileNameHint'> {
  const result: Metadata & Pick<IngestedMedia, 'takenAtFile' | 'fileNameHint'> = { ...meta };
  if (!result.takenAt) {
    const guess = parseFileNameDate(fileName);
    if (guess && isValidFuzzyDate(guess.date)) {
      const date = { ...guess.date, approx: true };
      if (guess.kind === 'camera') {
        result.takenAt = date;
        result.takenAtSource = 'file';
      } else {
        result.fileNameHint = date;
      }
    }
  }
  if (result.takenAt) result.takenAtFile = { ...result.takenAt };
  return result;
}
