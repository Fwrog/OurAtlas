/**
 * 展示用的查询：故事卡片、一个地方的年轮、那时和现在、照片时间轴、那年今日、重要时刻、
 * 纪念日、年度小册、待整理。
 *
 * 和 queries.ts 一样是纯函数：输入不可变的索引，不修改它。
 * 时间排序一律用 compareFuzzyTime（未知时间排最后）；模糊的时间保持原有精度，不补全成某一天。
 * 这里只给界面需要的数据和少量现成的说法，不做「去了多少地方」之类的统计。
 */
import { compareIso, nowIso } from './clock';
import {
  compareFuzzyDate,
  compareFuzzyTime,
  daysInMonth,
  formatFuzzyDate,
  fuzzyDateParts,
  hasKnownTime,
  intervalOf,
  UNKNOWN_TIME_TEXT,
  yearOf,
  yearsSpanned,
  type FuzzyDateParts,
} from './fuzzyDate';
import { isValidGeoPoint, medianPoint } from './geo';
import {
  coverOf,
  experienceTime,
  experiencesInYear,
  mediaOfExperience,
  mediaOfVisit,
  onThisDay,
  placesInYear,
  placesOfExperience,
  undatedExperiences,
  visitTime,
  visitsAtPlace,
  visitsOfExperience,
  visitsWithoutPlace,
} from './queries';
import type {
  AtlasIndex,
  Experience,
  FuzzyDate,
  FuzzyTime,
  GeoPoint,
  ID,
  ISODateTime,
  Media,
  PersonId,
  Place,
  PlaceKind,
  Visit,
  Voice,
  Wish,
  YearReview,
} from './types';

const DAY_MS = 86_400_000;
/** 故事卡片上最多摆几张照片。 */
export const STORY_CARD_MEDIA = 4;
/** 故事卡片上每个人的文字最多摘多少字。 */
export const VOICE_EXCERPT_CHARS = 120;
/** 起止年份相差超过这个数，多半是手误；不逐年展开。与 fuzzyDate 的约定一致。 */
const MAX_YEAR_SPAN = 150;
const PEOPLE: readonly PersonId[] = ['a', 'b'];

/* ───────────────────────────── 小工具 ───────────────────────────── */

function byCreated(a: { createdAt: string; id: ID }, b: { createdAt: string; id: ID }): number {
  return compareIso(a.createdAt, b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

const byName = (a: Place, b: Place): number => a.name.localeCompare(b.name, 'zh-Hans-CN') || (a.id < b.id ? -1 : 1);

/**
 * 冻结的集合（immer 产出的快照）不会再变，可以按对象缓存派生的查找表；
 * 没冻结的（测试或脚本里直接改的对象）每次现算，免得拿到过期的结果。
 */
function memo<V>(cache: WeakMap<object, V>, key: object, build: () => V): V {
  if (!Object.isFrozen(key)) return build();
  let value = cache.get(key);
  if (value === undefined) {
    value = build();
    cache.set(key, value);
  }
  return value;
}

const voiceCache = new WeakMap<object, Map<string, Voice[]>>();

/** 写在某个对象上的文字，先写的在前。返回的数组不要修改。 */
function voicesOn(index: AtlasIndex, kind: Voice['target']['kind'], id: ID): readonly Voice[] {
  const table = memo(voiceCache, index.voices, () => {
    const map = new Map<string, Voice[]>();
    for (const voice of Object.values(index.voices)) {
      if (!voice?.target || !voice.text?.trim()) continue;
      const key = `${voice.target.kind}:${voice.target.id}`;
      const list = map.get(key);
      if (list) list.push(voice);
      else map.set(key, [voice]);
    }
    for (const list of map.values()) list.sort(byCreated);
    return map;
  });
  return table.get(`${kind}:${id}`) ?? [];
}

/** 一段时间覆盖的毫秒区间 [起, 止)；完全未知时返回 null。 */
function spanOf(t: FuzzyTime | undefined): [number, number] | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (const d of [t?.start, t?.end]) {
    if (!d) continue;
    const [s, e] = intervalOf(d);
    if (Number.isNaN(s)) continue;
    lo = Math.min(lo, s);
    hi = Math.max(hi, e);
  }
  return lo === Infinity ? null : [lo, hi];
}

/** 文字摘录：去掉多余空白与换行，超出 max 个字时在末尾加省略号。 */
export function excerpt(text: string, max = VOICE_EXCERPT_CHARS): string {
  const flat = text.trim().replace(/\s*\n+\s*/g, ' ').replace(/[ \t]+/g, ' ');
  const chars = [...flat];
  return chars.length > max ? `${chars.slice(0, max).join('').trimEnd()}…` : flat;
}

/** 本地日历上的一天（由调用方按本机时区给出，不要用 nowIso 的 UTC 日期）。 */
export interface LocalDay {
  year: number;
  month: number;
  day: number;
}

/**
 * 本机日历上的「今天」，给那年今日、纪念日用。时刻取自 nowIso()（测试换时钟时跟着变），
 * 再按本机时区换成年月日：北京时间凌晨 1 点时 UTC 还是前一天，直接截 nowIso 的日期会差一天。
 */
export function localToday(iso: ISODateTime = nowIso()): LocalDay {
  const t = new Date(iso);
  return { year: t.getFullYear(), month: t.getMonth() + 1, day: t.getDate() };
}

function isValidDay(d: LocalDay): boolean {
  return (
    Number.isInteger(d?.year) &&
    Number.isInteger(d?.month) &&
    Number.isInteger(d?.day) &&
    d.year >= 1 &&
    d.month >= 1 &&
    d.month <= 12 &&
    d.day >= 1 &&
    d.day <= daysInMonth(d.year, d.month)
  );
}

/** 从公元元年起算的天数，只用来算两天之间差几天。 */
function dayNumber(year: number, month: number, day: number): number {
  const t = new Date(0);
  t.setUTCFullYear(year, month - 1, day);
  t.setUTCHours(0, 0, 0, 0);
  return Math.round(t.getTime() / DAY_MS);
}

function fromDayNumber(n: number): LocalDay {
  const t = new Date(n * DAY_MS);
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() };
}

