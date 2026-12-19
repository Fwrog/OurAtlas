/**
 * 模糊时间：事情发生在什么时候，记得多准就存多准。
 *
 * 这里的任何函数都不会把模糊的时间补全成具体日期。
 * 排序用「该精度覆盖的区间」的起点，展示用原有精度。
 */
import type { DateDisclosure, DatePrecision, FuzzyDate, FuzzyTime, Season } from './types';

const VALUE_RE = /^(\d{4})(?:-(\d{2})(?:-(\d{2})(?:T(\d{2}):(\d{2}))?)?)?$/;
const SEASONS: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];
const MINUTE = 60_000;
const DAY = 86_400_000;
/** 起止年份相差超过这个数，多半是手误；不逐年展开。 */
const MAX_YEAR_SPAN = 150;

/** 界面上没有时间可说时的统一说法。 */
export const UNKNOWN_TIME_TEXT = '时间待补';

/** 拆开后的时间分量；精度越低，后面的字段越少。 */
export interface FuzzyDateParts {
  year: number;
  month?: number;
  day?: number;
  hour?: number;
  minute?: number;
}

/** 某年某月有几天（month 为 1–12）。 */
export function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

function isSeason(s: unknown): s is Season {
  return typeof s === 'string' && (SEASONS as readonly string[]).includes(s);
}

/** 把 value 拆成分量；写法或日期本身无效（13 月、2 月 30 日）时返回 null。 */
export function fuzzyDateParts(d: FuzzyDate | undefined | null): FuzzyDateParts | null {
  if (!d || typeof d.value !== 'string') return null;
  const m = VALUE_RE.exec(d.value);
  if (!m) return null;
  const year = Number(m[1]);
  if (year < 1) return null;
  const parts: FuzzyDateParts = { year };
  if (m[2] === undefined) return parts;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  parts.month = month;
  if (m[3] === undefined) return parts;
  const day = Number(m[3]);
  if (day < 1 || day > daysInMonth(year, month)) return null;
  parts.day = day;
  if (m[4] === undefined || m[5] === undefined) return parts;
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  if (hour > 23 || minute > 59) return null;
  parts.hour = hour;
  parts.minute = minute;
  return parts;
}

function precisionOfParts(p: FuzzyDateParts): DatePrecision {
  if (p.hour !== undefined) return 'minute';
  if (p.day !== undefined) return 'day';
  if (p.month !== undefined) return 'month';
  return 'year';
}

/** 这个时间记到了哪一级。写法无效时按长度估计，不抛错。 */
export function precisionOf(d: FuzzyDate): DatePrecision {
  const p = fuzzyDateParts(d);
  if (p) return precisionOfParts(p);
  const len = typeof d?.value === 'string' ? d.value.length : 0;
  if (len <= 4) return 'year';
  if (len <= 7) return 'month';
  if (len <= 10) return 'day';
  return 'minute';
}

/** value 的写法与日期都有效，season（若有）是四季之一。 */
export function isValidFuzzyDate(d: FuzzyDate): boolean {
  if (!fuzzyDateParts(d)) return false;
  if (d.season !== undefined && !isSeason(d.season)) return false;
  return true;
}

/** 只有精度到年时，季节才有意义。 */
function seasonOf(d: FuzzyDate, p: FuzzyDateParts): Season | undefined {
  return p.month === undefined && isSeason(d.season) ? d.season : undefined;
}

function pad(n: number, width = 2): string {
  return String(n).padStart(width, '0');
}

function utcMs(year: number, month = 1, day = 1, hour = 0, minute = 0): number {
  const t = new Date(0);
  // 不用 Date.UTC：它会把 0–99 年当成 19xx 年。
  t.setUTCFullYear(year, month - 1, day);
  t.setUTCHours(hour, minute, 0, 0);
  return t.getTime();
}

/**
 * 由分量拼出 FuzzyDate，给了几项就是几级精度（遇到第一个缺省项即停）。
 * 只给小时不给分钟时停在「日」，不会补成整点。
 * 分量无效（13 月、2 月 30 日、25 点）时抛 RangeError；需要先判断可用 daysInMonth 或 isValidFuzzyDate。
 */
