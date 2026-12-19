/**
 * 随手记的草稿：只放文字、两个人点过的选择，和照片的 BlobRef（prepareMedia 的结果），不放文件本身。
 *
 * 照片里「识别」出的东西（拍摄时间、附近的地方、分组）不进草稿，每次由照片现算；
 * 草稿只记人点过的选择，所以没点过的建议永远不会被写进记录。
 * 选择按照片记：一组照片的选择写在这组每一张照片的 key 上，后来的照片并进这一组时自然沿用；
 * 没有照片时写在 NO_PHOTO_KEY 上，它也是每一组的后备（例如 ?place= 预先选好的地方）。
 */
import { timeFromMedia } from '@/model/fuzzyDate';
import { medianPoint } from '@/model/geo';
import type { MediaInput } from '@/model/ops';
import { groupIngested } from '@/model/suggest';
import type { AtlasIndex, FuzzyDate, FuzzyTime, GeoPoint, ID, PlaceGeo } from '@/model/types';

export type DraftMedia = Omit<MediaInput, 'visitId'>;

/** 草稿里的一张照片或一段视频。 */
export interface DraftPhoto {
  key: string;
  media: DraftMedia;
  /** 文件名里读到的保存日期（微信图片_…）：只作弱建议，要人点了才用。不进库。 */
  hint?: FuzzyDate;
  /** 导入时给人看的提示（完整的句子）。不进库。 */
  warnings?: string[];
}

/** 地点：none = 人撤销过（不再沿用后备的选择）；place = 已有的地方；new = 新地方（geo 只在「就在这里」时有）。 */
export type PlaceChoice =
  | { kind: 'none' }
  | { kind: 'place'; placeId: ID }
  | { kind: 'new'; name: string; geo?: PlaceGeo };

/** 时间：none = 没选（有照片时间就用照片的）；set = 人选的；unknown = 「想不起来了」。 */
export type TimeChoice =
  | { kind: 'none' }
  | { kind: 'set'; time: FuzzyTime; from: 'manual' | 'today' | 'yesterday' | 'hint' | 'preset' }
  | { kind: 'unknown' };

export const NO_PHOTO_KEY = '_';

export interface NewDraft {
  v: 1;
  photos: DraftPhoto[];
  text: string;
  title: string;
  /** 存在 = 盖了纪念戳。 */
  moment?: { label: string };
  /** 「都算一次」：所有照片算作一次到访。 */
  merged?: boolean;
  times: Record<string, TimeChoice>;
  places: Record<string, PlaceChoice>;
}

/** 从 /new 的查询参数来的预设。 */
export interface Presets {
  placeId?: ID;
  year?: number;
  wishId?: ID;
}

/** 草稿的 key 以明文存储：只用 id 和年份，不放标题、地名。 */
const SAFE_ID = /^[A-Za-z0-9_.-]{1,64}$/;

/** 读 ?place= ?year= ?wish=：只认库里真有的地方、心愿和像样的年份，其余当作没给。 */
export function readPresets(index: AtlasIndex, query: URLSearchParams): Presets {
  const out: Presets = {};
  const place = query.get('place') ?? '';
  if (SAFE_ID.test(place) && index.places[place]) out.placeId = place;
  const wish = query.get('wish') ?? '';
  if (SAFE_ID.test(wish) && index.wishes[wish]) out.wishId = wish;
  const year = query.get('year') ?? '';
  if (/^\d{4}$/.test(year) && Number(year) >= 1) out.year = Number(year);
  return out;
}

/** 每种预设各用一份草稿，换了地方或年份不会互相覆盖。 */
export function draftKeyOf(p: Presets): string {
  const parts: string[] = [];
  if (p.wishId) parts.push('wish', p.wishId);
  if (p.placeId) parts.push('place', p.placeId);
  if (p.year) parts.push('year', String(p.year));
  return parts.length ? parts.join(':') : 'new:home';
}

export function emptyDraft(index: AtlasIndex, p: Presets): NewDraft {
  const draft: NewDraft = { v: 1, photos: [], text: '', title: '', times: {}, places: {} };
  const wish = p.wishId ? index.wishes[p.wishId] : undefined;
  // 没给地方时带上心愿的地方；照样只是「已采纳」，人可以撤销。
  const placeId = p.placeId ?? wish?.placeId;
  if (placeId && index.places[placeId]) draft.places[NO_PHOTO_KEY] = { kind: 'place', placeId };
  if (p.year) draft.times[NO_PHOTO_KEY] = { kind: 'set', time: { start: { value: String(p.year).padStart(4, '0') } }, from: 'preset' };
  if (wish) draft.title = wish.title;
  return draft;
}

/**
 * 写了字、起了名或放了照片，才算有内容（才值得存草稿、才能收好）。
 * start 是打开时的样子：从心愿进来时标题预先填了心愿的名字，没改过就不算人写的。
 */
export function hasContent(d: NewDraft, start?: Pick<NewDraft, 'title'>): boolean {
  const title = d.title.trim();
  return d.photos.length > 0 || !!d.text.trim() || (!!title && title !== start?.title.trim());
}

