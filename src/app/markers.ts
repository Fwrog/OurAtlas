/**
 * 大地图上的照片邮票：每个「去过或想去、而且有坐标」的地方一枚。
 *
 * 规则（测试见 markers.test.ts）：
 * - 没有到访、也不是心愿的地方不画（地方簿里新建的地方不会被画成一枚「时间待补」的到访邮戳）。
 * - 有到访的画成照片邮票：封面取最近一次有照片的到访（coverOfVisit），后面叠较早几次的封面；
 *   重要时刻用纪念戳；数量是这里有几段回忆（同一段经历里来两次算一段）。
 * - 只有未实现的心愿的地方画成虚线空邮票位。
 * - 日期轮选了年份（和月份）时，别的年份的邮票变淡而不是消失；心愿没有年份，也变淡。
 *   只记得年份的回忆在选了某个月时变淡，不被归进那个月。
 *
 * placeStamps 只依赖 places、visits、experiences、media、wishes 这几张表，外壳按这几张表缓存，
 * 写字、同步元数据不会让它重算，更不会让地图跳动。
 */
import { compareFuzzyTime, fuzzyDateParts } from '@/model/fuzzyDate';
import { isValidGeoPoint } from '@/model/geo';
import { visitTime } from '@/model/queries';
import { coverOfVisit } from '@/model/stories';
import type { AtlasIndex, Experience, FuzzyDate, FuzzyTime, ID, Media, Place, Visit, Wish } from '@/model/types';
import type { FrameTarget, MapMarker } from '@/map/types';

/** 「全部」、某一年、或「时间待补」。 */
export type DialYear = number | 'all' | 'unknown';
/** null = 整年；'unknown' = 月份不详。 */
export type DialMonth = number | 'unknown' | null;

export interface StampFilter {
  year: DialYear;
  month: DialMonth;
}

export const NO_FILTER: StampFilter = { year: 'all', month: null };

/** 起止年份相差太大多半是手误，不逐年展开（与 model 的约定一致）。 */
const MAX_YEAR_SPAN = 150;

type MonthMarks = Map<number, { months: Set<number>; unknown: boolean }>;