/** 2 月 29 日的纪念日在平年落在 2 月 28 日。 */
function anniversaryIn(year: number, month: number, day: number): LocalDay {
  return { year, month, day: Math.min(day, daysInMonth(year, month)) };
}

/* ───────────────────────────── 故事卡片 ───────────────────────────── */

export interface StoryVoice {
  author: PersonId;
  /** 摘录（最多 VOICE_EXCERPT_CHARS 个字，换行并成空格）。 */
  text: string;
  /** 原文，点开时用。 */
  voice: Voice;
}

export interface StoryRevisit {
  place: Place;
  /** 这是第几次来（按不同的经历计，同一段经历里来两次算一次）。至少是 2。 */
  nth: number;
  /** 第一次来的那段经历。 */
  first: { experience: Experience; visit: Visit; time?: FuzzyTime };
}

export interface StoryCard {
  experience: Experience;
  time?: FuzzyTime;
  cover?: Media;
  /** 最多 STORY_CARD_MEDIA 张；有封面时封面排第一，其余按故事里的顺序。 */
  media: Media[];
  mediaCount: number;
  /** 到过的地方，按记录顺序，不重复。 */
  places: Place[];
  /** 每个人最多一条：先取写在这段经历上的，没有再取写在它某次到访上的；按写下的先后排。 */
  voices: StoryVoice[];
  moment?: { label?: string };
  visitCount: number;
  /** 这段经历里有个地方以前来过时给出；挑最具体的那个地方（长椅优先于城市）。 */
  revisit?: StoryRevisit;
  /** 这段经历实现了哪些心愿。 */
  fulfilledWishes: Wish[];
}

/** 每个人最多一条文字：经历上的优先，其次是各次到访上的（按记录顺序）。 */
function storyVoices(index: AtlasIndex, experience: Experience, visits: readonly Visit[]): StoryVoice[] {
  const out: StoryVoice[] = [];
  for (const author of PEOPLE) {
    const own =
      voicesOn(index, 'experience', experience.id).find((v) => v.author === author) ??
      visits.flatMap((v) => voicesOn(index, 'visit', v.id)).find((v) => v.author === author);
    if (own) out.push({ author, text: excerpt(own.text), voice: own });
  }
  return out.sort((a, b) => byCreated(a.voice, b.voice));
}

/** 地点粒度：越小越具体。 */
const KIND_RANK: Record<PlaceKind, number> = {
  spot: 0,
  other: 0,
  street: 1,
  district: 2,
  city: 3,
  region: 4,
  country: 5,
};

/**
 * 「第 2 次来这里」：只有当以前那次的时间整个落在这一次之前，才算「以前来过」。
 * 时间待补或前后说不清（「2019 年」和「2019 年 5 月」）的不算，免得编出先后。
 */
function revisitOf(index: AtlasIndex, experience: Experience, visits: readonly Visit[]): StoryRevisit | undefined {
  let best: { r: StoryRevisit; rank: number } | undefined;
  const seen = new Set<ID>();
  visits.forEach((visit) => {
    const placeId = visit.placeId;
    if (placeId === undefined || seen.has(placeId)) return;
    seen.add(placeId);
    const place = index.places[placeId];
    if (!place) return;
    let mine = Infinity;
    for (const v of visits) {
      if (v.placeId !== placeId) continue;
      const span = spanOf(visitTime(index, v));
      if (span) mine = Math.min(mine, span[0]);
    }
    if (mine === Infinity) return;
    const earlier = new Set<ID>();
    let first: StoryRevisit['first'] | undefined;
    for (const row of visitsAtPlace(index, placeId)) {
      if (row.experience.id === experience.id) continue;
      const time = visitTime(index, row.visit);
      const span = spanOf(time);
      if (!span || span[1] > mine) continue;
      earlier.add(row.experience.id);
      first ??= time ? { experience: row.experience, visit: row.visit, time } : { experience: row.experience, visit: row.visit };
    }
    if (!first) return;
    const rank = KIND_RANK[place.kind] ?? 0;
    // 粒度相同时取记录里先出现的那个。
    if (!best || rank < best.rank) best = { r: { place, nth: earlier.size + 1, first }, rank };
  });
  return best?.r;
}

/** 故事卡片需要的一切。经历不存在时返回 undefined。 */
export function storyCard(index: AtlasIndex, experienceId: ID): StoryCard | undefined {
  const experience = index.experiences[experienceId];
  if (!experience) return undefined;
  const visits = visitsOfExperience(index, experienceId);
  const all = mediaOfExperience(index, experienceId);
  const cover = coverOf(index, experienceId);
  const ordered = cover ? [cover, ...all.filter((m) => m.id !== cover.id)] : all;
  const card: StoryCard = {
    experience,
    media: ordered.slice(0, STORY_CARD_MEDIA),
    mediaCount: all.length,
    places: placesOfExperience(index, experienceId),
    voices: storyVoices(index, experience, visits),
    visitCount: visits.length,
    fulfilledWishes: wishesOfExperience(index, experienceId),
  };
  const time = experienceTime(index, experience);
  if (time) card.time = time;
  if (cover) card.cover = cover;
  if (experience.moment) card.moment = experience.moment;
  const revisit = revisitOf(index, experience, visits);
  if (revisit) card.revisit = revisit;
  return card;
}

/* ───────────────────────────── 心愿 ───────────────────────────── */

