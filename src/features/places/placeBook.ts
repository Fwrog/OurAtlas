/**
 * 地方簿（集邮册）要的数据：每个地方一枚邮票——最近一次的封面、叠在后面的较早封面、
 * 最近一次的时间、写过几段回忆、属于哪座城市。纯函数，输入不可变的索引。
 */
import { compareIso } from '@/model/clock';
import { compareFuzzyTime } from '@/model/fuzzyDate';
import { placeAncestors, visitTime } from '@/model/queries';
import { coverOfVisit, recentPlaces } from '@/model/stories';
import type { AtlasIndex, FuzzyTime, ID, Media, Place, Visit } from '@/model/types';
import { matchesQuery, placeSearchFields } from './placeText';

export interface PlaceBookEntry {
  place: Place;
  /** 在这里写过几段回忆（不同的经历；同一段经历来两次算一次）。 */
  stories: number;
  /** 最近一次到访的时间；到访都没有时间时缺省。 */
  lastTime?: FuzzyTime;
  /** 最近一次有照片的到访的封面。 */
  cover?: Media;
  /** 较早几段回忆的封面，叠在邮票后面（最多两张）。 */
  behind: Media[];
  /** 归在哪座城市下（自己或上级的行政区；自己就是一座城市时用它的称呼）。 */
  city?: string;
}

/** 一个地方算在哪座城市：自己的行政区 → 上级的行政区 → 自己或上级本身就是一座城市。 */
export function cityOf(index: AtlasIndex, place: Place): string | undefined {
  for (const p of [place, ...placeAncestors(index, place.id)]) {
    const city = p.area?.city?.trim();
    if (city) return city;
    if (p.kind === 'city') return p.name;
  }
  return undefined;
}

/**
 * 全部地方，按最近去过排：有到访的在前（最近的在前，与 stories.recentPlaces 一致），
 * 还没写过回忆的在后（最近记下的在前）。
 */
export function placeBook(index: AtlasIndex): PlaceBookEntry[] {
  const byPlace = new Map<ID, { visit: Visit; time?: FuzzyTime }[]>();
  for (const visit of Object.values(index.visits)) {
    if (visit.placeId === undefined || !index.places[visit.placeId] || !index.experiences[visit.experienceId]) continue;
    const row = { visit, time: visitTime(index, visit) };
    const list = byPlace.get(visit.placeId);
    if (list) list.push(row);
    else byPlace.set(visit.placeId, [row]);
  }

  const entry = (place: Place, lastTime?: FuzzyTime): PlaceBookEntry => {
    // 新的在前；时间待补的排在最后，不当作「最近」。
    const rows = (byPlace.get(place.id) ?? [])
      .slice()
      .sort((a, b) =>
        !!a.time !== !!b.time
          ? a.time ? -1 : 1
          : compareFuzzyTime(b.time, a.time) || compareIso(b.visit.createdAt, a.visit.createdAt),
      );
    const stories = new Set(rows.map((r) => r.visit.experienceId));
    const covers: Media[] = [];
    const used = new Set<ID>();
    for (const { visit } of rows) {
      if (covers.length >= 3) break;
      if (used.has(visit.experienceId)) continue;
      const media = coverOfVisit(index, visit.id);
      if (!media) continue;
      used.add(visit.experienceId);
      covers.push(media);
    }
    const out: PlaceBookEntry = { place, stories: stories.size, behind: covers.slice(1) };
    if (lastTime) out.lastTime = lastTime;
    if (covers[0]) out.cover = covers[0];
    const city = cityOf(index, place);
    if (city) out.city = city;
    return out;
  };

  const visited = recentPlaces(index, Number.MAX_SAFE_INTEGER).map((r) => entry(r.place, r.lastTime));
  const seen = new Set(visited.map((e) => e.place.id));
  const rest = Object.values(index.places)
    .filter((p) => !seen.has(p.id))
    .sort((a, b) => compareIso(b.createdAt, a.createdAt) || a.name.localeCompare(b.name, 'zh-Hans-CN'))
    .map((p) => entry(p));
  return [...visited, ...rest];
}

/** 本页的小搜索：称呼、正式名、别名、行政区、备注，任何一项命中都算。 */
export function filterPlaceBook(entries: readonly PlaceBookEntry[], query: string): PlaceBookEntry[] {
  if (!query.trim()) return entries.slice();
  return entries.filter((e) => matchesQuery([...placeSearchFields(e.place), e.city], query));
}

export interface PlaceBookGroup {
  key: string;
  /** 分组的标题。 */
  label: string;
  entries: PlaceBookEntry[];
}

export const NO_CITY_LABEL = '没写城市';

/** 按城市分组：城市按组里最近去过的先后排，「没写城市」放最后。组内保持原来的顺序。 */
export function groupByCity(entries: readonly PlaceBookEntry[]): PlaceBookGroup[] {
  const groups = new Map<string, PlaceBookGroup>();
  const none: PlaceBookEntry[] = [];
  for (const e of entries) {
    if (!e.city) {
      none.push(e);
      continue;
    }
    const key = `city:${e.city}`;
    const group = groups.get(key);
    if (group) group.entries.push(e);
    else groups.set(key, { key, label: e.city, entries: [e] });
  }
  const out = [...groups.values()];
  if (none.length) out.push({ key: 'none', label: NO_CITY_LABEL, entries: none });
  return out;
}

/** 按最近去过：去过的一组，还没写过回忆的一组。 */
export function groupByRecent(entries: readonly PlaceBookEntry[]): PlaceBookGroup[] {
  const visited = entries.filter((e) => e.stories > 0);
  const rest = entries.filter((e) => e.stories === 0);
  const out: PlaceBookGroup[] = [];
  if (visited.length) out.push({ key: 'visited', label: '最近去过的', entries: visited });
  if (rest.length) out.push({ key: 'rest', label: '还没写过回忆的', entries: rest });
  return out;
}
