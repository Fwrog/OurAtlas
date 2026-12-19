/**
 * 时间线的分组：按年分册、册里按月分隔。纯函数，页面和测试共用。
 *
 * 「全部」里每段回忆只出现一次，放在它开始的那一年；选了某一年时，凡是碰到这一年的都列出来
 * （与日期轮上的年份、experiencesInYear 一致，免得拨到一年却是空的）。
 * 只记得年份或季节的放在那一年最后的「这一年里」，不塞进 1 月；时间待补的单独成最后一册。
 */
import { compareIso } from '@/model/clock';
import { compareFuzzyTime, fuzzyDateParts, yearOf } from '@/model/fuzzyDate';
import { experiencesInYear, experienceTime, undatedExperiences } from '@/model/queries';
import type { AtlasIndex, Experience, FuzzyTime } from '@/model/types';

export interface TimelineEntry {
  experience: Experience;
  time?: FuzzyTime;
}

export interface TimelineGroup {
  /** 1–12；null = 这一年里（只记得年份或季节），时间待补那一册也用 null。 */
  month: number | null;
  entries: TimelineEntry[];
}

export interface TimelineVolume {
  /** null = 时间待补。 */
  year: number | null;
  groups: TimelineGroup[];
}

/** 地址栏里的筛选：/time/:year? 加 ?month=。 */
export interface TimelineFilter {
  year?: number | 'unknown';
  /** 只在选了某一年时有意义；'unknown' = 这一年里月份不详的。 */
  month?: number | 'unknown';
}

const MONTH_NAMES = ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'];

/** 月份分隔线上的字：「五月」；只记得年份的写「这一年里」。 */
export function groupLabel(month: number | null): string {
  return month === null ? '这一年里' : (MONTH_NAMES[month - 1] ?? `${month} 月`);
}

/** 读地址栏：年份只认四位数字或 unknown；月份只认 1–12 或 unknown，且要先选了年份。读不懂的返回 null。 */
export function parseTimelineFilter(year: string | undefined, month: string | null): TimelineFilter | null {
  if (year === undefined || year === '') return {};
  if (year === 'unknown') return { year: 'unknown' };
  if (!/^\d{4}$/.test(year)) return null;
  const filter: TimelineFilter = { year: Number(year) };
  if (month === 'unknown') filter.month = 'unknown';
  else if (month && /^\d{1,2}$/.test(month) && +month >= 1 && +month <= 12) filter.month = +month;
  return filter;
}

function byTime(a: TimelineEntry, b: TimelineEntry): number {
  return (
    compareFuzzyTime(a.time, b.time) ||
    compareIso(a.experience.createdAt, b.experience.createdAt) ||
    (a.experience.id < b.experience.id ? -1 : a.experience.id > b.experience.id ? 1 : 0)
  );
}

function entryOf(index: AtlasIndex, experience: Experience): TimelineEntry {
  const time = experienceTime(index, experience);
  return time ? { experience, time } : { experience };
}

/** 年月合成一个可比较的数：2021 年 5 月 → 2021*12+4。 */
const monthKey = (year: number, month: number): number => year * 12 + month - 1;

/**
 * 这段回忆在 year 这一册里放在哪个月：开始就在这一年的，放在开始的月份（只到年的放「这一年里」）；
 * 从前一年延续过来、起止都知道月份的，从一月接着写；其余说不清的放「这一年里」。
 */
export function monthIn(time: FuzzyTime | undefined, year: number): number | null {
  const start = fuzzyDateParts(time?.start) ?? fuzzyDateParts(time?.end);
  if (!start) return null;
  if (start.year === year) return start.month ?? null;
  const end = fuzzyDateParts(time?.end);
  if (start.year < year && start.month !== undefined && end?.month !== undefined && end.year >= year) return 1;
  return null;
}

/** 这段时间是否经过 year 年 month 月（按月比较，起止缺一头时只看有的那头）。 */
export function coversMonth(time: FuzzyTime | undefined, year: number, month: number): boolean {
  const s = fuzzyDateParts(time?.start);
  const e = fuzzyDateParts(time?.end);
  const lo = s?.month !== undefined ? monthKey(s.year, s.month) : undefined;
  const hi = e?.month !== undefined ? monthKey(e.year, e.month) : undefined;
  const k = monthKey(year, month);
  if (lo !== undefined && hi !== undefined) return k >= Math.min(lo, hi) && k <= Math.max(lo, hi);
  return k === (lo ?? hi);
}