/** 一段时间落在哪些年、哪些月；只知道年份的记为「月份不详」。与 stories.yearMonths 的规则一致。 */
export function monthMarks(t: FuzzyTime | undefined): MonthMarks | null {
  const s = fuzzyDateParts(t?.start);
  const e = fuzzyDateParts(t?.end);
  if (!s && !e) return null;
  const marks: MonthMarks = new Map();
  const entry = (y: number) => {
    let m = marks.get(y);
    if (!m) marks.set(y, (m = { months: new Set(), unknown: false }));
    return m;
  };
  if (s && e && s.month !== undefined && e.month !== undefined) {
    const a = s.year * 12 + s.month - 1;
    const b = e.year * 12 + e.month - 1;
    const lo = Math.min(a, b);
    const hi = Math.min(Math.max(a, b), lo + MAX_YEAR_SPAN * 12);
    for (let k = lo; k <= hi; k++) entry(Math.floor(k / 12)).months.add((k % 12) + 1);
    return marks;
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
  return marks;
}

export interface StampVisit {
  visit: Visit;
  experience: Experience;
  time?: FuzzyTime;
  /** null = 时间待补。 */
  marks: MonthMarks | null;
  cover?: Media;
}

export interface PlaceStamp {
  place: Place;
  /** visit = 去过；wish = 只有心愿。 */
  kind: 'visit' | 'wish';
  /** 按时间从早到晚，时间待补的在最后。 */
  visits: StampVisit[];
  /** 还没实现的心愿。 */
  wishes: Wish[];
}

/** 某次到访在不在筛选里。 */
export function inFilter(v: Pick<StampVisit, 'marks'>, filter: StampFilter): boolean {
  if (filter.year === 'all') return true;
  if (filter.year === 'unknown') return v.marks === null;
  const year = v.marks?.get(filter.year);
  if (!year) return false;
  if (filter.month === null) return true;
  if (filter.month === 'unknown') return year.unknown;
  return year.months.has(filter.month);
}

function hasPoint(place: Place | undefined): place is Place & { geo: NonNullable<Place['geo']> } {
  return !!place && isValidGeoPoint(place.geo?.point);
}

/** 每个有坐标、去过或想去的地方一枚邮票。顺序：最近去过的在前，只有心愿的在最后。 */
export function placeStamps(index: AtlasIndex): PlaceStamp[] {
  const byPlace = new Map<ID, StampVisit[]>();
  for (const visit of Object.values(index.visits)) {
    if (visit.placeId === undefined || !hasPoint(index.places[visit.placeId])) continue;
    const experience = index.experiences[visit.experienceId];
    if (!experience) continue;
    const time = visitTime(index, visit);
    const entry: StampVisit = { visit, experience, marks: monthMarks(time) };
    if (time) entry.time = time;
    const cover = coverOfVisit(index, visit.id);
    if (cover) entry.cover = cover;
    const list = byPlace.get(visit.placeId);
    if (list) list.push(entry);
    else byPlace.set(visit.placeId, [entry]);
  }
  const wishes = new Map<ID, Wish[]>();
  for (const wish of Object.values(index.wishes)) {
    if (wish.placeId === undefined || wish.fulfilledBy?.length) continue;
    const list = wishes.get(wish.placeId);
    if (list) list.push(wish);
    else wishes.set(wish.placeId, [wish]);
  }
  const stamps: PlaceStamp[] = [];
  for (const place of Object.values(index.places)) {
    if (!hasPoint(place)) continue;
    const visits = byPlace.get(place.id) ?? [];
    const open = (wishes.get(place.id) ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    if (!visits.length && !open.length) continue;
    visits.sort((a, b) => compareFuzzyTime(a.time, b.time) || a.visit.createdAt.localeCompare(b.visit.createdAt));
    stamps.push({ place, kind: visits.length ? 'visit' : 'wish', visits, wishes: open });
  }
  const latest = (s: PlaceStamp) => [...s.visits].reverse().find(v => v.time)?.time;
  return stamps.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'visit' ? -1 : 1;
    return compareFuzzyTime(latest(b), latest(a)) || a.place.name.localeCompare(b.place.name, 'zh-Hans-CN');
  });
}

/** 时间已知的最近一次；都不知道时取最后记下的那次。 */
function latestOf(visits: readonly StampVisit[]): StampVisit | undefined {
  for (let i = visits.length - 1; i >= 0; i--) if (visits[i]!.time) return visits[i];
  return visits.at(-1);
}

function dateOf(time: FuzzyTime | undefined): FuzzyDate | undefined {
  return time?.start ?? time?.end;
}

export interface MarkerOptions {
  filter?: StampFilter;
  /** 这一页讲的地点（useMapFocus 的 highlight）：其余邮票变淡。null = 不聚焦。 */
  highlight?: ReadonlySet<string> | null;
  /** 明信片打开的地方。 */
  selected?: string | null;
}