/** 被这段经历实现的心愿，先许下的在前。 */
export function wishesOfExperience(index: AtlasIndex, experienceId: ID): Wish[] {
  return Object.values(index.wishes)
    .filter((w) => w.fulfilledBy?.includes(experienceId))
    .sort(byCreated);
}

/** 想在这个地方实现的心愿：还没实现的在前，各自按许下的先后。 */
export function wishesAtPlace(index: AtlasIndex, placeId: ID): Wish[] {
  return Object.values(index.wishes)
    .filter((w) => w.placeId === placeId)
    .sort((a, b) => Number(!!a.fulfilledBy?.length) - Number(!!b.fulfilledBy?.length) || byCreated(a, b));
}

/* ───────────────────────────── 一个地方的年轮 ───────────────────────────── */

export interface PlaceVisitEntry {
  visit: Visit;
  experience: Experience;
  /** 这次到访实际所在的地方（includeDescendants 时可能是下级地方）。 */
  place: Place;
  time?: FuzzyTime;
  media: Media[];
  /** 写在这次到访上的文字；某个人没在到访上写时，补上他写在整段经历上的。 */
  voices: Voice[];
}

export interface PlaceYear {
  /** null = 时间待补。 */
  year: number | null;
  visits: PlaceVisitEntry[];
}

function visitVoices(index: AtlasIndex, visit: Visit): Voice[] {
  const own = voicesOn(index, 'visit', visit.id);
  const authors = new Set(own.map((v) => v.author));
  const fromStory = voicesOn(index, 'experience', visit.experienceId).filter((v) => !authors.has(v.author));
  return [...own, ...fromStory];
}

/**
 * 一个地方这些年的到访，按年份分组：年份升序，时间待补的一组（year = null）放最后。
 * 跨年的到访放在开始的那一年；组内按时间排序。
 */
export function placeYears(index: AtlasIndex, placeId: ID, opts?: { includeDescendants?: boolean }): PlaceYear[] {
  if (!index.places[placeId]) return [];
  const groups = new Map<number | null, PlaceVisitEntry[]>();
  for (const { visit, experience } of visitsAtPlace(index, placeId, opts)) {
    const place = visit.placeId !== undefined ? index.places[visit.placeId] : undefined;
    if (!place) continue;
    const time = visitTime(index, visit);
    const entry: PlaceVisitEntry = {
      visit,
      experience,
      place,
      media: mediaOfVisit(index, visit.id),
      voices: visitVoices(index, visit),
    };
    if (time) entry.time = time;
    const year = yearOf(time) ?? null;
    const list = groups.get(year);
    if (list) list.push(entry);
    else groups.set(year, [entry]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : a - b))
    .map(([year, visits]) => ({ year, visits }));
}

/** 一次到访的代表照片：这段经历指定的封面若在这次到访里就用它；否则第一张图片；没有图片取第一段视频。 */
export function coverOfVisit(index: AtlasIndex, visitId: ID): Media | undefined {
  const visit = index.visits[visitId];
  if (!visit) return undefined;
  const media = mediaOfVisit(index, visitId);
  const chosen = index.experiences[visit.experienceId]?.coverMediaId;
  return (chosen !== undefined ? media.find((m) => m.id === chosen) : undefined) ?? media.find((m) => m.kind === 'image') ?? media[0];
}

export interface ThenAndNowSide {
  year: number;
  visit: Visit;
  experience: Experience;
  time?: FuzzyTime;
  media: Media;
}

/**
 * 同一个地方「那时和现在」默认摆哪两张：最早一年里第一次有照片的到访，和最近一年里最后一次有照片的到访，
 * 各取代表照片。有照片的到访不足两个不同年份时返回 null。
 */
export function thenAndNow(
  index: AtlasIndex,
  placeId: ID,
  opts?: { includeDescendants?: boolean },
): { then: ThenAndNowSide; now: ThenAndNowSide } | null {
  const side = (year: number, entry: PlaceVisitEntry): ThenAndNowSide | undefined => {
    const media = coverOfVisit(index, entry.visit.id);
    if (!media) return undefined;
    const out: ThenAndNowSide = { year, visit: entry.visit, experience: entry.experience, media };
    if (entry.time) out.time = entry.time;
    return out;
  };
  const years = placeYears(index, placeId, opts).filter((g): g is PlaceYear & { year: number } => g.year !== null);
  let then: ThenAndNowSide | undefined;
  for (const g of years) {
    for (const entry of g.visits) then ??= side(g.year, entry);
    if (then) break;
  }
  let now: ThenAndNowSide | undefined;
  for (const g of [...years].reverse()) {
    for (const entry of [...g.visits].reverse()) now ??= side(g.year, entry);
    if (now) break;
  }
  if (!then || !now || then.year === now.year) return null;
  return { then, now };
}

/* ───────────────────────────── 照片时间轴 ───────────────────────────── */

/** 照片的时间：拍摄时间；没有就取所属到访时间的起点（保持原有精度）；都不知道时 undefined。 */
export function mediaDate(index: AtlasIndex, media: Media): FuzzyDate | undefined {
  if (fuzzyDateParts(media.takenAt)) return media.takenAt;
  const visit = index.visits[media.visitId];
  const start = visit ? visitTime(index, visit)?.start : undefined;
  return fuzzyDateParts(start) ? start : undefined;
}

export interface MediaTimelineGroup {
  /** 缺省 = 时间待补。 */
  year?: number;
  /** 缺省 = 只知道年份（或时间待补）。 */
  month?: number;
  /** 「2021 年 5 月」「2021 年（月份不详）」「时间待补」。 */
  label: string;
  media: Media[];
}

/**
 * 全部照片按年、月分组，从新到旧。
 * 只记得年份（含「那年夏天」）的照片归进「某年（月份不详）」，放在那一年的最后，不塞进任何一个月；
 * 没有时间的放在最后的「时间待补」。组内也是从新到旧，时间相同按添加的先后。
 */