function groupsOf(entries: TimelineEntry[], placeOf: (e: TimelineEntry) => number | null): TimelineGroup[] {
  const byMonth = new Map<number | null, TimelineEntry[]>();
  for (const entry of entries) {
    const month = placeOf(entry);
    const list = byMonth.get(month);
    if (list) list.push(entry);
    else byMonth.set(month, [entry]);
  }
  return [...byMonth.entries()]
    .sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : a - b))
    .map(([month, list]) => ({ month, entries: list.sort(byTime) }));
}

function volumeOfYear(index: AtlasIndex, year: number, month: TimelineFilter['month']): TimelineVolume | null {
  let entries = experiencesInYear(index, year).map((e) => entryOf(index, e));
  if (month === 'unknown') entries = entries.filter((e) => monthIn(e.time, year) === null);
  else if (month !== undefined) {
    entries = entries.filter((e) => monthIn(e.time, year) === month || coversMonth(e.time, year, month));
  }
  if (!entries.length) return null;
  // 选了月份时只有一组：跨月的回忆也归在这个月下面，不按开始的月份另起一组。
  const groups = month === undefined ? groupsOf(entries, (e) => monthIn(e.time, year)) : [{ month: month === 'unknown' ? null : month, entries: entries.sort(byTime) }];
  return { year, groups };
}

/**
 * 时间线要显示的分册。
 * - 不筛选：从最近的一年往前，一年一册，册里从一月读到十二月；时间待补的是最后一册（最近写下的在前）。
 * - 选了年份：只有这一册；再选了月份时只有这个月（跨月的回忆也算）。
 * - year 为 'unknown'：只有时间待补那一册。
 * 没有内容时返回空数组。
 */
export function timelineVolumes(index: AtlasIndex, filter: TimelineFilter = {}): TimelineVolume[] {
  if (filter.year === 'unknown') {
    const undated = undatedExperiences(index).map((experience) => ({ experience }));
    return undated.length ? [{ year: null, groups: [{ month: null, entries: undated }] }] : [];
  }
  if (typeof filter.year === 'number') {
    const volume = volumeOfYear(index, filter.year, filter.month);
    return volume ? [volume] : [];
  }
  const byYear = new Map<number, TimelineEntry[]>();
  for (const experience of Object.values(index.experiences)) {
    const entry = entryOf(index, experience);
    const year = yearOf(entry.time);
    if (year === undefined) continue;
    const list = byYear.get(year);
    if (list) list.push(entry);
    else byYear.set(year, [entry]);
  }
  const volumes: TimelineVolume[] = [...byYear.entries()]
    .sort(([a], [b]) => b - a)
    .map(([year, entries]) => ({ year, groups: groupsOf(entries, (e) => monthIn(e.time, year)) }));
  const undated = undatedExperiences(index).map((experience) => ({ experience }));
  if (undated.length) volumes.push({ year: null, groups: [{ month: null, entries: undated }] });
  return volumes;
}

/** 一共有多少段。 */
export function countEntries(volumes: readonly TimelineVolume[]): number {
  return volumes.reduce((n, v) => n + v.groups.reduce((m, g) => m + g.entries.length, 0), 0);
}

/**
 * 分段渲染：只保留前 limit 段回忆（按显示顺序），空出来的组和册一并去掉。
 * 几百段回忆时先画眼前的，往下翻再接着画。
 */
export function takeEntries(volumes: readonly TimelineVolume[], limit: number): TimelineVolume[] {
  const out: TimelineVolume[] = [];
  let left = Math.max(0, Math.floor(limit));
  for (const volume of volumes) {
    if (left <= 0) break;
    const groups: TimelineGroup[] = [];
    for (const group of volume.groups) {
      if (left <= 0) break;
      const entries = group.entries.slice(0, left);
      left -= entries.length;
      groups.push({ month: group.month, entries });
    }
    out.push({ year: volume.year, groups });
  }
  return out;
}