/** 把邮票换成地图标记：筛选之外的变淡，选中的放大。 */
export function stampMarkers(stamps: readonly PlaceStamp[], { filter = NO_FILTER, highlight = null, selected = null }: MarkerOptions = {}): MapMarker[] {
  const filtering = filter.year !== 'all';
  return stamps.map(({ place, kind, visits }) => {
    const scoped = filtering ? visits.filter(v => inFilter(v, filter)) : visits;
    const shown = scoped.length ? scoped : visits;
    const moment = latestOf(shown.filter(v => v.experience.moment));
    const featured = moment ?? latestOf(shown);
    // 封面：重要时刻那次的照片优先，其次最近一次有照片的到访；后面叠较早几段回忆的封面。
    const newestFirst = [...shown].reverse();
    const front = featured?.cover ? featured : newestFirst.find(v => v.cover);
    const behind: Media[] = [];
    const seen = new Set<ID>(front ? [front.experience.id] : []);
    for (const v of newestFirst) {
      if (behind.length >= 2) break;
      if (seen.has(v.experience.id)) continue;
      seen.add(v.experience.id);
      if (v.cover) behind.push(v.cover);
    }
    const marker: MapMarker = {
      id: place.id,
      point: place.geo!.point,
      precision: place.geo!.precision,
      kind: kind === 'wish' ? 'wish' : 'place',
      label: place.name,
      count: new Set(shown.map(v => v.experience.id)).size,
      dimmed: (filtering && (kind === 'wish' || !scoped.length)) || (!!highlight && !highlight.has(place.id)),
      selected: place.id === selected,
    };
    const date = dateOf(featured?.time);
    if (date) marker.date = date;
    if (front?.cover) marker.photo = front.cover.variants.thumb;
    if (behind.length) marker.behind = behind.map(m => m.variants.thumb);
    if (moment) marker.moment = moment.experience.moment?.label ? { label: moment.experience.moment.label } : {};
    return marker;
  });
}

/**
 * 不是邮票、但这一页正讲到它（或明信片正开着）的地方：画成铅笔草稿戳，只标出位置，
 * 不会被看成「去过」。
 */
export function draftMarkers(index: AtlasIndex, ids: Iterable<string>, stamped: ReadonlySet<string>, selected: string | null): MapMarker[] {
  const out: MapMarker[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id) || stamped.has(id)) continue;
    seen.add(id);
    const place = index.places[id];
    if (!hasPoint(place)) continue;
    out.push({
      id, kind: 'mentioned', label: place.name, point: place.geo.point, precision: place.geo.precision, selected: id === selected,
    });
  }
  return out;
}

/** 日期轮选中的这一年（月）里有回忆的地点，用来框选。 */
export function filterTargets(stamps: readonly PlaceStamp[], filter: StampFilter): FrameTarget[] {
  return stamps
    .filter(s => s.kind === 'visit' && (filter.year === 'all' || s.visits.some(v => inFilter(v, filter))))
    .map(s => ({ point: s.place.geo!.point, precision: s.place.geo!.precision }));
}

/** 一组地点里有坐标的，用来框选。 */
export function placeTargets(index: AtlasIndex, ids: Iterable<string>): FrameTarget[] {
  const out: FrameTarget[] = [];
  for (const id of new Set(ids)) {
    const place = index.places[id];
    if (hasPoint(place)) out.push({ point: place.geo.point, precision: place.geo.precision });
  }
  return out;
}

/** URL 里的 ?year=&month= 读成日期轮的值；读不懂的当作没选。 */
export function readFilter(params: URLSearchParams): StampFilter {
  const y = params.get('year');
  const year: DialYear = y === 'unknown' ? 'unknown' : y && /^\d{1,4}$/.test(y) ? Number(y) : 'all';
  if (typeof year !== 'number') return { year, month: null };
  const m = params.get('month');
  const month: DialMonth = m === 'unknown' ? 'unknown' : m && /^\d{1,2}$/.test(m) && +m >= 1 && +m <= 12 ? Number(m) : null;
  return { year, month };
}

export function filterKey(filter: StampFilter): string {
  return `${filter.year}/${filter.month ?? ''}`;
}

/**
 * 日期轮下面「翻开…」那一行链到时间线的哪一页：某一年（某个月、或这一年里没记月份的）、或时间待补的那一册。
 * 选的是「全部」时没有这一行。
 */
export function timelineLinkOf(filter: StampFilter): { to: string; label: string } | null {
  const { year, month } = filter;
  if (year === 'unknown') return { to: '/time/unknown', label: '翻开时间待补的回忆' };
  if (typeof year !== 'number') return null;
  if (month === 'unknown') return { to: `/time/${year}?month=unknown`, label: `翻开 ${year} 年没记月份的回忆` };
  if (typeof month === 'number') return { to: `/time/${year}?month=${month}`, label: `翻开 ${year} 年 ${month} 月` };
  return { to: `/time/${year}`, label: `翻开 ${year} 年` };
}