/** 读出来的草稿可能来自旧版本或被截断：形状不对就当没有。 */
export function sanitizeDraft(raw: unknown): NewDraft | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const d = raw as Partial<NewDraft>;
  if (d.v !== 1 || !Array.isArray(d.photos) || typeof d.text !== 'string' || typeof d.title !== 'string') return undefined;
  const photos = d.photos.filter(
    (p): p is DraftPhoto => !!p && typeof p.key === 'string' && !!p.media?.variants?.thumb?.id && !!p.media.variants.view?.id,
  );
  const out: NewDraft = {
    v: 1,
    photos,
    text: d.text,
    title: d.title,
    times: d.times && typeof d.times === 'object' ? d.times : {},
    places: d.places && typeof d.places === 'object' ? d.places : {},
  };
  if (d.moment && typeof d.moment.label === 'string') out.moment = { label: d.moment.label };
  if (d.merged) out.merged = true;
  return out;
}

/* ───────────────────────────── 分组 ───────────────────────────── */

export interface DraftGroup {
  /** 组内照片的 key，按拍摄时间先后。 */
  keys: string[];
  photos: DraftPhoto[];
  /** 由照片的拍摄时间推出（保留原精度）；都没有时间时缺省。 */
  time?: FuzzyTime;
  /** 组内定位的中位点。 */
  center?: GeoPoint;
}

/** 按时间、地点分组；merged 时合成一组。natural 是不合并时会分成几组。 */
export function draftGroups(d: Pick<NewDraft, 'photos' | 'merged'>): { groups: DraftGroup[]; natural: number } {
  if (!d.photos.length) return { groups: [], natural: 0 };
  const split = groupIngested(d.photos.map((p) => ({ takenAt: p.media.takenAt, geo: p.media.originalGeo })));
  const build = (indices: number[], time?: FuzzyTime, center?: GeoPoint): DraftGroup => {
    const photos = indices.map((i) => d.photos[i]!);
    const g: DraftGroup = { keys: photos.map((p) => p.key), photos };
    if (time) g.time = time;
    if (center) g.center = center;
    return g;
  };
  if (!d.merged || split.length < 2) {
    return { groups: split.map((g) => build(g.indices, g.time, g.center)), natural: split.length };
  }
  const indices = split.flatMap((g) => g.indices);
  const dates = indices.map((i) => d.photos[i]!.media.takenAt).filter((x): x is FuzzyDate => !!x);
  const all = build(indices, timeFromMedia(dates), medianPoint(indices.map((i) => d.photos[i]!.media.originalGeo)));
  return { groups: [all], natural: split.length };
}

/* ───────────────────────────── 选择 ───────────────────────────── */

function keysOrBase(keys: readonly string[]): readonly string[] {
  return keys.length ? keys : [NO_PHOTO_KEY];
}

/** 一组照片的地点选择：组内任一张照片上记的，否则沿用没有照片时的选择。 */
export function placeChoiceOf(d: Pick<NewDraft, 'places'>, keys: readonly string[]): PlaceChoice | undefined {
  for (const k of keys) {
    const c = d.places[k];
    if (c) return c;
  }
  return d.places[NO_PHOTO_KEY];
}

/** 真正要用的地点（撤销过的算没有）。 */
export function chosenPlace(d: Pick<NewDraft, 'places'>, keys: readonly string[]): Exclude<PlaceChoice, { kind: 'none' }> | undefined {
  const c = placeChoiceOf(d, keys);
  return c && c.kind !== 'none' ? c : undefined;
}

/**
 * 一组照片的时间选择。没有照片时的选择（今天、?year=）只在这组照片读不到时间时才沿用：
 * 照片里读到的时间比放照片之前随手点的「今天」更可信。
 */
export function timeChoiceOf(d: Pick<NewDraft, 'times'>, group: Pick<DraftGroup, 'keys' | 'time'> | undefined): TimeChoice | undefined {
  for (const k of group?.keys ?? []) {
    const c = d.times[k];
    if (c) return c;
  }
  return group?.time ? undefined : d.times[NO_PHOTO_KEY];
}

/** 人选定的时间（不含照片推出的）。 */
export function chosenTime(choice: TimeChoice | undefined): FuzzyTime | undefined {
  return choice?.kind === 'set' ? choice.time : undefined;
}

/** 把一个选择记到这组照片上；没有照片时记到 NO_PHOTO_KEY。 */
export function withChoice<T>(map: Record<string, T>, keys: readonly string[], value: T): Record<string, T> {
  const next = { ...map };
  for (const k of keysOrBase(keys)) next[k] = value;
  return next;
}

/** 移除照片时顺手清掉记在它上面的选择。 */
export function withoutPhoto(d: NewDraft, key: string): NewDraft {
  const times = { ...d.times };
  const places = { ...d.places };
  delete times[key];
  delete places[key];
  return { ...d, photos: d.photos.filter((p) => p.key !== key), times, places };
}