export function fuzzyDateFromParts(y: number, m?: number, d?: number, hh?: number, mm?: number): FuzzyDate {
  const ints = [y, m, d, hh, mm].map((n) => (n == null ? undefined : Number(n)));
  if (ints.some((n) => n !== undefined && !Number.isInteger(n))) {
    throw new RangeError('时间的每一项都要是整数');
  }
  const [year, month, day, hour, minute] = ints;
  if (year === undefined || year < 1 || year > 9999) throw new RangeError('年份要在 1 到 9999 之间');
  let value = pad(year, 4);
  if (month !== undefined) {
    value += `-${pad(month)}`;
    if (day !== undefined) {
      value += `-${pad(day)}`;
      if (hour !== undefined && minute !== undefined) value += `T${pad(hour)}:${pad(minute)}`;
    }
  }
  const result: FuzzyDate = { value };
  if (!fuzzyDateParts(result)) throw new RangeError(`没有这个日期：${value}`);
  return result;
}

/**
 * 该精度覆盖的毫秒区间 [起, 止)，按 UTC 计算。
 * 只到年且带季节时收窄到那个季节（春 3–5 月，夏 6–8 月，秋 9–11 月，冬从当年 12 月到次年 2 月）。
 * 无效日期返回 [NaN, NaN]。
 */
export function intervalOf(d: FuzzyDate): [number, number] {
  const p = fuzzyDateParts(d);
  if (!p) return [NaN, NaN];
  const { year, month, day, hour, minute } = p;
  if (month === undefined) {
    switch (seasonOf(d, p)) {
      case 'spring':
        return [utcMs(year, 3), utcMs(year, 6)];
      case 'summer':
        return [utcMs(year, 6), utcMs(year, 9)];
      case 'autumn':
        return [utcMs(year, 9), utcMs(year, 12)];
      case 'winter':
        return [utcMs(year, 12), utcMs(year + 1, 3)];
      default:
        return [utcMs(year), utcMs(year + 1)];
    }
  }
  if (day === undefined) return [utcMs(year, month), utcMs(year, month + 1)];
  if (hour === undefined || minute === undefined) {
    const start = utcMs(year, month, day);
    return [start, start + DAY];
  }
  const start = utcMs(year, month, day, hour, minute);
  return [start, start + MINUTE];
}

/** 排序键：区间起点、区间终点（同起点时范围大的在前）、整段时间的终点。 */
function sortKey(t: FuzzyTime | undefined): [number, number, number] | null {
  const anchor = t?.start ?? t?.end;
  if (!anchor) return null;
  const [s, e] = intervalOf(anchor);
  if (Number.isNaN(s)) return null;
  let tail = e;
  if (t?.start && t.end) {
    const endOfEnd = intervalOf(t.end)[1];
    if (!Number.isNaN(endOfEnd)) tail = endOfEnd;
  }
  return [s, e, tail];
}

/**
 * 按时间先后比较，未知时间排在最后。
 * 用区间起点比较；起点相同则范围更大的在前（「2021 年」排在「2021 年 1 月」前面）。
 */
export function compareFuzzyTime(a?: FuzzyTime, b?: FuzzyTime): number {
  const ka = sortKey(a);
  const kb = sortKey(b);
  if (!ka && !kb) return 0;
  if (!ka) return 1;
  if (!kb) return -1;
  if (ka[0] !== kb[0]) return ka[0] < kb[0] ? -1 : 1;
  if (ka[1] !== kb[1]) return ka[1] > kb[1] ? -1 : 1;
  if (ka[2] !== kb[2]) return ka[2] < kb[2] ? -1 : 1;
  return 0;
}

/** 单个时间点的比较，规则同 compareFuzzyTime。 */
export function compareFuzzyDate(a?: FuzzyDate, b?: FuzzyDate): number {
  return compareFuzzyTime(a ? { start: a } : undefined, b ? { start: b } : undefined);
}

/** 这段时间是否至少知道一点（有起点或终点）。 */
export function hasKnownTime(t: FuzzyTime | undefined | null): t is FuzzyTime {
  return !!t && (fuzzyDateParts(t.start) !== null || fuzzyDateParts(t.end) !== null);
}

/** 所在年份；未知或无效时为 undefined。带「冬天」的年份仍算当年。 */
export function yearOf(t: FuzzyTime | FuzzyDate | undefined): number | undefined {
  if (!t) return undefined;
  if ('value' in t) return fuzzyDateParts(t)?.year;
  return fuzzyDateParts(t.start)?.year ?? fuzzyDateParts(t.end)?.year;
}

