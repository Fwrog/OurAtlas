/**
 * 查询。全部是纯函数：输入不可变的索引，不修改它。
 *
 * 凡是按时间排序的结果，都用 compareFuzzyTime（区间起点在前者优先，未知时间排最后），
 * 时间相同时按写下的先后，保证顺序稳定。
 * 这里假定索引已经过 repairIndex（顺序数组与父指针一致）。
 */
import { compareIso } from './clock';
import {
  compareFuzzyTime,
  daysInMonth,
  fuzzyDateParts,
  hasKnownTime,
  intervalOf,
  timeFromMedia,
  yearsSpanned,
} from './fuzzyDate';
import { distanceM } from './geo';
import type {
  AtlasIndex,
  BlobRef,
  Experience,
  FuzzyDate,
  FuzzyTime,
  GeoPoint,
  ID,
  Media,
  Place,
  Visit,
  Voice,
} from './types';

const byName = (a: Place, b: Place): number => a.name.localeCompare(b.name, 'zh-Hans-CN') || (a.id < b.id ? -1 : 1);

function byCreated(a: { createdAt: string; id: ID }, b: { createdAt: string; id: ID }): number {
  return compareIso(a.createdAt, b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/* ───────────────────────────── 基本关系 ───────────────────────────── */

/** 一次到访的照片与视频，按展示顺序。 */
export function mediaOfVisit(index: AtlasIndex, visitId: ID): Media[] {
  const visit = index.visits[visitId];
  if (!visit) return [];
  const out: Media[] = [];
  for (const id of visit.mediaIds) {
    const m = index.media[id];
    if (m) out.push(m);
  }
  return out;
}

/** 一段经历的到访，按记录顺序（不等于真实路线）。 */
export function visitsOfExperience(index: AtlasIndex, experienceId: ID): Visit[] {
  const exp = index.experiences[experienceId];
  if (!exp) return [];
  const out: Visit[] = [];
  for (const id of exp.visitIds) {
    const v = index.visits[id];
    if (v) out.push(v);
  }
  return out;
}

/** 一段经历的全部照片与视频：先按到访的记录顺序，再按各自的展示顺序。 */
export function mediaOfExperience(index: AtlasIndex, experienceId: ID): Media[] {
  return visitsOfExperience(index, experienceId).flatMap((v) => mediaOfVisit(index, v.id));
}

/** 写在某个目标上的文字，先写的在前。 */
export function voicesOf(index: AtlasIndex, target: Voice['target']): Voice[] {
  return Object.values(index.voices)
    .filter((v) => v.target.kind === target.kind && v.target.id === target.id)
    .sort(byCreated);
}

/* ───────────────────────────── 时间 ───────────────────────────── */

/** 到访自己记下的时间；没有就由它的照片推出；都没有则 undefined（不回退到经历）。 */
function ownVisitTime(index: AtlasIndex, visit: Visit): FuzzyTime | undefined {
  if (hasKnownTime(visit.time)) return visit.time;
  const dates: FuzzyDate[] = [];
  for (const id of visit.mediaIds) {
    const taken = index.media[id]?.takenAt;
    if (taken) dates.push(taken);
  }
  return timeFromMedia(dates);
}

/**
 * 一次到访发生在什么时候：到访自己的时间 → 由它的照片的拍摄时间推出 → 所属经历的时间。
 * 都不知道时返回 undefined。
 */
export function visitTime(index: AtlasIndex, visit: Visit): FuzzyTime | undefined {
  const own = ownVisitTime(index, visit);
  if (own) return own;
  const exp = index.experiences[visit.experienceId];
  return exp && hasKnownTime(exp.time) ? exp.time : undefined;
}

/**
 * 一段经历发生在什么时候：经历自己的时间；没有就由各次到访（及其照片）的时间合起来推出。
 * 都不知道时返回 undefined。
 */
export function experienceTime(index: AtlasIndex, experience: Experience): FuzzyTime | undefined {
  if (hasKnownTime(experience.time)) return experience.time;
  const dates: FuzzyDate[] = [];
  for (const visit of visitsOfExperience(index, experience.id)) {
    const t = ownVisitTime(index, visit);
    if (t?.start) dates.push(t.start);
    if (t?.end) dates.push(t.end);
  }
  return timeFromMedia(dates);
}

/** 一段经历涉及的年份：经历自己的时间跨到的年份，加上各次到访所在的年份。 */
function yearsOfExperience(index: AtlasIndex, experience: Experience): Set<number> {
  const years = new Set<number>(yearsSpanned(experience.time));
  for (const visit of visitsOfExperience(index, experience.id)) {
    for (const y of yearsSpanned(visitTime(index, visit))) years.add(y);
  }
  return years;
}

function sortExperiences(index: AtlasIndex, list: Experience[]): Experience[] {
  return list
    .map((e) => ({ e, t: experienceTime(index, e) }))
    .sort((a, b) => compareFuzzyTime(a.t, b.t) || byCreated(a.e, b.e))
    .map((x) => x.e);
}

function sortVisits(index: AtlasIndex, list: Visit[]): Visit[] {
  return list
    .map((v) => ({ v, t: visitTime(index, v) }))
    .sort((a, b) => compareFuzzyTime(a.t, b.t) || byCreated(a.v, b.v))
    .map((x) => x.v);
}

/* ───────────────────────────── 从照片出发 ───────────────────────────── */

/** 从一张照片找到它的到访、经历和地方。照片不存在时返回 undefined。 */
export function experienceOfMedia(
  index: AtlasIndex,
  mediaId: ID,
): { media: Media; visit: Visit; experience: Experience; place?: Place } | undefined {
  const media = index.media[mediaId];
  if (!media) return undefined;
  const visit = index.visits[media.visitId];
  if (!visit) return undefined;
  const experience = index.experiences[visit.experienceId];
  if (!experience) return undefined;
  const place = visit.placeId !== undefined ? index.places[visit.placeId] : undefined;
  return place ? { media, visit, experience, place } : { media, visit, experience };
}

/**
 * 从一张照片找到相关的其他记录。三组互不重叠：
 *  - sameVisit：同一次到访的其他照片（不含它自己）；
 *  - sameExperience：同一段经历里其他到访的照片；
 *  - samePlaceOtherVisits：同一个地方的其他到访（按时间排序，没有照片的到访也算），不含它自己那次。
 * 到访没有地点时，samePlaceOtherVisits 为空。
 */
export function siblingsOfMedia(
  index: AtlasIndex,
  mediaId: ID,
): {
  sameVisit: Media[];
  sameExperience: Media[];
  samePlaceOtherVisits: { visit: Visit; experience: Experience; media: Media[] }[];
} {
  const found = experienceOfMedia(index, mediaId);
  if (!found) return { sameVisit: [], sameExperience: [], samePlaceOtherVisits: [] };
  const { visit, experience } = found;
  const sameVisit = mediaOfVisit(index, visit.id).filter((m) => m.id !== mediaId);
  const sameExperience = visitsOfExperience(index, experience.id)
    .filter((v) => v.id !== visit.id)
    .flatMap((v) => mediaOfVisit(index, v.id));
  const samePlaceOtherVisits =
    visit.placeId === undefined
      ? []
      : visitsAtPlace(index, visit.placeId)
          .filter((x) => x.visit.id !== visit.id)
          .map((x) => ({ visit: x.visit, experience: x.experience, media: mediaOfVisit(index, x.visit.id) }));
  return { sameVisit, sameExperience, samePlaceOtherVisits };
}

/* ───────────────────────────── 从地方出发 ───────────────────────────── */

/** 一个地方的上级，由近到远（上级、上级的上级……）。 */
export function placeAncestors(index: AtlasIndex, placeId: ID): Place[] {
  const out: Place[] = [];
  const seen = new Set<ID>([placeId]);
  let cur = index.places[placeId]?.parentId;
  while (cur !== undefined && !seen.has(cur)) {
    const place = index.places[cur];
    if (!place) break;
    out.push(place);
    seen.add(cur);
    cur = place.parentId;
  }
  return out;
}

/** 一个地方下面的所有地方（各级都算），由近到远、同级按称呼排序。 */
export function placeDescendants(index: AtlasIndex, placeId: ID): Place[] {
  const children = new Map<ID, Place[]>();
  for (const place of Object.values(index.places)) {
    if (place.parentId === undefined) continue;
    const list = children.get(place.parentId);
    if (list) list.push(place);
    else children.set(place.parentId, [place]);
  }
  const out: Place[] = [];
  const seen = new Set<ID>([placeId]);
  let level = [placeId];
  while (level.length) {
    const next: ID[] = [];
    for (const id of level) {
      for (const child of (children.get(id) ?? []).slice().sort(byName)) {
        if (seen.has(child.id)) continue;
        seen.add(child.id);
        out.push(child);
        next.push(child.id);
      }
    }
    level = next;
  }
  return out;
}

/**
 * 在一个地方发生过的所有到访，按时间排序（未知时间在最后）。
 * includeDescendants = 把它下面的地方（长椅之于公园）也算进来。
 */
export function visitsAtPlace(
  index: AtlasIndex,
  placeId: ID,
  opts?: { includeDescendants?: boolean },
): { visit: Visit; experience: Experience }[] {
  const ids = new Set<ID>([placeId]);
  if (opts?.includeDescendants) {
    for (const p of placeDescendants(index, placeId)) ids.add(p.id);
  }
  const visits = Object.values(index.visits).filter(
    (v) => v.placeId !== undefined && ids.has(v.placeId) && !!index.experiences[v.experienceId],
  );
  return sortVisits(index, visits).map((visit) => ({ visit, experience: index.experiences[visit.experienceId]! }));
}

/** 一段经历到过的地方，按到访的记录顺序，不重复。 */
export function placesOfExperience(index: AtlasIndex, experienceId: ID): Place[] {
  const out: Place[] = [];
  const seen = new Set<ID>();
  for (const visit of visitsOfExperience(index, experienceId)) {
    if (visit.placeId === undefined || seen.has(visit.placeId)) continue;
    const place = index.places[visit.placeId];
    if (!place) continue;
    seen.add(place.id);
    out.push(place);
  }
  return out;
}

/** 还没放上地图的地方（没有坐标），按称呼排序。 */
export function unplacedPlaces(index: AtlasIndex): Place[] {
  return Object.values(index.places)
    .filter((p) => !p.geo)
    .sort(byName);
}

/** 离某个点不超过 radiusM 米的地方（只看有坐标的），由近到远。 */
export function nearbyPlaces(index: AtlasIndex, point: GeoPoint, radiusM: number): Place[] {
  const hits: { place: Place; dist: number }[] = [];
  for (const place of Object.values(index.places)) {
    if (!place.geo) continue;
    const dist = distanceM(point, place.geo.point);
    if (dist <= radiusM) hits.push({ place, dist });
  }
  return hits.sort((a, b) => a.dist - b.dist || byName(a.place, b.place)).map((h) => h.place);
}

/* ───────────────────────────── 从时间出发 ───────────────────────────── */

/** 某一年的经历，按时间排序。经历或它的任何一次到访落在这一年都算。 */
export function experiencesInYear(index: AtlasIndex, year: number): Experience[] {
  const list = Object.values(index.experiences).filter((e) => yearsOfExperience(index, e).has(year));
  return sortExperiences(index, list);
}

/** 某一年在哪些地方留下过回忆：每个地方连同它在这一年的到访（按时间排序）。地点待补的到访不在其中。 */
export function placesInYear(index: AtlasIndex, year: number): { place: Place; visits: Visit[] }[] {
  const groups = new Map<ID, Visit[]>();
  for (const visit of Object.values(index.visits)) {
    if (visit.placeId === undefined || !index.places[visit.placeId]) continue;
    if (!yearsSpanned(visitTime(index, visit)).includes(year)) continue;
    const list = groups.get(visit.placeId);
    if (list) list.push(visit);
    else groups.set(visit.placeId, [visit]);
  }
  const rows = [...groups.entries()].map(([placeId, visits]) => {
    const sorted = sortVisits(index, visits);
    return { place: index.places[placeId]!, visits: sorted, first: visitTime(index, sorted[0]!) };
  });
  rows.sort((a, b) => compareFuzzyTime(a.first, b.first) || byName(a.place, b.place));
  return rows.map(({ place, visits }) => ({ place, visits }));
}

/** 留下过回忆的年份，升序。与 experiencesInYear 一致：列出的每一年都至少有一段经历。 */
export function yearsWithMemories(index: AtlasIndex): number[] {
  const years = new Set<number>();
  for (const exp of Object.values(index.experiences)) {
    for (const y of yearsOfExperience(index, exp)) years.add(y);
  }
  return [...years].sort((a, b) => a - b);
}

/** 时间待补的经历（经历、到访、照片都没有时间），最近写下的在前。 */
export function undatedExperiences(index: AtlasIndex): Experience[] {
  return Object.values(index.experiences)
    .filter((e) => !experienceTime(index, e))
    .sort((a, b) => byCreated(b, a));
}

/** 地点待补的到访，按时间排序。 */
export function visitsWithoutPlace(index: AtlasIndex): Visit[] {
  const list = Object.values(index.visits).filter(
    (v) => (v.placeId === undefined || !index.places[v.placeId]) && !!index.experiences[v.experienceId],
  );
  return sortVisits(index, list);
}

/** 某一天（精确到日）的 UTC 毫秒；日期不存在时为 NaN。 */
function dayMs(year: number, month: number, day: number): number {
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return NaN;
  const pad = (n: number, w = 2): string => String(n).padStart(w, '0');
  return intervalOf({ value: `${pad(year, 4)}-${pad(month)}-${pad(day)}` })[0];
}

/** 这段时间是否包含某月某日。只认精度到日及以上的时间，不拿「只到月」去猜。 */
function coversMonthDay(t: FuzzyTime | undefined, month: number, day: number): boolean {
  const s = fuzzyDateParts(t?.start);
  const e = fuzzyDateParts(t?.end);
  const sOk = !!s && s.month !== undefined && s.day !== undefined;
  const eOk = !!e && e.month !== undefined && e.day !== undefined;
  if (s && e && sOk && eOk) {
    const lo = dayMs(s.year, s.month!, s.day!);
    const hi = dayMs(e.year, e.month!, e.day!);
    const from = Math.min(s.year, e.year);
    const to = Math.min(Math.max(s.year, e.year), from + 150);
    for (let y = from; y <= to; y++) {
      const ms = dayMs(y, month, day);
      if (!Number.isNaN(ms) && ms >= Math.min(lo, hi) && ms <= Math.max(lo, hi)) return true;
    }
    return false;
  }
  if (s && sOk) return s.month === month && s.day === day;
  if (e && eOk) return e.month === month && e.day === day;
  return false;
}

/**
 * 「那年今日」：发生在某月某日的回忆，早的在前（各个年份都算，要排除今年由调用方决定）。
 * 能落到具体到访时带上 visit；只有经历的时间对得上时只有 experience。
 * 只匹配精度到日及以上的时间。
 */
export function onThisDay(index: AtlasIndex, month: number, day: number): { experience: Experience; visit?: Visit }[] {
  const rows: { experience: Experience; visit?: Visit; time: FuzzyTime | undefined }[] = [];
  for (const experience of Object.values(index.experiences)) {
    const hits = visitsOfExperience(index, experience.id)
      .map((visit) => ({ visit, time: ownVisitTime(index, visit) }))
      .filter((x) => coversMonthDay(x.time, month, day));
    if (hits.length) {
      for (const { visit, time } of hits) rows.push({ experience, visit, time });
    } else if (coversMonthDay(experience.time, month, day)) {
      rows.push({ experience, time: experience.time });
    }
  }
  rows.sort(
    (a, b) => compareFuzzyTime(a.time, b.time) || byCreated(a.visit ?? a.experience, b.visit ?? b.experience),
  );
  return rows.map(({ experience, visit }) => (visit ? { experience, visit } : { experience }));
}

/* ───────────────────────────── 其他 ───────────────────────────── */

/** 一段经历的封面：指定的封面；否则第一张图片；没有图片再取第一段视频。 */
export function coverOf(index: AtlasIndex, experienceId: ID): Media | undefined {
  const exp = index.experiences[experienceId];
  if (!exp) return undefined;
  if (exp.coverMediaId !== undefined) {
    const chosen = index.media[exp.coverMediaId];
    if (chosen) return chosen;
  }
  const all = mediaOfExperience(index, experienceId);
  return all.find((m) => m.kind === 'image') ?? all[0];
}

/** 库里引用的全部密文文件：所有照片/视频的各个版本，加上两个人的头像。按 id 去重。 */
export function blobRefsOf(index: AtlasIndex): BlobRef[] {
  const seen = new Map<string, BlobRef>();
  const add = (ref: BlobRef | undefined): void => {
    if (ref && ref.id && !seen.has(ref.id)) seen.set(ref.id, ref);
  };
  for (const media of Object.values(index.media)) {
    add(media.variants?.thumb);
    add(media.variants?.view);
    add(media.variants?.orig);
    add(media.variants?.poster);
  }
  add(index.couple?.people?.a?.avatar);
  add(index.couple?.people?.b?.avatar);
  return [...seen.values()];
}