export function mediaTimeline(index: AtlasIndex): MediaTimelineGroup[] {
  type Row = { m: Media; d?: FuzzyDate };
  const groups = new Map<string, { year?: number; month?: number; rows: Row[] }>();
  for (const m of Object.values(index.media)) {
    const d = mediaDate(index, m);
    const p = fuzzyDateParts(d);
    const key = p ? `${p.year}:${p.month ?? 0}` : 'unknown';
    let g = groups.get(key);
    if (!g) {
      g = { rows: [] };
      if (p) g.year = p.year;
      if (p?.month !== undefined) g.month = p.month;
      groups.set(key, g);
    }
    g.rows.push(d ? { m, d } : { m });
  }
  const ordered = [...groups.values()].sort((a, b) => {
    if (a.year === undefined) return b.year === undefined ? 0 : 1;
    if (b.year === undefined) return -1;
    if (a.year !== b.year) return b.year - a.year;
    // 同一年里：月份从新到旧，「月份不详」在最后。
    return (b.month ?? -1) - (a.month ?? -1);
  });
  return ordered.map((g) => {
    const rows = g.rows.sort((x, y) =>
      g.year === undefined ? byCreated(y.m, x.m) : compareFuzzyDate(y.d, x.d) || byCreated(x.m, y.m),
    );
    const label =
      g.year === undefined
        ? UNKNOWN_TIME_TEXT
        : g.month === undefined
          ? `${g.year} 年（月份不详）`
          : `${g.year} 年 ${g.month} 月`;
    const out: MediaTimelineGroup = { label, media: rows.map((r) => r.m) };
    if (g.year !== undefined) out.year = g.year;
    if (g.month !== undefined) out.month = g.month;
    return out;
  });
}

/* ───────────────────────────── 那年今日 ───────────────────────────── */

export interface OnThisDayItem {
  experience: Experience;
  visit?: Visit;
  time?: FuzzyTime;
  /** 那件事发生在哪一年。 */
  year: number;
  /** 0 = 就是今天这个日子；负数 = 往年今天之前几天，正数 = 之后几天。 */
  daysFromToday: number;
}

export interface OnThisDayGroup {
  /** 几年前（至少 1）。 */
  yearsAgo: number;
  /** today.year - yearsAgo。跨年的窗口里，个别条目的 year 可能比它早一年，以条目上的为准。 */
  year: number;
  items: OnThisDayItem[];
}

/** 这段时间里某月某日落在哪一年（与 onThisDay 的匹配规则一致）；对不上时 undefined。 */
function yearOfMonthDay(t: FuzzyTime | undefined, month: number, day: number): number | undefined {
  const s = fuzzyDateParts(t?.start);
  const e = fuzzyDateParts(t?.end);
  const full = (p: FuzzyDateParts | null): p is FuzzyDateParts & { month: number; day: number } =>
    !!p && p.month !== undefined && p.day !== undefined;
  if (full(s) && full(e)) {
    const lo = Math.min(dayNumber(s.year, s.month, s.day), dayNumber(e.year, e.month, e.day));
    const hi = Math.max(dayNumber(s.year, s.month, s.day), dayNumber(e.year, e.month, e.day));
    const from = Math.min(s.year, e.year);
    const to = Math.min(Math.max(s.year, e.year), from + MAX_YEAR_SPAN);
    for (let y = from; y <= to; y++) {
      if (day > daysInMonth(y, month)) continue;
      const n = dayNumber(y, month, day);
      if (n >= lo && n <= hi) return y;
    }
    return undefined;
  }
  if (full(s)) return s.month === month && s.day === day ? s.year : undefined;
  if (full(e)) return e.month === month && e.day === day ? e.year : undefined;
  return undefined;
}

/**
 * 「那年今日」：往年的今天（以及前后 windowDays 天）发生的回忆，按「几年前」分组，近的年份在前。
 * 今年的不算；只匹配精确到日的时间（只记得月份的回忆不会被猜成某一天）。
 * 平年的 2 月 28 日也会带上闰年 2 月 29 日的回忆。同一段经历只出现一次，取离今天最近的那天。
 */