/** 这段时间跨到的所有年份（升序）。未知时间返回空数组。 */
export function yearsSpanned(t: FuzzyTime | undefined): number[] {
  if (!t) return [];
  const ys = fuzzyDateParts(t.start)?.year;
  const ye = fuzzyDateParts(t.end)?.year;
  if (ys === undefined && ye === undefined) return [];
  if (ys === undefined || ye === undefined || ys === ye) return [(ys ?? ye) as number];
  const lo = Math.min(ys, ye);
  const hi = Math.max(ys, ye);
  if (hi - lo > MAX_YEAR_SPAN) return [lo, hi];
  const years: number[] = [];
  for (let y = lo; y <= hi; y++) years.push(y);
  return years;
}

/**
 * 按披露级别截断一个时间点。只会变粗，不会变细：
 * hidden → undefined；year / month / day → 最多保留到该级；full → 原样（含 note）。
 * note 只在 full 时保留；季节比月份粗，所以只在 year 级别去掉。
 */
export function truncateFuzzyDate(d: FuzzyDate, level: DateDisclosure): FuzzyDate | undefined {
  if (level === 'hidden') return undefined;
  const p = fuzzyDateParts(d);
  if (!p) return undefined;
  const out: FuzzyDate = { value: d.value };
  if (d.approx) out.approx = true;
  const season = seasonOf(d, p);
  if (level === 'full') {
    if (season) out.season = season;
    if (d.note) out.note = d.note;
    return out;
  }
  const keep = level === 'year' ? 4 : level === 'month' ? 7 : 10;
  out.value = d.value.slice(0, keep);
  if (season && level !== 'year') out.season = season;
  return out;
}

/** 按披露级别截断一段时间；截断后起止相同则只留起点；什么都不剩时返回 undefined。 */
export function truncateFuzzyTime(t: FuzzyTime | undefined, level: DateDisclosure): FuzzyTime | undefined {
  if (!t || level === 'hidden') return undefined;
  const start = t.start ? truncateFuzzyDate(t.start, level) : undefined;
  const end = t.end ? truncateFuzzyDate(t.end, level) : undefined;
  if (!start && !end) return undefined;
  const out: FuzzyTime = {};
  if (start) out.start = start;
  if (end && !(start && sameMoment(start, end))) out.end = end;
  return out;
}

function sameMoment(a: FuzzyDate, b: FuzzyDate): boolean {
  if (a.value !== b.value) return false;
  const pa = fuzzyDateParts(a);
  const pb = fuzzyDateParts(b);
  if (!pa || !pb) return false;
  return seasonOf(a, pa) === seasonOf(b, pb);
}

/**
 * 由一组拍摄时间推出时间段：最早的做起点，最晚的做终点，各自保留原有精度。
 * 只有一个时间（或都落在同一个时间上）时只有起点。照片上的 note 不带过来。
 * 没有可用的时间时返回 undefined。
 */
export function timeFromMedia(dates: FuzzyDate[]): FuzzyTime | undefined {
  let first: { d: FuzzyDate; s: number; e: number } | undefined;
  let last: { d: FuzzyDate; s: number; e: number } | undefined;
  for (const d of dates) {
    if (!d) continue;
    const [s, e] = intervalOf(d);
    if (Number.isNaN(s)) continue;
    // 起点相同取范围更大的，终点相同也取范围更大的：结果要能盖住所有照片。
    if (!first || s < first.s || (s === first.s && e > first.e)) first = { d, s, e };
    if (!last || e > last.e || (e === last.e && s < last.s)) last = { d, s, e };
  }
  if (!first || !last) return undefined;
  const strip = (d: FuzzyDate): FuzzyDate => {
    const out: FuzzyDate = { value: d.value };
    if (d.approx) out.approx = true;
    const p = fuzzyDateParts(d);
    const season = p ? seasonOf(d, p) : undefined;
    if (season) out.season = season;
    return out;
  };
  const start = strip(first.d);
  const end = strip(last.d);
  if (sameMoment(start, end) && !!start.approx === !!end.approx) return { start };
  return { start, end };
}

/** 「那年今日」：只有精度到日或更细的时间才可能匹配。 */
export function sameMonthDay(d: FuzzyDate, month: number, day: number): boolean {
  const p = fuzzyDateParts(d);
  return !!p && p.day !== undefined && p.month === month && p.day === day;
}

/** 一天从凌晨几点算起：熬夜过了零点，仍然算在前一天的故事里。 */
export const STORY_DAY_START_HOUR = 4;

