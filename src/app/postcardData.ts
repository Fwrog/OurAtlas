/**
 * 地图上点开一枚邮票时，明信片浮层要的数据：封面（多次到访可以左右翻）、地名、各次到访、还没实现的心愿。
 */
import { visitsAtPlace, visitTime } from '@/model/queries';
import { coverOfVisit, wishesAtPlace } from '@/model/stories';
import type { AreaLabel, AtlasIndex, Experience, FuzzyTime, ID, Media, Place, Wish } from '@/model/types';

/** 明信片上最多翻几张封面。 */
const MAX_COVERS = 12;

export interface PostcardEntry {
  experience: Experience;
  time?: FuzzyTime;
  /** 经历的标题，没有就用这次到访的标题；都没有时为空串，界面写「没有名字的回忆」。 */
  title: string;
  moment?: { label?: string };
}

export interface PostcardData {
  place: Place;
  /** 「上海市 静安区」这样的一行，没有时缺省。 */
  area?: string;
  /** 每段回忆一张封面，最近的在前。 */
  covers: Media[];
  /** 这里的每段回忆，按时间从早到晚，时间待补的在最后；同一段经历里来两次只算一段。 */
  entries: PostcardEntry[];
  /** 还没实现的心愿。 */
  wishes: Wish[];
}

/** 行政区标签连成一行：城市加区县；没有就写省或国家。相邻重复的（直辖市）只写一次。 */
export function areaLine(area: AreaLabel | undefined): string | undefined {
  if (!area) return undefined;
  const parts = area.city || area.district ? [area.city, area.district] : [area.region ?? area.country];
  const out: string[] = [];
  for (const part of parts) {
    const text = part?.trim();
    if (text && out.at(-1) !== text) out.push(text);
  }
  return out.length ? out.join(' ') : undefined;
}

export function postcardOf(index: AtlasIndex, placeId: ID): PostcardData | undefined {
  const place = index.places[placeId];
  if (!place) return undefined;
  const entries: PostcardEntry[] = [];
  const coverOf = new Map<ID, Media>();
  const seen = new Set<ID>();
  for (const { visit, experience } of visitsAtPlace(index, placeId)) {
    const cover = coverOf.get(experience.id) ?? coverOfVisit(index, visit.id);
    if (cover) coverOf.set(experience.id, cover);
    if (seen.has(experience.id)) continue;
    seen.add(experience.id);
    const entry: PostcardEntry = { experience, title: experience.title.trim() || visit.title?.trim() || '' };
    const time = visitTime(index, visit);
    if (time) entry.time = time;
    if (experience.moment) entry.moment = experience.moment;
    entries.push(entry);
  }
  const covers: Media[] = [];
  for (let i = entries.length - 1; i >= 0 && covers.length < MAX_COVERS; i--) {
    const cover = coverOf.get(entries[i]!.experience.id);
    if (cover) covers.push(cover);
  }
  const data: PostcardData = {
    place,
    covers,
    entries,
    wishes: wishesAtPlace(index, placeId).filter((w) => !w.fulfilledBy?.length),
  };
  const area = areaLine(place.area);
  if (area) data.area = area;
  return data;
}