export function memoriesOnThisDay(index: AtlasIndex, today: LocalDay, windowDays = 0): OnThisDayGroup[] {
  if (!isValidDay(today)) return [];
  const w = Math.max(0, Math.min(31, Math.trunc(Number(windowDays) || 0)));
  const base = dayNumber(today.year, today.month, today.day);
  const best = new Map<ID, OnThisDayItem & { yearsAgo: number }>();
  // 从 0 - w 起数，免得 w 为 0 时得到 -0。
  for (let offset = 0 - w; offset <= w; offset++) {
    const shifted = fromDayNumber(base + offset);
    const days: [number, number][] = [[shifted.month, shifted.day]];
    if (shifted.month === 2 && shifted.day === 28 && daysInMonth(shifted.year, 2) === 28) days.push([2, 29]);
    for (const [month, day] of days) {
      for (const row of onThisDay(index, month, day)) {
        const time = row.visit ? visitTime(index, row.visit) : row.experience.time;
        const year = yearOfMonthDay(time, month, day);
        if (year === undefined) continue;
        const yearsAgo = shifted.year - year;
        if (yearsAgo <= 0) continue;
        const prev = best.get(row.experience.id);
        if (prev && Math.abs(prev.daysFromToday) <= Math.abs(offset)) continue;
        const item: OnThisDayItem & { yearsAgo: number } = { experience: row.experience, year, daysFromToday: offset, yearsAgo };
        if (row.visit) item.visit = row.visit;
        if (hasKnownTime(time)) item.time = time;
        best.set(row.experience.id, item);
      }
    }
  }
  const groups = new Map<number, OnThisDayItem[]>();
  for (const { yearsAgo, ...item } of best.values()) {
    const list = groups.get(yearsAgo);
    if (list) list.push(item);
    else groups.set(yearsAgo, [item]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([yearsAgo, items]) => ({
      yearsAgo,
      year: today.year - yearsAgo,
      items: items.sort(
        (a, b) =>
          Math.abs(a.daysFromToday) - Math.abs(b.daysFromToday) ||
          compareFuzzyTime(a.time, b.time) ||
          byCreated(a.experience, b.experience),
      ),
    }));
}

/* ───────────────────────────── 重要时刻与纪念日 ───────────────────────────── */

export interface MomentEntry {
  experience: Experience;
  /** 纪念戳上的名字；两个人没起名字时缺省。 */
  label?: string;
  time?: FuzzyTime;
  cover?: Media;
  places: Place[];
}

/** 全部重要时刻，按时间排序（时间待补的在最后）。 */
export function moments(index: AtlasIndex): MomentEntry[] {
  return Object.values(index.experiences)
    .filter((e) => !!e.moment)
    .map((experience) => {
      const entry: MomentEntry = { experience, places: placesOfExperience(index, experience.id) };
      const label = experience.moment?.label?.trim();
      if (label) entry.label = label;
      const time = experienceTime(index, experience);
      if (time) entry.time = time;
      const cover = coverOf(index, experience.id);
      if (cover) entry.cover = cover;
      return entry;
    })
    .sort((a, b) => compareFuzzyTime(a.time, b.time) || byCreated(a.experience, b.experience));
}

export interface Anniversary {
  /** together = 在一起的日子；moment = 某个重要时刻的周年。 */
  kind: 'together' | 'moment';
  /** kind 为 moment 时是那段经历。 */
  experience?: Experience;
  /** 「在一起」、重要时刻的名字，或经历标题。 */
  label: string;
  /** 记下的那一天，原有精度。 */
  date: FuzzyDate;
  /** 只有精确到日、而且不是「大约」时才有：下一个（或今天的）周年。 */
  next?: { nth: number; date: LocalDay; inDays: number };
  /** 在一起的第几天，当天算第 1 天。只在 together、精确到日、日子不在将来时有。 */
  dayNumber?: number;
  /** 现成的一句话，例如「在一起 7 周年还有 12 天」「2019 年 5 月在一起，已经 7 年多了」。 */
  text: string;
}

const MOMENT_ANNIVERSARY_WINDOW = 7;

function exactDay(d: FuzzyDate | undefined): (FuzzyDateParts & { month: number; day: number }) | null {
  const p = fuzzyDateParts(d);
  if (!p || d?.approx || p.month === undefined || p.day === undefined) return null;
  return p as FuzzyDateParts & { month: number; day: number };
}

function nextAnniversary(p: { year: number; month: number; day: number }, today: LocalDay): Anniversary['next'] {
  const t = dayNumber(today.year, today.month, today.day);
  let date = anniversaryIn(today.year, p.month, p.day);
  let nth = today.year - p.year;
  if (dayNumber(date.year, date.month, date.day) < t) {
    date = anniversaryIn(today.year + 1, p.month, p.day);
    nth++;
  }
  return { nth, date, inDays: dayNumber(date.year, date.month, date.day) - t };
}

/** 只知道月份或年份的「在一起」：说一句温和的话，不编出具体哪一天。 */
function gentleTogether(since: FuzzyDate, p: FuzzyDateParts, today: LocalDay): string {
  const when = `${formatFuzzyDate(since)}在一起`;
  if (p.month !== undefined) {
    const months = (today.year - p.year) * 12 + (today.month - p.month);
    if (months < 0) return when;
    if (months === 0) return `${when}，就是这个月`;
    if (months % 12 === 0) return `${when}，这个月满 ${months / 12} 年`;
    if (months < 12) return `${when}，到现在大约 ${months} 个月`;
    return `${when}，已经 ${Math.floor(months / 12)} 年多了`;
  }
  const years = today.year - p.year;
  if (years < 0) return when;
  if (years === 0) return `${when}，就是今年`;
  return `${when}，今年是第 ${years + 1} 个年头`;
}

function togetherOf(since: FuzzyDate, today: LocalDay): Anniversary | undefined {
  const p = fuzzyDateParts(since);
  if (!p) return undefined;
  const base: Anniversary = { kind: 'together', label: '在一起', date: since, text: '' };
  const exact = exactDay(since);
  const t = dayNumber(today.year, today.month, today.day);
  if (!exact) return { ...base, text: gentleTogether(since, p, today) };
  const start = dayNumber(exact.year, exact.month, exact.day);
  if (start > t) return { ...base, text: `${formatFuzzyDate({ value: since.value.slice(0, 10) })}在一起` };
  const next = nextAnniversary(exact, today)!;
  const dayNo = t - start + 1;
  let text: string;
  if (next.nth === 0) text = '今天是在一起的第 1 天';
  else if (next.inDays === 0) text = `今天是在一起 ${next.nth} 周年`;
  else text = `在一起 ${next.nth} 周年还有 ${next.inDays} 天`;
  return { ...base, next, dayNumber: dayNo, text };
}

/**
 * 纪念日：第一项是「在一起」（设了 couple.since 才有）；
 * 之后是周年在 withinDays 天内（含今天）的重要时刻，近的在前。重要时刻只认精确到日、不是「大约」的时间。
 * today 由调用方按本机日历给出。
 */
export function anniversaries(index: AtlasIndex, today: LocalDay, opts?: { withinDays?: number }): Anniversary[] {
  if (!isValidDay(today)) return [];
  const out: Anniversary[] = [];
  const since = index.couple?.since;
  const together = since ? togetherOf(since, today) : undefined;
  if (together) out.push(together);
  const within = Math.max(0, Math.trunc(opts?.withinDays ?? MOMENT_ANNIVERSARY_WINDOW));
  const upcoming: Anniversary[] = [];
  for (const entry of moments(index)) {
    const date = entry.time?.start;
    const exact = exactDay(date);
    if (!date || !exact) continue;
    const next = nextAnniversary(exact, today)!;
    if (next.nth < 1 || next.inDays > within) continue;
    const label = entry.label ?? (entry.experience.title.trim() || '这段回忆');
    const text = next.inDays === 0 ? `今天是「${label}」${next.nth} 周年` : `「${label}」${next.nth} 周年还有 ${next.inDays} 天`;
    upcoming.push({ kind: 'moment', experience: entry.experience, label, date, next, text });
  }
  upcoming.sort((a, b) => a.next!.inDays - b.next!.inDays || compareFuzzyDate(a.date, b.date));
  return [...out, ...upcoming];
}

/* ───────────────────────────── 年度小册 ───────────────────────────── */

export type ReviewPickView =
  | { kind: 'place'; place: Place; note?: string }
  | { kind: 'experience'; experience: Experience; note?: string };

export interface ReviewView {
  year: number;
  /** 年度回顾记录的 id（年份字符串，例如 "2025"），写文字时用作 Voice.target.id。 */
  reviewId: string;
  review?: YearReview;
  /** 两个人挑进小册的，按挑选顺序；已经不在的跳过。 */
  picks: ReviewPickView[];
  /** 两个人写给这一年的话。 */
  voices: Voice[];
  /** 给人挑的候选，不是统计。 */
  candidates: {
    experiences: Experience[];
    places: { place: Place; visits: Visit[] }[];
    /** 这一年第一次去的地方（连同它下面的地方一起算；只知道年份的也算），按第一次的时间排。 */
    firstTimePlaces: Place[];
  };
}

/** 一个地方（含下级地方）最早一次有时间的到访；都没有时间时 undefined。 */
function firstKnownVisit(index: AtlasIndex, placeId: ID): FuzzyTime | undefined {
  // visitsAtPlace 已按时间排好、未知时间在最后：第一项没有时间，就说明一次都没有。
  const first = visitsAtPlace(index, placeId, { includeDescendants: true })[0];
  return first ? visitTime(index, first.visit) : undefined;
}

/** 某一年的小册：已挑的、两个人的话，以及可以挑的候选。 */
export function reviewOf(index: AtlasIndex, year: number): ReviewView {
  const reviewId = String(year).padStart(4, '0');
  const review = index.reviews[reviewId] ?? Object.values(index.reviews).find((r) => r.year === year);
  const picks: ReviewPickView[] = [];
  for (const pick of review?.picks ?? []) {
    const note = pick.note?.trim();
    if (pick.kind === 'place') {
      const place = index.places[pick.id];
      if (place) picks.push(note ? { kind: 'place', place, note } : { kind: 'place', place });
    } else if (pick.kind === 'experience') {
      const experience = index.experiences[pick.id];
      if (experience) picks.push(note ? { kind: 'experience', experience, note } : { kind: 'experience', experience });
    }
  }
  const places = placesInYear(index, year);
  const firstTimePlaces = Object.values(index.places)
    .map((place) => ({ place, first: firstKnownVisit(index, place.id) }))
    .filter((x) => yearOf(x.first) === year)
    .sort((a, b) => compareFuzzyTime(a.first, b.first) || byName(a.place, b.place))
    .map((x) => x.place);
  const view: ReviewView = {
    year,
    reviewId: review?.id ?? reviewId,
    picks,
    voices: [...voicesOn(index, 'review', review?.id ?? reviewId)],
    candidates: { experiences: experiencesInYear(index, year), places, firstTimePlaces },
  };
  if (review) view.review = review;
  return view;
}

/* ───────────────────────────── 地图上的先后 ───────────────────────────── */

/** 与 map 模块的 MapLink 结构相同；这里不依赖 map 模块。 */
export interface StoryLink {
  from: GeoPoint;
  to: GeoPoint;
  /** confirmed = 两人确认过的先后顺序；recorded = 只是记录顺序，不代表走过的路。 */
  style: 'confirmed' | 'recorded';
}

/**
 * 一段经历里相邻两次到访之间的连线，按记录顺序；只取有坐标的地方，同一个点连续出现时不连。
 * 两个人没有确认过顺序时一律是 recorded，界面要注明「先后顺序，不是走过的路」。
 */
export function experienceLinks(index: AtlasIndex, experienceId: ID): StoryLink[] {
  const experience = index.experiences[experienceId];
  if (!experience) return [];
  const style: StoryLink['style'] = experience.orderConfirmed ? 'confirmed' : 'recorded';
  const links: StoryLink[] = [];
  let prev: GeoPoint | undefined;
  for (const visit of visitsOfExperience(index, experienceId)) {
    const point = visit.placeId !== undefined ? index.places[visit.placeId]?.geo?.point : undefined;
    if (!isValidGeoPoint(point)) continue;
    if (prev && (prev.lat !== point.lat || prev.lng !== point.lng)) {
      links.push({ from: { lat: prev.lat, lng: prev.lng }, to: { lat: point.lat, lng: point.lng }, style });
    }
    prev = point;
  }
  return links;
}

/* ───────────────────────────── 轮到你写几句 ───────────────────────────── */

export interface PendingVoice {
  experience: Experience;
  /** 写了的那个人。 */
  from: PersonId;
  /** 对方最近改过的那段文字。 */
  voice: Voice;
}

/** 对方写了几句、自己还一个字没写的经历（经历和它的到访上都算），对方最近写的在前。 */
export function voicesPending(index: AtlasIndex, me: PersonId): PendingVoice[] {
  const other: PersonId = me === 'a' ? 'b' : 'a';
  const out: PendingVoice[] = [];
  for (const experience of Object.values(index.experiences)) {
    const all = [
      ...voicesOn(index, 'experience', experience.id),
      ...experience.visitIds.flatMap((id) => voicesOn(index, 'visit', id)),
    ];
    if (all.some((v) => v.author === me)) continue;
    const theirs = all
      .filter((v) => v.author === other)
      .sort((a, b) => compareIso(b.updatedAt, a.updatedAt) || byCreated(a, b));
    if (theirs[0]) out.push({ experience, from: other, voice: theirs[0] });
  }
  return out.sort((a, b) => compareIso(b.voice.updatedAt, a.voice.updatedAt) || byCreated(a.experience, b.experience));
}

/* ───────────────────────────── 待整理 ───────────────────────────── */

export interface TidyStory {
  experience: Experience;
  cover?: Media;
  mediaCount: number;
  places: Place[];
}

export interface TidyVisit {
  visit: Visit;
  experience: Experience;
  time?: FuzzyTime;
  /** 前 STORY_CARD_MEDIA 张。 */
  media: Media[];
  mediaCount: number;
  /** 这次到访的照片里读到的定位（中位点），可交给 suggestPlaces 找附近的地方。只在私密界面用。 */
  photoPoint?: GeoPoint;
}

export interface TidyPlace {
  place: Place;
  visitCount: number;
  wishes: Wish[];
  /** 最近一次到访的时间。 */
  lastTime?: FuzzyTime;
}

export interface TidyMedia {
  media: Media;
  /** file = 时间来自文件信息（视频容器、文件名）；approx = 标了「大约」。 */
  reason: 'file' | 'approx';
  visit?: Visit;
  experience?: Experience;
  place?: Place;
}

export interface TidyBuckets {
  /** 时间待补的经历，最近写下的在前。 */
  undated: TidyStory[];
  /** 地点待补的到访，按时间排序。完全空着的到访（没照片、没时间、没文字）不算。 */
  placeless: TidyVisit[];
  /** 有称呼、还没放上地图的地方（至少被一次到访或一个心愿用到），回忆多的在前。 */
  unmapped: TidyPlace[];
  /** 时间不太可靠的照片，按时间排序。两个人自己填的「大约」是他们的决定，不在这里。 */
  roughTimes: TidyMedia[];
  /** 轮到「我」写几句的经历；没传 me 时为空。 */
  pendingVoices: PendingVoice[];
  /** 以上各项的条数之和，用于入口上的数字；为 0 时入口不显示。 */
  total: number;
}

function isEmptyVisit(index: AtlasIndex, visit: Visit): boolean {
  return (
    !visit.mediaIds.some((id) => !!index.media[id]) &&
    !hasKnownTime(visit.time) &&
    !visit.title?.trim() &&
    !visit.note?.trim() &&
    !voicesOn(index, 'visit', visit.id).length
  );
}

/** 「待整理」的几个抽屉。me = 当前解锁的人，用来找轮到他写的经历。 */
export function tidyBuckets(index: AtlasIndex, me?: PersonId | null): TidyBuckets {
  const undated = undatedExperiences(index).map((experience): TidyStory => {
    const item: TidyStory = {
      experience,
      mediaCount: mediaOfExperience(index, experience.id).length,
      places: placesOfExperience(index, experience.id),
    };
    const cover = coverOf(index, experience.id);
    if (cover) item.cover = cover;
    return item;
  });

  const placeless = visitsWithoutPlace(index)
    .filter((visit) => !isEmptyVisit(index, visit))
    .map((visit): TidyVisit => {
      const media = mediaOfVisit(index, visit.id);
      const item: TidyVisit = {
        visit,
        experience: index.experiences[visit.experienceId]!,
        media: media.slice(0, STORY_CARD_MEDIA),
        mediaCount: media.length,
      };
      const time = visitTime(index, visit);
      if (time) item.time = time;
      const point = medianPoint(media.map((m) => m.originalGeo));
      if (point) item.photoPoint = point;
      return item;
    });

  const visitsByPlace = new Map<ID, Visit[]>();
  for (const visit of Object.values(index.visits)) {
    if (visit.placeId === undefined || !index.experiences[visit.experienceId]) continue;
    const list = visitsByPlace.get(visit.placeId);
    if (list) list.push(visit);
    else visitsByPlace.set(visit.placeId, [visit]);
  }
  const unmapped = Object.values(index.places)
    .filter((p) => !isValidGeoPoint(p.geo?.point))
    .map((place): TidyPlace => {
      const visits = visitsByPlace.get(place.id) ?? [];
      const item: TidyPlace = { place, visitCount: visits.length, wishes: wishesAtPlace(index, place.id) };
      const last = latestTime(index, visits);
      if (last) item.lastTime = last;
      return item;
    })
    .filter((x) => x.visitCount > 0 || x.wishes.length > 0)
    .sort((a, b) => b.visitCount - a.visitCount || byName(a.place, b.place));

  const roughTimes = Object.values(index.media)
    .filter((m) => !!fuzzyDateParts(m.takenAt) && (m.takenAtSource === 'file' || (!!m.takenAt?.approx && m.takenAtSource !== 'manual')))
    .sort((a, b) => compareFuzzyDate(a.takenAt, b.takenAt) || byCreated(a, b))
    .map((media): TidyMedia => {
      const item: TidyMedia = { media, reason: media.takenAtSource === 'file' ? 'file' : 'approx' };
      const visit = index.visits[media.visitId];
      if (visit) {
        item.visit = visit;
        const experience = index.experiences[visit.experienceId];
        if (experience) item.experience = experience;
        const place = visit.placeId !== undefined ? index.places[visit.placeId] : undefined;
        if (place) item.place = place;
      }
      return item;
    });

  const pendingVoices = me ? voicesPending(index, me) : [];
  return {
    undated,
    placeless,
    unmapped,
    roughTimes,
    pendingVoices,
    total: undated.length + placeless.length + unmapped.length + roughTimes.length + pendingVoices.length,
  };
}

/* ───────────────────────────── 最近去过的地方 ───────────────────────────── */

export interface RecentPlace {
  place: Place;
  /** 最近一次到访的时间；这个地方的到访都还没有时间时缺省。 */
  lastTime?: FuzzyTime;
  visitCount: number;
}

/** 一组到访里最晚的那次的时间（比较的是每次到访的结束，没有结束就用开始）。 */
function latestTime(index: AtlasIndex, visits: readonly Visit[]): FuzzyTime | undefined {
  let best: { time: FuzzyTime; tail: FuzzyDate } | undefined;
  for (const visit of visits) {
    const time = visitTime(index, visit);
    const tail = time?.end ?? time?.start;
    if (!time || !tail || !fuzzyDateParts(tail)) continue;
    if (!best || compareFuzzyDate(tail, best.tail) > 0) best = { time, tail };
  }
  return best?.time;
}

/**
 * 按最近一次到访的时间排序的地方（最近的在前）。到访都没有时间的地方排在后面，
 * 按最近写下的那次到访排。limit 缺省为 5。
 */
export function recentPlaces(index: AtlasIndex, limit = 5): RecentPlace[] {
  const byPlace = new Map<ID, Visit[]>();
  for (const visit of Object.values(index.visits)) {
    if (visit.placeId === undefined || !index.places[visit.placeId] || !index.experiences[visit.experienceId]) continue;
    const list = byPlace.get(visit.placeId);
    if (list) list.push(visit);
    else byPlace.set(visit.placeId, [visit]);
  }
  const rows = [...byPlace.entries()].map(([placeId, visits]) => {
    const lastTime = latestTime(index, visits);
    const lastWritten = visits.reduce((a, b) => (compareIso(a.createdAt, b.createdAt) >= 0 ? a : b));
    return { place: index.places[placeId]!, lastTime, visitCount: visits.length, lastWritten };
  });
  rows.sort((a, b) => {
    const ta = a.lastTime?.end ?? a.lastTime?.start;
    const tb = b.lastTime?.end ?? b.lastTime?.start;
    if (ta && tb) {
      const c = compareFuzzyDate(tb, ta);
      if (c) return c;
    } else if (ta || tb) {
      return ta ? -1 : 1;
    }
    return compareIso(b.lastWritten.createdAt, a.lastWritten.createdAt) || byName(a.place, b.place);
  });
  return rows.slice(0, Math.max(0, Math.trunc(limit))).map(({ place, lastTime, visitCount }) => {
    const out: RecentPlace = { place, visitCount };
    if (lastTime) out.lastTime = lastTime;
    return out;
  });
}

/* ───────────────────────────── 邮戳日期轮的月份尺 ───────────────────────────── */

export interface YearMonths {
  year: number;
  /** 有回忆的月份（1–12），升序。 */
  months: number[];
  /** 这一年里有只记得年份（或季节）的回忆。 */
  monthUnknown: boolean;
}

/**
 * 每个有回忆的年份里，哪些月份有回忆，以及有没有「月份不详」的回忆。年份升序，
 * 与 yearsWithMemories 列出的年份一致。时间取各次到访的时间；没有到访的经历取经历自己的时间。
 * 跨月的到访，经过的每个月都算；只知道年份的，不归进任何一个月。
 */
type MonthMarks = Map<number, { months: Set<number>; unknown: boolean }>;

function marksOf(marks: MonthMarks, y: number): { months: Set<number>; unknown: boolean } {
  let e = marks.get(y);
  if (!e) {
    e = { months: new Set(), unknown: false };
    marks.set(y, e);
  }
  return e;
}

export function yearMonths(index: AtlasIndex): YearMonths[] {
  const years: MonthMarks = new Map();
  const markTime = (into: MonthMarks, t: FuzzyTime | undefined): void => {
    const entry = (y: number) => marksOf(into, y);
    const s = fuzzyDateParts(t?.start);
    const e = fuzzyDateParts(t?.end);
    if (s && e && s.month !== undefined && e.month !== undefined) {
      const a = s.year * 12 + s.month - 1;
      const b = e.year * 12 + e.month - 1;
      const lo = Math.min(a, b);
      const hi = Math.min(Math.max(a, b), lo + MAX_YEAR_SPAN * 12);
      for (let k = lo; k <= hi; k++) entry(Math.floor(k / 12)).months.add((k % 12) + 1);
      return;
    }
    for (const p of [s, e]) {
      if (!p) continue;
      if (p.month !== undefined) entry(p.year).months.add(p.month);
      else entry(p.year).unknown = true;
    }
    if (s && e) {
      const lo = Math.min(s.year, e.year);
      const hi = Math.min(Math.max(s.year, e.year), lo + MAX_YEAR_SPAN);
      for (let y = lo + 1; y < hi; y++) entry(y).unknown = true;
    }
  };
  for (const experience of Object.values(index.experiences)) {
    const visits = visitsOfExperience(index, experience.id);
    const own: MonthMarks = new Map();
    if (visits.length) for (const visit of visits) markTime(own, visitTime(index, visit));
    else markTime(own, experienceTime(index, experience));
    // 经历自己的时间跨到、但到访没有覆盖的年份（yearsWithMemories 会列出它们）记为「月份不详」。
    for (const y of yearsSpanned(experience.time)) if (!own.has(y)) marksOf(own, y).unknown = true;
    for (const [y, e] of own) {
      const target = marksOf(years, y);
      for (const m of e.months) target.months.add(m);
      if (e.unknown) target.unknown = true;
    }
  }
  return [...years.entries()]
    .sort(([a], [b]) => a - b)
    .map(([year, e]) => ({ year, months: [...e.months].sort((a, b) => a - b), monthUnknown: e.unknown }));
}