/**
 * 这个时间属于哪一天的故事，写成 "YYYY-MM-DD"：凌晨 4 点前的算前一天。
 * 只用于分组，不改写任何记录；精度不到日（或写法无效）时返回 undefined，不猜是哪一天。
 */
export function storyDay(d: FuzzyDate | undefined): string | undefined {
  const p = fuzzyDateParts(d);
  if (!p || p.month === undefined || p.day === undefined) return undefined;
  let { year, month, day } = p;
  if (p.hour !== undefined && p.hour < STORY_DAY_START_HOUR) {
    if (day > 1) day--;
    else if (month > 1) {
      month--;
      day = daysInMonth(year, month);
    } else {
      if (year <= 1) return undefined;
      year--;
      month = 12;
      day = 31;
    }
  }
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

/* ───────────────────────────── 展示 ───────────────────────────── */

const SEASON_LONG: Record<Season, string> = { spring: '春天', summer: '夏天', autumn: '秋天', winter: '冬天' };
const SEASON_SHORT: Record<Season, string> = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' };

/** 季节的中文说法：「春天」或（short）「春」。 */
export function seasonLabel(season: Season, short = false): string {
  return short ? SEASON_SHORT[season] : SEASON_LONG[season];
}

export interface FormatFuzzyOptions {
  /** 紧凑写法：「2021.5.20」。 */
  short?: boolean;
  /** 把两个人自己的说法（note）附在后面：「2021 年 6 月（期末考完那周）」。 */
  withNote?: boolean;
}

function clock(p: FuzzyDateParts): string {
  return `${pad(p.hour ?? 0)}:${pad(p.minute ?? 0)}`;
}

function bodyOf(p: FuzzyDateParts, season: Season | undefined, short: boolean): string {
  const { year, month, day, hour } = p;
  if (short) {
    if (month === undefined) return season ? `${year} ${SEASON_SHORT[season]}` : `${year}`;
    if (day === undefined) return `${year}.${month}`;
    if (hour === undefined) return `${year}.${month}.${day}`;
    return `${year}.${month}.${day} ${clock(p)}`;
  }
  if (month === undefined) return season ? `${year} 年${SEASON_LONG[season]}` : `${year} 年`;
  if (day === undefined) return `${year} 年 ${month} 月`;
  if (hour === undefined) return `${year} 年 ${month} 月 ${day} 日`;
  return `${year} 年 ${month} 月 ${day} 日 ${clock(p)}`;
}

function withApprox(text: string, approx: boolean | undefined): string {
  return approx ? `约 ${text}` : text;
}

function noteSuffix(notes: (string | undefined)[], opts: FormatFuzzyOptions | undefined): string {
  if (!opts?.withNote) return '';
  const seen = new Set<string>();
  for (const n of notes) {
    const text = n?.trim();
    if (text) seen.add(text);
  }
  return seen.size ? `（${[...seen].join('，')}）` : '';
}

/**
 * 展示一个时间点，保持原有精度：
 * 「2021 年」「2021 年 5 月」「2021 年 5 月 20 日」「2021 年 5 月 20 日 18:30」「约 2021 年夏天」；
 * 缺省或无效时是「时间待补」。short 模式写成「2021.5.20」。
 */
export function formatFuzzyDate(d: FuzzyDate | undefined | null, opts?: FormatFuzzyOptions): string {
  const p = fuzzyDateParts(d);
  if (!d || !p) return UNKNOWN_TIME_TEXT;
  const text = withApprox(bodyOf(p, seasonOf(d, p), !!opts?.short), d.approx);
  return text + noteSuffix([d.note], opts);
}

/** 终点里与起点相同的开头部分不再重复。 */
function tailOf(a: FuzzyDateParts, b: FuzzyDateParts, short: boolean): string {
  if (a.year !== b.year || b.month === undefined) return bodyOf(b, undefined, short);
  if (short) {
    // 「2021.5.20–6」容易被读成 6 日，月份精度的终点写全。
    if (b.day === undefined) return bodyOf(b, undefined, true);
    return b.hour === undefined ? `${b.month}.${b.day}` : `${b.month}.${b.day} ${clock(b)}`;
  }
  if (b.day === undefined) return `${b.month} 月`;
  return b.hour === undefined ? `${b.month} 月 ${b.day} 日` : `${b.month} 月 ${b.day} 日 ${clock(b)}`;
}

/** 起止精度相同、只有最后一项不同时的合并写法；不适用时返回 null。 */
function compactRange(a: FuzzyDateParts, b: FuzzyDateParts, short: boolean): string | null {
  const pa = precisionOfParts(a);
  if (pa !== precisionOfParts(b)) return null;
  const dash = short ? '–' : ' – ';
  if (pa === 'year') return short ? `${a.year}${dash}${b.year}` : `${a.year}${dash}${b.year} 年`;
  if (a.year !== b.year) return null;
  if (pa === 'month') {
    return short ? `${a.year}.${a.month}${dash}${b.month}` : `${a.year} 年 ${a.month}${dash}${b.month} 月`;
  }
  if (a.month !== b.month) return null;
  if (pa === 'day') {
    return short
      ? `${a.year}.${a.month}.${a.day}${dash}${b.day}`
      : `${a.year} 年 ${a.month} 月 ${a.day}${dash}${b.day} 日`;
  }
  if (a.day !== b.day) return null;
  return `${bodyOf(a, undefined, short)}${dash}${clock(b)}`;
}

function formatRange(a: FuzzyDate, b: FuzzyDate, short: boolean): string {
  const pa = fuzzyDateParts(a);
  const pb = fuzzyDateParts(b);
  if (!pa && !pb) return UNKNOWN_TIME_TEXT;
  if (!pa) return `到 ${formatFuzzyDate(b, { short })}`;
  if (!pb) return formatFuzzyDate(a, { short });

  const sa = seasonOf(a, pa);
  const sb = seasonOf(b, pb);
  if (a.value === b.value && sa === sb) {
    return withApprox(bodyOf(pa, sa, short), a.approx || b.approx);
  }
  const dash = short ? '–' : ' – ';
  // 只有一头是「大约」时两头都写全，免得看不出「约」管到哪里。
  if (!!a.approx !== !!b.approx) {
    return `${withApprox(bodyOf(pa, sa, short), a.approx)}${dash}${withApprox(bodyOf(pb, sb, short), b.approx)}`;
  }
  let body: string;
  if (sa || sb) {
    const tail = sb && pa.year === pb.year ? seasonLabel(sb, short) : bodyOf(pb, sb, short);
    body = `${bodyOf(pa, sa, short)}${dash}${tail}`;
  } else {
    body = compactRange(pa, pb, short) ?? `${bodyOf(pa, undefined, short)}${dash}${tailOf(pa, pb, short)}`;
  }
  return withApprox(body, a.approx && b.approx);
}

/**
 * 展示一段时间，尽量简洁：
 * 「2021 年 5 月 20 – 22 日」「2021 年 5 月 30 日 – 6 月 2 日」「2021 年 12 月 30 日 – 2022 年 1 月 2 日」
 * 「2021 年 5 月 20 日 18:30 – 21:00」；起止相同只写一次；只有终点写成「到 …」；都没有是「时间待补」。
 */
export function formatFuzzyTime(t: FuzzyTime | undefined | null, opts?: FormatFuzzyOptions): string {
  const short = !!opts?.short;
  const start = t?.start && fuzzyDateParts(t.start) ? t.start : undefined;
  const end = t?.end && fuzzyDateParts(t.end) ? t.end : undefined;
  if (!start && !end) return UNKNOWN_TIME_TEXT;
  const suffix = noteSuffix([start?.note, end?.note], opts);
  if (start && end) return formatRange(start, end, short) + suffix;
  if (start) return formatFuzzyDate(start, { short }) + suffix;
  return `到 ${formatFuzzyDate(end, { short })}${suffix}`;
}

/* ───────────────────────────── 解析 ───────────────────────────── */

const APPROX_RE = /大约|大概|约莫|约|左右|前后|上下|差不多|\b(?:around|about|circa|approx)\b\.?/gi;
const SEASON_RE = /的?(春|夏|秋|冬)(?:天|季)?|\b(spring|summer|autumn|fall|winter)\b/gi;
const SEASON_WORDS: Record<string, Season> = {
  春: 'spring',
  夏: 'summer',
  秋: 'autumn',
  冬: 'winter',
  spring: 'spring',
  summer: 'summer',
  autumn: 'autumn',
  fall: 'autumn',
  winter: 'winter',
};
const TIME_RE =
  /^(凌晨|清晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|am|pm)?\s*(\d{1,2})\s*([:点时])\s*(\d{1,2}|半)?\s*分?(?::\d{1,2}(?:\.\d+)?|\s*\d{1,2}\s*秒)?\s*(am|pm)?$/i;

function parseClock(text: string): { hour: number; minute: number } | null {
  const m = TIME_RE.exec(text.trim());
  if (!m) return null;
  const marker = (m[1] ?? m[5] ?? '').toLowerCase();
  let hour = Number(m[2]);
  const sep = m[3];
  let minute: number;
  if (m[4] === undefined) {
    // 「18:」不算时间；「18 点」就是 18:00。
    if (sep === ':') return null;
    minute = 0;
  } else {
    minute = m[4] === '半' ? 30 : Number(m[4]);
  }
  if (marker) {
    if (hour > 12 && (marker === 'am' || marker === 'pm')) return null;
    if (['下午', '傍晚', '晚上', '夜里', 'pm'].includes(marker)) {
      if (hour < 12) hour += 12;
    } else if (marker === '中午') {
      if (hour <= 3) hour += 12;
    } else if (hour === 12 && (marker === 'am' || marker === '凌晨')) {
      hour = 0;
    }
  }
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}

/**
 * 把手写的时间读成 FuzzyDate，写到哪一级就是哪一级，绝不补全。
 *
 * 能读懂：「2021」「2021-5」「2021年5月」「2021/5/20」「2021.5.20」「20210520」
 * 「2021年5月20日 18:30」「2021-05-20T18:30」「2021年5月20日下午6点半」，全角数字也可以；
 * 带「大约 / 约 / 左右」等字样记为 approx；「2021年夏天」记为 season。
 * 读不懂或日期不存在（2 月 30 日、13 月）时返回 null。
 */
export function parseFuzzyDate(text: string): FuzzyDate | null {
  if (typeof text !== 'string') return null;
  let s = text
    .normalize('NFKC')
    .replace(/[〜∼]/g, '~')
    .replace(/[\s,，。.;；]+$/, '')
    .trim();
  if (!s) return null;

  let approx = false;
  s = s.replace(APPROX_RE, () => {
    approx = true;
    return ' ';
  });
  s = s.replace(/^[\s~≈]+/, (m) => {
    if (/[~≈]/.test(m)) approx = true;
    return '';
  });

  let season: Season | undefined;
  let seasonClash = false;
  s = s.replace(SEASON_RE, (_m, zh: string | undefined, en: string | undefined) => {
    const found = SEASON_WORDS[(zh ?? en ?? '').toLowerCase()];
    if (season && found !== season) seasonClash = true;
    season = found;
    return ' ';
  });
  if (seasonClash) return null;

  s = s.replace(/\s+/g, ' ').trim();
  if (!s) return null;

  let year: number;
  let month: number | undefined;
  let day: number | undefined;
  let rest: string;

  const compact = /^(\d{4})(\d{2})(\d{2})(?=$|[\sT,])/.exec(s);
  if (compact) {
    year = Number(compact[1]);
    month = Number(compact[2]);
    day = Number(compact[3]);
    rest = s.slice(compact[0].length);
  } else {
    const ym = /^(\d{4})(?!\d)\s*(年|[-/.])?\s*/.exec(s);
    if (!ym) return null;
    year = Number(ym[1]);
    rest = s.slice(ym[0].length);
    if (rest && ym[2] !== undefined) {
      const mm = /^(\d{1,2})(?!\d)\s*(月份?|[-/.])?\s*/.exec(rest);
      if (!mm) return null;
      month = Number(mm[1]);
      rest = rest.slice(mm[0].length);
      if (rest && mm[2] !== undefined) {
        const dd = /^(\d{1,2})(?!\d)\s*(?:日|号)?\s*/.exec(rest);
        if (!dd) return null;
        day = Number(dd[1]);
        rest = rest.slice(dd[0].length);
      }
    }
  }

  let hour: number | undefined;
  let minute: number | undefined;
  rest = rest.replace(/^[\sT,]+/i, '').trim();
  if (rest) {
    if (day === undefined) return null;
    const time = parseClock(rest);
    if (!time) return null;
    hour = time.hour;
    minute = time.minute;
  }

  if (year < 1) return null;
  let value = pad(year, 4);
  if (month !== undefined) value += `-${pad(month)}`;
  if (day !== undefined) value += `-${pad(day)}`;
  if (hour !== undefined && minute !== undefined) value += `T${pad(hour)}:${pad(minute)}`;

  const result: FuzzyDate = { value };
  if (!fuzzyDateParts(result)) return null;
  if (approx) result.approx = true;
  if (season && month === undefined) result.season = season;
  return result;
}
