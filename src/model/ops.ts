/**
 * 增删改。全部是作用在 immer draft（或普通可变对象）上的函数，
 * 负责维护 updatedAt / updatedBy、删除墓碑与顺序数组。
 *
 * 约定：
 *  - 创建类函数返回新建的记录（普通对象，produce 结束后仍可读）。
 *  - 修改类函数的 patch 里，值为 undefined 的可选字段表示「清空这一项」。
 *  - 目标不存在时，修改类函数抛 ModelError，删除类函数什么也不做。
 *  - 「被动清理」（从顺序数组或引用里摘掉已删除的东西）不改动对方的 updatedAt：
 *    这样不会因为顺手清理而盖掉另一个人同时做的修改；合并后由 repairIndex 得到同样的结果。
 *  - 一次删除连带删掉的所有记录共用同一个墓碑时间，合并时靠它认出「这是同一次删除」。
 */
import { current, isDraft, type Draft } from 'immer';
import { compareIso, maxIso, nextStamp, nowIso } from './clock';
import { compareFuzzyTime, hasKnownTime, timeFromMedia } from './fuzzyDate';
import { minDisclosure } from './geo';
import type {
  Album,
  AreaLabel,
  AtlasIndex,
  CollectionName,
  Experience,
  FuzzyDate,
  FuzzyTime,
  ID,
  ISODateTime,
  LocationDisclosure,
  Media,
  Person,
  PersonId,
  Place,
  Share,
  Visit,
  Voice,
  Wish,
  YearReview,
} from './types';

/* ───────────────────────────── 类型 ───────────────────────────── */

/** 每条记录都有的管理字段，由 ops 维护，调用方不用填。 */
export type RecordMetaKey = 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'updatedBy';

/** 是谁在操作。未知时可以传 null / undefined，此时不记录 createdBy / updatedBy。 */
export type By = PersonId | null | undefined;

export type PlaceInput = { name: string } & Partial<Omit<Place, RecordMetaKey | 'name'>>;
export type PlacePatch = Partial<Omit<Place, RecordMetaKey>>;

export type ExperienceInput = Partial<Pick<Experience, 'title' | 'time' | 'orderConfirmed' | 'tags' | 'moment'>>;
export type ExperiencePatch = Partial<Omit<Experience, RecordMetaKey | 'visitIds'>>;

export type VisitInput = Partial<Omit<Visit, RecordMetaKey | 'experienceId' | 'mediaIds'>>;
export type VisitPatch = Partial<Omit<Visit, RecordMetaKey | 'experienceId' | 'mediaIds'>>;

/** addMedia 接受完整的 Media，也接受没有 id / 时间戳的（由这里补上）。 */
export type MediaInput = Omit<Media, RecordMetaKey> & Partial<Pick<Media, RecordMetaKey>>;
/** takenAtFile 是导入时从文件里读到的原值，之后不能改，所以不在 patch 里。 */
export type MediaPatch = Partial<Omit<Media, RecordMetaKey | 'visitId' | 'takenAtFile'>>;

export type WishInput = { title: string } & Partial<Omit<Wish, RecordMetaKey | 'title'>>;
export type WishPatch = Partial<Omit<Wish, RecordMetaKey>>;

export type AlbumInput = { title: string } & Partial<Omit<Album, RecordMetaKey | 'title'>>;
export type AlbumPatch = Partial<Omit<Album, RecordMetaKey>>;

export type ReviewPick = YearReview['picks'][number];
export type VoiceTarget = Voice['target'];

/** upsertShare 接受完整的 Share，也接受没有时间戳的（id 与 key 由分享模块生成）。 */
export type ShareInput = Omit<Share, Exclude<RecordMetaKey, 'id'>> & Partial<Pick<Share, Exclude<RecordMetaKey, 'id'>>>;

export interface CouplePatch {
  /** 只写要改的人和要改的字段；字段值为 undefined 表示清空（name 除外）。 */
  people?: Partial<Record<PersonId, Partial<Omit<Person, 'id'>>>>;
  /** 在一起的日子；显式传 undefined 表示清空。 */
  since?: FuzzyDate | undefined;
}

/** 数据层的操作失败。message 是可以直接给人看的中文。 */
export class ModelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelError';
  }
}

/* ───────────────────────────── 基础工具 ───────────────────────────── */

interface Meta {
  id: ID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  createdBy?: PersonId;
  updatedBy?: PersonId;
}

/** 新记录的 id：16 个随机字节的 base64url，共 22 位。 */
export function newId(): ID {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** 墓碑的键："<collection>:<id>"。 */
export function tombstoneKey(collection: CollectionName, id: ID): string {
  return `${collection}:${id}`;
}

const VOICE_TARGET_COLLECTION: Record<VoiceTarget['kind'], CollectionName> = {
  experience: 'experiences',
  visit: 'visits',
  place: 'places',
  wish: 'wishes',
  review: 'reviews',
};

/** Voice 的目标位于哪个集合。 */
export function voiceTargetCollection(kind: VoiceTarget['kind']): CollectionName {
  return VOICE_TARGET_COLLECTION[kind];
}

function snapshot<T>(value: T): T {
  return isDraft(value) ? current<T>(value as Draft<T>) : value;
}

function meta(by: By, now: ISODateTime): Meta {
  const m: Meta = { id: newId(), createdAt: now, updatedAt: now };
  if (by) {
    m.createdBy = by;
    m.updatedBy = by;
  }
  return m;
}

function bumpIndex(d: AtlasIndex, t: ISODateTime): void {
  if (compareIso(t, d.updatedAt) > 0) d.updatedAt = t;
}

/** 记一次修改：updatedAt 单调前进，并记下是谁改的。 */
function touch(d: AtlasIndex, rec: Meta, by: By, now: ISODateTime): void {
  const t = nextStamp(rec.updatedAt, now);
  rec.updatedAt = t;
  if (by) rec.updatedBy = by;
  bumpIndex(d, t);
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const arrA = Array.isArray(a);
  if (arrA !== Array.isArray(b)) return false;
  if (arrA) {
    const x = a as unknown[];
    const y = b as unknown[];
    return x.length === y.length && x.every((v, i) => deepEqual(v, y[i]));
  }
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const kx = Object.keys(x).filter((k) => x[k] !== undefined);
  const ky = Object.keys(y).filter((k) => y[k] !== undefined);
  return kx.length === ky.length && kx.every((k) => deepEqual(x[k], y[k]));
}

/**
 * 把 patch 写到记录上，返回是否真的有变化。
 * undefined = 清空可选字段；必填字段的 undefined 会被忽略。
 */
function applyPatch<T extends object>(rec: T, patch: Partial<T>, required: readonly (keyof T)[]): boolean {
  let changed = false;
  for (const key of Object.keys(patch) as (keyof T)[]) {
    const next = patch[key];
    if (next === undefined) {
      if (required.includes(key)) continue;
      if (rec[key] !== undefined) {
        delete rec[key];
        changed = true;
      }
      continue;
    }
    if (!deepEqual(rec[key], next)) {
      rec[key] = next as T[keyof T];
      changed = true;
    }
  }
  return changed;
}

function cleanText(text: string | undefined): string | undefined {
  const t = text?.trim();
  return t ? t : undefined;
}

function cleanTime(time: FuzzyTime | undefined): FuzzyTime {
  const out: FuzzyTime = {};
  if (time?.start) out.start = time.start;
  if (time?.end) out.end = time.end;
  return out;
}

/** 去掉空白与重复（不分大小写），保持原有顺序。 */
function uniqueTexts(list: (string | undefined)[], exclude: (string | undefined)[] = []): string[] {
  const seen = new Set(exclude.map((s) => s?.trim().toLowerCase()).filter((s): s is string => !!s));
  const out: string[] = [];
  for (const item of list) {
    const text = item?.trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

function uniqueIds(ids: readonly ID[]): ID[] {
  return [...new Set(ids)];
}

function sameList(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function insertAt(list: readonly ID[], id: ID, index: number | undefined): ID[] {
  const out = list.filter((x) => x !== id);
  const at = index === undefined ? out.length : Math.min(out.length, Math.max(0, Math.trunc(index)));
  out.splice(at, 0, id);
  return out;
}

function needPlace(d: AtlasIndex, id: ID): Place {
  const rec = d.places[id];
  if (!rec) throw new ModelError('找不到这个地方，它可能已经被删除或合并了。刷新后再试一次。');
  return rec;
}

function needExperience(d: AtlasIndex, id: ID): Experience {
  const rec = d.experiences[id];
  if (!rec) throw new ModelError('找不到这段经历，它可能已经被删除了。刷新后再试一次。');
  return rec;
}

function needVisit(d: AtlasIndex, id: ID): Visit {
  const rec = d.visits[id];
  if (!rec) throw new ModelError('找不到这次到访，它可能已经被删除了。刷新后再试一次。');
  return rec;
}

function needMedia(d: AtlasIndex, id: ID): Media {
  const rec = d.media[id];
  if (!rec) throw new ModelError('找不到这张照片或这段视频，它可能已经被删除了。刷新后再试一次。');
  return rec;
}

function needWish(d: AtlasIndex, id: ID): Wish {
  const rec = d.wishes[id];
  if (!rec) throw new ModelError('找不到这个心愿，它可能已经被删除了。刷新后再试一次。');
  return rec;
}

function needAlbum(d: AtlasIndex, id: ID): Album {
  const rec = d.albums[id];
  if (!rec) throw new ModelError('找不到这本相册，它可能已经被删除了。刷新后再试一次。');
  return rec;
}

/* ───────────────────────────── 删除与被动清理 ───────────────────────────── */

type Doomed = [collection: CollectionName, id: ID];

/**
 * 删除一组记录并写墓碑。整组共用一个时间：不早于现在，也晚于其中任何一条记录的 updatedAt，
 * 这样删除一定盖得过被删的那一版，时钟回拨也不例外。
 */
function bury(d: AtlasIndex, doomed: Doomed[], now: ISODateTime): void {
  let t = now;
  const present: Doomed[] = [];
  for (const [collection, id] of doomed) {
    const rec = (d[collection] as Record<ID, Meta>)[id];
    if (!rec) continue;
    present.push([collection, id]);
    t = maxIso(t, nextStamp(rec.updatedAt, now)) as ISODateTime;
  }
  for (const [collection, id] of present) {
    delete (d[collection] as Record<ID, Meta>)[id];
    const key = tombstoneKey(collection, id);
    d.deleted[key] = maxIso(d.deleted[key], t) as ISODateTime;
  }
  if (present.length) bumpIndex(d, t);
}

function voicesOn(d: AtlasIndex, matches: (target: VoiceTarget) => boolean): Doomed[] {
  const out: Doomed[] = [];
  for (const v of Object.values(d.voices)) {
    if (matches(v.target)) out.push(['voices', v.id]);
  }
  return out;
}

/** 照片被删除（或挪走）后，从相册和封面里摘掉。 */
function detachMedia(d: AtlasIndex, gone: ReadonlySet<ID>): void {
  if (!gone.size) return;
  for (const album of Object.values(d.albums)) {
    if (album.mediaIds.some((id) => gone.has(id))) {
      album.mediaIds = album.mediaIds.filter((id) => !gone.has(id));
    }
  }
  for (const exp of Object.values(d.experiences)) {
    if (exp.coverMediaId !== undefined && gone.has(exp.coverMediaId)) delete exp.coverMediaId;
  }
  for (const visit of Object.values(d.visits)) {
    if (visit.mediaIds.some((id) => gone.has(id))) {
      visit.mediaIds = visit.mediaIds.filter((id) => !gone.has(id));
    }
  }
}

/** 经历被删除后，从心愿和年度回顾里摘掉。 */
function detachExperience(d: AtlasIndex, id: ID): void {
  for (const wish of Object.values(d.wishes)) {
    if (wish.fulfilledBy?.includes(id)) {
      const rest = wish.fulfilledBy.filter((x) => x !== id);
      if (rest.length) wish.fulfilledBy = rest;
      else delete wish.fulfilledBy;
    }
  }
  detachPick(d, 'experience', id);
}

function detachPick(d: AtlasIndex, kind: ReviewPick['kind'], id: ID): void {
  for (const review of Object.values(d.reviews)) {
    if (review.picks.some((p) => p.kind === kind && p.id === id)) {
      review.picks = review.picks.filter((p) => !(p.kind === kind && p.id === id));
    }
  }
}

/* ───────────────────────────── 地方 ───────────────────────────── */

/** 从 start 沿上级一路往上，是否会经过 target（start 自己也算）。 */
function reachesPlace(d: AtlasIndex, start: ID | undefined, target: ID): boolean {
  const seen = new Set<ID>();
  let cur = start;
  while (cur !== undefined && !seen.has(cur)) {
    if (cur === target) return true;
    seen.add(cur);
    cur = d.places[cur]?.parentId;
  }
  return false;
}

function cleanAliases(aliases: string[] | undefined, name: string, officialName?: string): string[] | undefined {
  if (!aliases) return undefined;
  const list = uniqueTexts(aliases, [name, officialName]);
  return list.length ? list : undefined;
}

/** 记下一个地方。可以没有坐标；kind 缺省为 'spot'。 */
export function createPlace(d: AtlasIndex, input: PlaceInput, by?: By): Place {
  const now = nowIso();
  const name = input.name?.trim();
  if (!name) throw new ModelError('给这个地方起个称呼再保存，比如「第一次一起躲雨的屋檐」。');
  if (input.parentId !== undefined) needPlace(d, input.parentId);
  const place: Place = { ...meta(by, now), name, kind: input.kind ?? 'spot' };
  const officialName = cleanText(input.officialName);
  if (officialName) place.officialName = officialName;
  const aliases = cleanAliases(input.aliases, name, officialName);
  if (aliases) place.aliases = aliases;
  if (input.parentId !== undefined) place.parentId = input.parentId;
  if (input.geo) place.geo = input.geo;
  if (input.area) place.area = input.area;
  const note = cleanText(input.note);
  if (note) place.note = note;
  if (input.shareCap) place.shareCap = input.shareCap;
  d.places[place.id] = place;
  bumpIndex(d, now);
  return place;
}

/** 修改一个地方。patch 里值为 undefined 的可选字段会被清空（例如 { geo: undefined } 去掉坐标）。 */
export function updatePlace(d: AtlasIndex, id: ID, patch: PlacePatch, by?: By): void {
  const place = needPlace(d, id);
  const next: PlacePatch = { ...patch };
  if (typeof next.name === 'string') {
    next.name = next.name.trim();
    if (!next.name) throw new ModelError('地方的称呼不能是空的。');
  }
  if ('officialName' in next) next.officialName = cleanText(next.officialName);
  if ('note' in next) next.note = cleanText(next.note);
  if (next.parentId !== undefined) {
    needPlace(d, next.parentId);
    if (reachesPlace(d, next.parentId, id)) {
      throw new ModelError('一个地方不能放在它自己或它下面的地方里。');
    }
  }
  if ('aliases' in next || 'name' in next || 'officialName' in next) {
    const name = next.name ?? place.name;
    const official = 'officialName' in next ? next.officialName : place.officialName;
    next.aliases = cleanAliases('aliases' in next ? next.aliases : place.aliases, name, official);
  }
  if (applyPatch(place, next, ['name', 'kind'])) touch(d, place, by, nowIso());
}

/**
 * 删除一个地方。引用它的到访变回「地点待补」，心愿和下级地点去掉关联，
 * 写在它上面的文字一并删除。到访和照片本身都还在。
 */
export function deletePlace(d: AtlasIndex, id: ID, _by?: By): void {
  if (!d.places[id]) return;
  const now = nowIso();
  for (const visit of Object.values(d.visits)) {
    if (visit.placeId === id) delete visit.placeId;
  }
  for (const wish of Object.values(d.wishes)) {
    if (wish.placeId === id) delete wish.placeId;
  }
  for (const child of Object.values(d.places)) {
    if (child.parentId === id) delete child.parentId;
  }
  detachPick(d, 'place', id);
  bury(d, [['places', id], ...voicesOn(d, (t) => t.kind === 'place' && t.id === id)], now);
}

function mergeArea(keep: AreaLabel | undefined, absorb: AreaLabel | undefined): AreaLabel | undefined {
  if (!absorb) return keep;
  if (!keep) return { ...absorb };
  const out: AreaLabel = { ...keep };
  for (const key of ['country', 'region', 'city', 'district'] as const) {
    if (!out[key] && absorb[key]) out[key] = absorb[key];
  }
  return out;
}

function joinTexts(first: string | undefined, second: string | undefined): string | undefined {
  const a = cleanText(first);
  const b = cleanText(second);
  if (!a) return b;
  if (!b || a.includes(b)) return a;
  if (b.includes(a)) return b;
  return `${a}\n\n${b}`;
}

/**
 * 发现两条记录其实是同一个地方时，把 absorb 并进 keep：
 * 到访、心愿、下级地点、文字、年度回顾都改指向 keep；absorb 的称呼、正式名称、别名并入 keep 的别名；
 * keep 缺的坐标、行政区、备注从 absorb 补上；披露上限取两者中更保守的。最后删除 absorb。
 */
export function mergePlaces(d: AtlasIndex, keepId: ID, absorbId: ID, by?: By): Place {
  if (keepId === absorbId) throw new ModelError('要合并的是同一个地方，不需要合并。');
  const keep = needPlace(d, keepId);
  const absorb = needPlace(d, absorbId);
  const now = nowIso();

  for (const visit of Object.values(d.visits)) {
    if (visit.placeId === absorbId) {
      visit.placeId = keepId;
      touch(d, visit, by, now);
    }
  }
  for (const wish of Object.values(d.wishes)) {
    if (wish.placeId === absorbId) {
      wish.placeId = keepId;
      touch(d, wish, by, now);
    }
  }

  // 上下级：合并后的地方取两者中更高的位置，且不能成环。
  const absorbAboveKeep = reachesPlace(d, keep.parentId, absorbId);
  const keepAboveAbsorb = reachesPlace(d, absorb.parentId, keepId);
  if (absorbAboveKeep) {
    if (absorb.parentId !== undefined) keep.parentId = absorb.parentId;
    else delete keep.parentId;
  } else if (keep.parentId === undefined && absorb.parentId !== undefined && !keepAboveAbsorb) {
    keep.parentId = absorb.parentId;
  }
  for (const child of Object.values(d.places)) {
    if (child.parentId === absorbId && child.id !== keepId && child.id !== absorbId) {
      child.parentId = keepId;
      touch(d, child, by, now);
    }
  }
  if (keep.parentId !== undefined && reachesPlace(d, keep.parentId, keepId)) delete keep.parentId;

  // 名字与别名
  if (!keep.officialName && absorb.officialName) keep.officialName = absorb.officialName;
  const aliases = uniqueTexts(
    [...(keep.aliases ?? []), absorb.name, absorb.officialName, ...(absorb.aliases ?? [])],
    [keep.name, keep.officialName],
  );
  if (aliases.length) keep.aliases = aliases;
  else delete keep.aliases;

  // keep 没有的信息从 absorb 补上
  if (!keep.geo && absorb.geo) keep.geo = snapshot(absorb.geo);
  const area = mergeArea(snapshot(keep.area), snapshot(absorb.area));
  if (area && !deepEqual(area, keep.area)) keep.area = area;
  const note = joinTexts(keep.note, absorb.note);
  if (note) keep.note = note;
  if (keep.shareCap !== undefined || absorb.shareCap !== undefined) {
    const fallback: LocationDisclosure = 'city';
    keep.shareCap = minDisclosure(keep.shareCap ?? fallback, absorb.shareCap ?? fallback);
  }

  // 文字：每个人对每个目标只有一条，两边都写过就接在一起。
  const doomed: Doomed[] = [['places', absorbId]];
  for (const voice of Object.values(d.voices)) {
    if (voice.target.kind !== 'place' || voice.target.id !== absorbId) continue;
    const existing = Object.values(d.voices).find(
      (v) => v.id !== voice.id && v.target.kind === 'place' && v.target.id === keepId && v.author === voice.author,
    );
    if (existing) {
      const text = joinTexts(existing.text, voice.text);
      if (text !== undefined && text !== existing.text) {
        existing.text = text;
        touch(d, existing, by, now);
      }
      doomed.push(['voices', voice.id]);
    } else {
      voice.target = { kind: 'place', id: keepId };
      touch(d, voice, by, now);
    }
  }

  // 年度回顾：改指向并去重（保留先出现的那条，备注缺了就补上）。
  for (const review of Object.values(d.reviews)) {
    if (!review.picks.some((p) => p.kind === 'place' && p.id === absorbId)) continue;
    const picks: ReviewPick[] = [];
    for (const pick of review.picks) {
      const target = pick.kind === 'place' && pick.id === absorbId ? keepId : pick.id;
      const dup = picks.find((p) => p.kind === pick.kind && p.id === target);
      if (dup) {
        if (!dup.note && pick.note) dup.note = pick.note;
        continue;
      }
      const moved: ReviewPick = { kind: pick.kind, id: target };
      if (pick.note) moved.note = pick.note;
      picks.push(moved);
    }
    review.picks = picks;
    touch(d, review, by, now);
  }

  touch(d, keep, by, now);
  bury(d, doomed, now);
  return snapshot(keep);
}

/* ───────────────────────────── 经历 ───────────────────────────── */

function cleanTags(tags: string[] | undefined): string[] | undefined {
  if (!tags) return undefined;
  const list = uniqueTexts(tags);
  return list.length ? list : undefined;
}

/** 纪念戳上印得下的字数。 */
export const MOMENT_LABEL_MAX = 8;

const graphemes =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('zh', { granularity: 'grapheme' }) : null;

/** 按人眼看到的字数计数（一个表情算一个字），界面限制输入长度时用同一个算法。 */
export function charCount(text: string): number {
  if (!graphemes) return [...text].length;
  let n = 0;
  for (const _ of graphemes.segment(text)) n++;
  return n;
}

/**
 * 整理「重要时刻」：label 去掉首尾空白，空串当作没有起名字；
 * 超过 MOMENT_LABEL_MAX 个字直接报错而不是截断，免得印在戳上的是半句话。
 */
function cleanMoment(moment: Experience['moment']): Experience['moment'] {
  if (!moment) return undefined;
  const label = moment.label?.trim();
  if (!label) return {};
  if (charCount(label) > MOMENT_LABEL_MAX) {
    throw new ModelError(`重要时刻的名字最多 ${MOMENT_LABEL_MAX} 个字，改短一点再保存。`);
  }
  return { label };
}

/** 写下一段经历。标题和时间都可以先空着，日后再补。 */
export function createExperience(d: AtlasIndex, input: ExperienceInput = {}, by?: By): Experience {
  const now = nowIso();
  const exp: Experience = {
    ...meta(by, now),
    title: input.title?.trim() ?? '',
    time: cleanTime(input.time),
    visitIds: [],
  };
  if (input.orderConfirmed) exp.orderConfirmed = true;
  const tags = cleanTags(input.tags);
  if (tags) exp.tags = tags;
  const moment = cleanMoment(input.moment);
  if (moment) exp.moment = moment;
  d.experiences[exp.id] = exp;
  bumpIndex(d, now);
  return exp;
}

/**
 * 修改一段经历。封面必须是这段经历里的照片；要把时间改回「待补」传 { time: {} }。
 * { moment: {} } 设为没有名字的重要时刻，{ moment: undefined } 取消重要时刻。
 */
export function updateExperience(d: AtlasIndex, id: ID, patch: ExperiencePatch, by?: By): void {
  const exp = needExperience(d, id);
  const next: ExperiencePatch = { ...patch };
  if (typeof next.title === 'string') next.title = next.title.trim();
  if (next.time !== undefined) next.time = cleanTime(next.time);
  if ('tags' in next) next.tags = cleanTags(next.tags);
  if ('orderConfirmed' in next && !next.orderConfirmed) next.orderConfirmed = undefined;
  if ('moment' in next) next.moment = cleanMoment(next.moment);
  if (next.coverMediaId !== undefined) {
    const media = needMedia(d, next.coverMediaId);
    if (d.visits[media.visitId]?.experienceId !== id) {
      throw new ModelError('封面要从这段经历自己的照片里选。');
    }
  }
  if (applyPatch(exp, next, ['title', 'time'])) touch(d, exp, by, nowIso());
}

/** 删除一段经历，连带它的到访、照片和文字；并从相册、心愿、年度回顾里摘掉。 */
export function deleteExperience(d: AtlasIndex, id: ID, _by?: By): void {
  if (!d.experiences[id]) return;
  const now = nowIso();
  const visitIds = new Set<ID>();
  for (const v of Object.values(d.visits)) if (v.experienceId === id) visitIds.add(v.id);
  const mediaIds = new Set<ID>();
  for (const m of Object.values(d.media)) if (visitIds.has(m.visitId)) mediaIds.add(m.id);
  const doomed: Doomed[] = [
    ['experiences', id],
    ...[...visitIds].map((v): Doomed => ['visits', v]),
    ...[...mediaIds].map((m): Doomed => ['media', m]),
    ...voicesOn(d, (t) => (t.kind === 'experience' && t.id === id) || (t.kind === 'visit' && visitIds.has(t.id))),
  ];
  bury(d, doomed, now);
  detachMedia(d, mediaIds);
  detachExperience(d, id);
}

/* ───────────────────────────── 到访 ───────────────────────────── */

/** 在一段经历里加一次到访，排在最后。地点和时间都可以先不填。 */
export function addVisit(d: AtlasIndex, experienceId: ID, input: VisitInput = {}, by?: By): Visit {
  const exp = needExperience(d, experienceId);
  if (input.placeId !== undefined) needPlace(d, input.placeId);
  const now = nowIso();
  const visit: Visit = { ...meta(by, now), experienceId, mediaIds: [] };
  if (input.placeId !== undefined) visit.placeId = input.placeId;
  if (input.time && (input.time.start || input.time.end)) visit.time = cleanTime(input.time);
  const title = cleanText(input.title);
  if (title) visit.title = title;
  const note = cleanText(input.note);
  if (note) visit.note = note;
  d.visits[visit.id] = visit;
  if (!exp.visitIds.includes(visit.id)) exp.visitIds.push(visit.id);
  bumpIndex(d, now);
  return visit;
}

/** 修改一次到访。{ placeId: undefined } 变回「地点待补」，{ time: undefined } 改回沿用经历的时间。 */
export function updateVisit(d: AtlasIndex, id: ID, patch: VisitPatch, by?: By): void {
  const visit = needVisit(d, id);
  const next: VisitPatch = { ...patch };
  if (next.placeId !== undefined) needPlace(d, next.placeId);
  if ('time' in next) {
    const time = cleanTime(next.time);
    next.time = time.start || time.end ? time : undefined;
  }
  if ('title' in next) next.title = cleanText(next.title);
  if ('note' in next) next.note = cleanText(next.note);
  if (applyPatch(visit, next, [])) touch(d, visit, by, nowIso());
}

/** 删除一次到访，连带它的照片和写在它上面的文字。 */
export function deleteVisit(d: AtlasIndex, id: ID, _by?: By): void {
  const visit = d.visits[id];
  if (!visit) return;
  const now = nowIso();
  const experienceId = visit.experienceId;
  const mediaIds = new Set<ID>();
  for (const m of Object.values(d.media)) if (m.visitId === id) mediaIds.add(m.id);
  bury(
    d,
    [
      ['visits', id],
      ...[...mediaIds].map((m): Doomed => ['media', m]),
      ...voicesOn(d, (t) => t.kind === 'visit' && t.id === id),
    ],
    now,
  );
  const exp = d.experiences[experienceId];
  if (exp?.visitIds.includes(id)) exp.visitIds = exp.visitIds.filter((x) => x !== id);
  detachMedia(d, mediaIds);
}

/** 调整一次到访在经历里的记录顺序（toIndex 是挪动后的位置，越界会被收到两端）。 */
export function moveVisit(d: AtlasIndex, visitId: ID, toIndex: number, by?: By): void {
  const visit = needVisit(d, visitId);
  const exp = needExperience(d, visit.experienceId);
  const next = insertAt(exp.visitIds, visitId, toIndex);
  if (sameList(next, exp.visitIds)) return;
  exp.visitIds = next;
  touch(d, exp, by, nowIso());
}

/** 把一次到访连同照片和文字挪到另一段经历里（记错了经历时用）。toIndex 缺省 = 排在最后。 */
export function moveVisitToExperience(
  d: AtlasIndex,
  visitId: ID,
  toExperienceId: ID,
  toIndex?: number,
  by?: By,
): void {
  const visit = needVisit(d, visitId);
  const target = needExperience(d, toExperienceId);
  const now = nowIso();
  if (visit.experienceId === toExperienceId) {
    if (toIndex === undefined) return;
    const next = insertAt(target.visitIds, visitId, toIndex);
    if (!sameList(next, target.visitIds)) {
      target.visitIds = next;
      touch(d, target, by, now);
    }
    return;
  }
  const source = d.experiences[visit.experienceId];
  if (source) {
    if (source.visitIds.includes(visitId)) source.visitIds = source.visitIds.filter((x) => x !== visitId);
    if (source.coverMediaId !== undefined && d.media[source.coverMediaId]?.visitId === visitId) {
      delete source.coverMediaId;
    }
  }
  visit.experienceId = toExperienceId;
  touch(d, visit, by, now);
  target.visitIds = insertAt(target.visitIds, visitId, toIndex);
  if (toIndex !== undefined) touch(d, target, by, now);
}

/* ───────────────────────────── 照片与视频 ───────────────────────────── */

/** 把一张照片或一段视频挂到它的到访上（media.visitId），排在最后。 */
export function addMedia(d: AtlasIndex, media: MediaInput, by?: By): Media {
  const visit = needVisit(d, media.visitId);
  const now = nowIso();
  const id = media.id ?? newId();
  if (d.media[id]) throw new ModelError('这张照片已经在库里了，不用再添加一次。');
  const base = snapshot(media);
  const rec: Media = {
    ...base,
    id,
    createdAt: media.createdAt ?? now,
    updatedAt: media.updatedAt ?? media.createdAt ?? now,
  };
  const createdBy = media.createdBy ?? by ?? undefined;
  const updatedBy = media.updatedBy ?? by ?? undefined;
  if (createdBy) rec.createdBy = createdBy;
  else delete rec.createdBy;
  if (updatedBy) rec.updatedBy = updatedBy;
  else delete rec.updatedBy;
  d.media[id] = rec;
  if (!visit.mediaIds.includes(id)) visit.mediaIds.push(id);
  bumpIndex(d, maxIso(now, rec.updatedAt) as ISODateTime);
  return rec;
}

/**
 * 修改照片信息（拍摄时间、说明等）。
 * 改了 takenAt 而没有指明来源时，来源记为 'manual'；清空 takenAt 时记为 'unknown'。
 * patch 里带了 takenAtFile 也不理会：那是导入时文件里的原值，要回到它用 restoreTakenAtFile。
 */
export function updateMedia(d: AtlasIndex, id: ID, patch: MediaPatch, by?: By): void {
  const media = needMedia(d, id);
  // 类型上已经排除了这些字段，但调用方可能把整条记录摊开传进来；身份、归属和文件原值都不能借此改掉。
  const next: Partial<Media> = { ...patch };
  for (const key of ['id', 'createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'visitId', 'takenAtFile'] as const) {
    delete next[key];
  }
  if ('caption' in next) next.caption = cleanText(next.caption);
  if ('takenAt' in next && !('takenAtSource' in next) && !deepEqual(next.takenAt, media.takenAt)) {
    next.takenAtSource = next.takenAt ? 'manual' : 'unknown';
  }
  if (applyPatch(media, next, ['kind', 'takenAtSource', 'width', 'height', 'variants'])) {
    touch(d, media, by, nowIso());
  }
}

/**
 * 把拍摄时间改回导入时文件里读到的值（「恢复相机时间」）。没有原值时报错。
 * 来源按导入时的规则还原：相机记录的时间是确切的（exif），容器或文件名推出的带「大约」（file）。
 */
export function restoreTakenAtFile(d: AtlasIndex, id: ID, by?: By): void {
  const media = needMedia(d, id);
  const original = media.takenAtFile;
  if (!original) throw new ModelError('这张照片导入时没有读到拍摄时间，没有可以恢复的值。');
  updateMedia(d, id, { takenAt: { ...original }, takenAtSource: original.approx ? 'file' : 'exif' }, by);
}

/** 删除一张照片或一段视频，并从相册和封面里摘掉。 */
export function deleteMedia(d: AtlasIndex, id: ID, _by?: By): void {
  if (!d.media[id]) return;
  bury(d, [['media', id]], nowIso());
  detachMedia(d, new Set([id]));
}

/**
 * 把照片挪到另一次到访，或在同一次到访里调整顺序。
 * toIndex 缺省 = 排在最后（同一次到访里缺省则不动）。
 */
export function moveMedia(d: AtlasIndex, mediaId: ID, toVisitId: ID, toIndex: number | undefined, by?: By): void {
  const media = needMedia(d, mediaId);
  const target = needVisit(d, toVisitId);
  const now = nowIso();
  if (media.visitId === toVisitId) {
    if (toIndex === undefined && target.mediaIds.includes(mediaId)) return;
    const next = insertAt(target.mediaIds, mediaId, toIndex);
    if (sameList(next, target.mediaIds)) return;
    target.mediaIds = next;
    touch(d, target, by, now);
    return;
  }
  const source = d.visits[media.visitId];
  if (source) {
    if (source.mediaIds.includes(mediaId)) source.mediaIds = source.mediaIds.filter((x) => x !== mediaId);
    // 挪到别的经历后，就不能再当原来那段经历的封面了。
    if (source.experienceId !== target.experienceId) {
      const exp = d.experiences[source.experienceId];
      if (exp?.coverMediaId === mediaId) delete exp.coverMediaId;
    }
  }
  media.visitId = toVisitId;
  touch(d, media, by, now);
  target.mediaIds = insertAt(target.mediaIds, mediaId, toIndex);
  if (toIndex !== undefined) touch(d, target, by, now);
}

/* ───────────────────────────── 文字 ───────────────────────────── */

function sameTarget(a: VoiceTarget, b: VoiceTarget): boolean {
  return a.kind === b.kind && a.id === b.id;
}

/**
 * 写下或改写一个人对某个目标的文字（每个人对每个目标只有一条）。
 * 文字为空（去掉首尾空白后）等同删除，此时返回 undefined。
 * 目标是还不存在的年度回顾时，会先建一份空的回顾。
 */
export function upsertVoice(d: AtlasIndex, target: VoiceTarget, author: PersonId, text: string): Voice | undefined {
  const now = nowIso();
  const mine = Object.values(d.voices)
    .filter((v) => v.author === author && sameTarget(v.target, target))
    .sort((a, b) => compareIso(b.updatedAt, a.updatedAt) || (a.id < b.id ? -1 : 1));
  const body = (text ?? '').replace(/\s+$/, '');
  if (!body.trim()) {
    bury(
      d,
      mine.map((v): Doomed => ['voices', v.id]),
      now,
    );
    return undefined;
  }

  const collection = VOICE_TARGET_COLLECTION[target.kind];
  if (!collection) throw new ModelError('这段文字不知道该写在哪里。');
  if (!(d[collection] as Record<ID, unknown>)[target.id]) {
    if (target.kind === 'review' && /^\d{4}$/.test(target.id)) {
      setYearReview(d, Number(target.id), [], author);
    } else {
      throw new ModelError('要写文字的那条记录已经不在了，可能刚被删除。刷新后再试一次。');
    }
  }

  const [existing, ...extras] = mine;
  if (extras.length) {
    bury(
      d,
      extras.map((v): Doomed => ['voices', v.id]),
      now,
    );
  }
  if (existing) {
    if (existing.text !== body) {
      existing.text = body;
      touch(d, existing, author, now);
    }
    return snapshot(existing);
  }
  const voice: Voice = {
    ...meta(author, now),
    target: { kind: target.kind, id: target.id },
    author,
    text: body,
  };
  d.voices[voice.id] = voice;
  bumpIndex(d, now);
  return voice;
}

/** 删除一段文字。 */
export function deleteVoice(d: AtlasIndex, id: ID, _by?: By): void {
  if (!d.voices[id]) return;
  bury(d, [['voices', id]], nowIso());
}

/* ───────────────────────────── 心愿 ───────────────────────────── */

/** 记下一个想一起去的地方 / 想一起做的事。 */
export function createWish(d: AtlasIndex, input: WishInput, by?: By): Wish {
  const title = input.title?.trim();
  if (!title) throw new ModelError('先写下想一起去哪里、做什么，再保存这个心愿。');
  if (input.placeId !== undefined) needPlace(d, input.placeId);
  const now = nowIso();
  const wish: Wish = { ...meta(by, now), title };
  if (input.placeId !== undefined) wish.placeId = input.placeId;
  const note = cleanText(input.note);
  if (note) wish.note = note;
  if (input.fulfilledBy?.length) {
    for (const id of input.fulfilledBy) needExperience(d, id);
    wish.fulfilledBy = uniqueIds(input.fulfilledBy);
  }
  d.wishes[wish.id] = wish;
  bumpIndex(d, now);
  return wish;
}

export function updateWish(d: AtlasIndex, id: ID, patch: WishPatch, by?: By): void {
  const wish = needWish(d, id);
  const next: WishPatch = { ...patch };
  if (typeof next.title === 'string') {
    next.title = next.title.trim();
    if (!next.title) throw new ModelError('心愿的内容不能是空的。');
  }
  if (next.placeId !== undefined) needPlace(d, next.placeId);
  if ('note' in next) next.note = cleanText(next.note);
  if (next.fulfilledBy !== undefined) {
    for (const expId of next.fulfilledBy) needExperience(d, expId);
    const list = uniqueIds(next.fulfilledBy);
    next.fulfilledBy = list.length ? list : undefined;
  }
  if (applyPatch(wish, next, ['title'])) touch(d, wish, by, nowIso());
}

/** 删除一个心愿，连带写在它上面的文字。实现它的经历不受影响。 */
export function deleteWish(d: AtlasIndex, id: ID, _by?: By): void {
  if (!d.wishes[id]) return;
  bury(d, [['wishes', id], ...voicesOn(d, (t) => t.kind === 'wish' && t.id === id)], nowIso());
}

/** 心愿实现了：把后来的经历挂上去。可以多次调用，一个心愿可以被好几段经历实现。 */
export function fulfilWish(d: AtlasIndex, wishId: ID, experienceId: ID, by?: By): void {
  const wish = needWish(d, wishId);
  needExperience(d, experienceId);
  if (wish.fulfilledBy?.includes(experienceId)) return;
  wish.fulfilledBy = [...(wish.fulfilledBy ?? []), experienceId];
  touch(d, wish, by, nowIso());
}

/** 挂错了：把某段经历从心愿的「已实现」里拿掉。 */
export function unfulfilWish(d: AtlasIndex, wishId: ID, experienceId: ID, by?: By): void {
  const wish = needWish(d, wishId);
  if (!wish.fulfilledBy?.includes(experienceId)) return;
  const rest = wish.fulfilledBy.filter((x) => x !== experienceId);
  if (rest.length) wish.fulfilledBy = rest;
  else delete wish.fulfilledBy;
  touch(d, wish, by, nowIso());
}

/* ───────────────────────────── 相册 ───────────────────────────── */

function existingMediaIds(d: AtlasIndex, ids: readonly ID[]): ID[] {
  return uniqueIds(ids).filter((id) => !!d.media[id]);
}

export function createAlbum(d: AtlasIndex, input: AlbumInput, by?: By): Album {
  const title = input.title?.trim();
  if (!title) throw new ModelError('给相册起个名字再保存。');
  const now = nowIso();
  const album: Album = { ...meta(by, now), title, mediaIds: existingMediaIds(d, input.mediaIds ?? []) };
  const note = cleanText(input.note);
  if (note) album.note = note;
  d.albums[album.id] = album;
  bumpIndex(d, now);
  return album;
}

/** 修改相册。patch.mediaIds 是完整的新顺序；不存在的照片会被忽略。 */
export function updateAlbum(d: AtlasIndex, id: ID, patch: AlbumPatch, by?: By): void {
  const album = needAlbum(d, id);
  const next: AlbumPatch = { ...patch };
  if (typeof next.title === 'string') {
    next.title = next.title.trim();
    if (!next.title) throw new ModelError('相册的名字不能是空的。');
  }
  if ('note' in next) next.note = cleanText(next.note);
  if (next.mediaIds !== undefined) next.mediaIds = existingMediaIds(d, next.mediaIds);
  if (applyPatch(album, next, ['title', 'mediaIds'])) touch(d, album, by, nowIso());
}

/** 删除相册。里面的照片还在各自的到访里，不受影响。 */
export function deleteAlbum(d: AtlasIndex, id: ID, _by?: By): void {
  if (!d.albums[id]) return;
  bury(d, [['albums', id]], nowIso());
}

/** 把照片放进相册（已经在里面的不会重复）。 */
export function addToAlbum(d: AtlasIndex, albumId: ID, mediaIds: readonly ID[], by?: By): void {
  const album = needAlbum(d, albumId);
  const extra = existingMediaIds(d, mediaIds).filter((id) => !album.mediaIds.includes(id));
  if (!extra.length) return;
  album.mediaIds = [...album.mediaIds, ...extra];
  touch(d, album, by, nowIso());
}

/** 把照片从相册里拿出来（照片本身不删除）。 */
export function removeFromAlbum(d: AtlasIndex, albumId: ID, mediaIds: readonly ID[], by?: By): void {
  const album = needAlbum(d, albumId);
  const gone = new Set(mediaIds);
  if (!album.mediaIds.some((id) => gone.has(id))) return;
  album.mediaIds = album.mediaIds.filter((id) => !gone.has(id));
  touch(d, album, by, nowIso());
}

/* ───────────────────────────── 年度回顾 ───────────────────────────── */

function cleanPicks(d: AtlasIndex, picks: readonly ReviewPick[]): ReviewPick[] {
  const out: ReviewPick[] = [];
  for (const pick of picks) {
    const exists = pick.kind === 'place' ? !!d.places[pick.id] : !!d.experiences[pick.id];
    if (!exists || out.some((p) => p.kind === pick.kind && p.id === pick.id)) continue;
    const clean: ReviewPick = { kind: pick.kind, id: pick.id };
    const note = cleanText(pick.note);
    if (note) clean.note = note;
    out.push(clean);
  }
  return out;
}

/** 设定某一年的回顾（两个人亲手挑的地方和经历）。记录的 id 就是年份字符串。 */
export function setYearReview(d: AtlasIndex, year: number, picks: readonly ReviewPick[], by?: By): YearReview {
  if (!Number.isInteger(year) || year < 1 || year > 9999) throw new ModelError('年份不对，年度回顾没有保存。');
  const id = String(year).padStart(4, '0');
  const now = nowIso();
  const clean = cleanPicks(d, picks);
  const existing = d.reviews[id];
  if (existing) {
    if (!deepEqual(existing.picks, clean) || existing.year !== year) {
      existing.picks = clean;
      existing.year = year;
      touch(d, existing, by, now);
    }
    return snapshot(existing);
  }
  // 以前删过同一年的回顾时，新的一份要晚于那条墓碑，否则合并时会被当成已删除。
  const stamp = nextStamp(d.deleted[tombstoneKey('reviews', id)], now);
  delete d.deleted[tombstoneKey('reviews', id)];
  const review: YearReview = { ...meta(by, stamp), id, year, picks: clean };
  d.reviews[id] = review;
  bumpIndex(d, stamp);
  return review;
}

/** 删除某一年的回顾，连带写在它上面的文字。 */
export function deleteYearReview(d: AtlasIndex, year: number, _by?: By): void {
  const id = String(year).padStart(4, '0');
  if (!d.reviews[id]) return;
  bury(d, [['reviews', id], ...voicesOn(d, (t) => t.kind === 'review' && t.id === id)], nowIso());
}

/* ───────────────────────────── 分享 ───────────────────────────── */

/** 新建或更新一条分享记录（整条替换，createdAt 保留）。 */
export function upsertShare(d: AtlasIndex, share: ShareInput, by?: By): Share {
  if (!share.id) throw new ModelError('分享缺少编号，没有保存。');
  const now = nowIso();
  const base = snapshot(share);
  const existing = d.shares[share.id];
  if (existing) {
    const next: Share = {
      ...base,
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: existing.updatedAt,
    };
    if (existing.createdBy) next.createdBy = existing.createdBy;
    else delete next.createdBy;
    if (existing.updatedBy) next.updatedBy = existing.updatedBy;
    else delete next.updatedBy;
    if (deepEqual(snapshot(existing), next)) return snapshot(existing);
    touch(d, next, by, now);
    d.shares[share.id] = next;
    return next;
  }
  const stamp = nextStamp(d.deleted[tombstoneKey('shares', share.id)], now);
  delete d.deleted[tombstoneKey('shares', share.id)];
  const rec: Share = { ...base, createdAt: share.createdAt ?? stamp, updatedAt: stamp };
  const createdBy = share.createdBy ?? by ?? undefined;
  if (createdBy) rec.createdBy = createdBy;
  else delete rec.createdBy;
  if (by) rec.updatedBy = by;
  else if (!rec.updatedBy) delete rec.updatedBy;
  d.shares[rec.id] = rec;
  bumpIndex(d, stamp);
  return rec;
}

/** 撤销分享：记下撤销时间，并清掉「已生成」标记。分享包文件由分享模块另行删除。 */
export function revokeShare(d: AtlasIndex, id: ID, by?: By): void {
  const share = d.shares[id];
  if (!share) throw new ModelError('找不到这条分享，它可能已经被删除了。');
  const now = nowIso();
  if (share.revokedAt && share.builtAt === undefined) return;
  if (!share.revokedAt) share.revokedAt = now;
  delete share.builtAt;
  touch(d, share, by, now);
}

/** 删除一条分享记录（一般在撤销之后清理列表时用）。 */
export function deleteShare(d: AtlasIndex, id: ID, _by?: By): void {
  if (!d.shares[id]) return;
  bury(d, [['shares', id]], nowIso());
}

/* ───────────────────────────── 两个人 ───────────────────────────── */

/** 修改两个人的称呼、头像、代表色，或「在一起的日子」。 */
export function updateCouple(d: AtlasIndex, patch: CouplePatch, _by?: By): void {
  let changed = false;
  for (const pid of ['a', 'b'] as const) {
    const personPatch = patch.people?.[pid];
    if (!personPatch) continue;
    const person = d.couple.people[pid];
    const next: Partial<Person> = { ...personPatch };
    delete next.id;
    if (typeof next.name === 'string') {
      next.name = next.name.trim();
      if (!next.name) throw new ModelError('称呼不能是空的。');
    }
    if (applyPatch(person, next, ['id', 'name'])) changed = true;
  }
  if ('since' in patch) {
    if (patch.since === undefined) {
      if (d.couple.since !== undefined) {
        delete d.couple.since;
        changed = true;
      }
    } else if (!deepEqual(d.couple.since, patch.since)) {
      d.couple.since = patch.since;
      changed = true;
    }
  }
  if (!changed) return;
  const t = nextStamp(d.couple.updatedAt, nowIso());
  d.couple.updatedAt = t;
  bumpIndex(d, t);
}

/* ───────────────────────────── 修复 ───────────────────────────── */

const COLLECTIONS: readonly CollectionName[] = [
  'places',
  'experiences',
  'visits',
  'media',
  'voices',
  'wishes',
  'albums',
  'reviews',
  'shares',
];

function sortedIds(coll: Record<ID, unknown>): ID[] {
  return Object.keys(coll).sort();
}

/**
 * 修复顺序数组与悬空引用，返回人能读懂的修复说明（没有问题时是空数组）。
 *
 * 父指针（Media.visitId、Visit.experienceId）是权威：顺序数组据此重建，
 * 保留现有的相对顺序，漏掉的按时间、再按写下的先后补在后面。
 * 结果只取决于数据本身，不读时钟，重复执行不会再有变化。
 */
export function repairIndex(d: AtlasIndex): string[] {
  const notes: string[] = [];
  const say = (count: number, text: (n: number) => string): void => {
    if (count > 0) notes.push(text(count));
  };

  for (const name of COLLECTIONS) {
    if (!d[name]) (d as unknown as Record<string, unknown>)[name] = {};
  }
  if (!d.deleted) d.deleted = {};

  const drop = (collection: CollectionName, id: ID, floor?: ISODateTime): void => {
    const coll = d[collection] as Record<ID, Meta>;
    const rec = coll[id];
    if (!rec) return;
    const key = tombstoneKey(collection, id);
    const t = maxIso(maxIso(rec.updatedAt, d.deleted[key]), floor) as ISODateTime;
    delete coll[id];
    if (d.deleted[key] !== t) d.deleted[key] = t;
  };

  // 0. 记录和它的墓碑同时存在：按「删除时间不早于修改时间则删除成立」裁决。
  let contradictions = 0;
  for (const name of COLLECTIONS) {
    const coll = d[name] as Record<ID, Meta>;
    for (const id of sortedIds(coll)) {
      const key = tombstoneKey(name, id);
      const tomb = d.deleted[key];
      if (tomb === undefined) continue;
      contradictions++;
      if (compareIso(tomb, coll[id]!.updatedAt) >= 0) delete coll[id];
      else delete d.deleted[key];
    }
  }
  say(contradictions, (n) => `清理了 ${n} 条和现有记录对不上的删除标记`);

  // 1. 找不到所属经历的到访、找不到所属到访的照片：删除并留下墓碑。
  let orphanVisits = 0;
  for (const id of sortedIds(d.visits)) {
    const visit = d.visits[id]!;
    if (d.experiences[visit.experienceId]) continue;
    drop('visits', id, d.deleted[tombstoneKey('experiences', visit.experienceId)]);
    orphanVisits++;
  }
  say(orphanVisits, (n) => `移除了 ${n} 次找不到所属经历的到访`);

  let orphanMedia = 0;
  for (const id of sortedIds(d.media)) {
    const media = d.media[id]!;
    if (d.visits[media.visitId]) continue;
    drop('media', id, d.deleted[tombstoneKey('visits', media.visitId)]);
    orphanMedia++;
  }
  say(orphanMedia, (n) => `移除了 ${n} 张找不到所属到访的照片或视频`);

  // 2. 重建 Visit.mediaIds。
  const mediaByVisit = new Map<ID, Media[]>();
  for (const id of sortedIds(d.media)) {
    const media = d.media[id]!;
    const list = mediaByVisit.get(media.visitId);
    if (list) list.push(media);
    else mediaByVisit.set(media.visitId, [media]);
  }
  let fixedMediaOrder = 0;
  for (const id of sortedIds(d.visits)) {
    const visit = d.visits[id]!;
    const owned = mediaByVisit.get(id) ?? [];
    const ownedIds = new Set(owned.map((m) => m.id));
    const kept = uniqueIds(Array.isArray(visit.mediaIds) ? visit.mediaIds : []).filter((m) => ownedIds.has(m));
    const keptSet = new Set(kept);
    const missing = owned
      .filter((m) => !keptSet.has(m.id))
      .sort(
        (a, b) =>
          compareFuzzyTime(a.takenAt ? { start: a.takenAt } : undefined, b.takenAt ? { start: b.takenAt } : undefined) ||
          compareIso(a.createdAt, b.createdAt) ||
          (a.id < b.id ? -1 : 1),
      );
    const next = [...kept, ...missing.map((m) => m.id)];
    if (!Array.isArray(visit.mediaIds) || !sameList(next, visit.mediaIds)) {
      visit.mediaIds = next;
      fixedMediaOrder++;
    }
  }
  say(fixedMediaOrder, (n) => `重新整理了 ${n} 次到访的照片顺序`);

  // 3. 重建 Experience.visitIds。
  const visitsByExperience = new Map<ID, Visit[]>();
  for (const id of sortedIds(d.visits)) {
    const visit = d.visits[id]!;
    const list = visitsByExperience.get(visit.experienceId);
    if (list) list.push(visit);
    else visitsByExperience.set(visit.experienceId, [visit]);
  }
  const timeOfVisit = (visit: Visit): FuzzyTime | undefined => {
    if (hasKnownTime(visit.time)) return visit.time;
    const dates: FuzzyDate[] = [];
    for (const mid of visit.mediaIds) {
      const taken = d.media[mid]?.takenAt;
      if (taken) dates.push(taken);
    }
    return timeFromMedia(dates);
  };
  let fixedVisitOrder = 0;
  for (const id of sortedIds(d.experiences)) {
    const exp = d.experiences[id]!;
    const owned = visitsByExperience.get(id) ?? [];
    const ownedIds = new Set(owned.map((v) => v.id));
    const kept = uniqueIds(Array.isArray(exp.visitIds) ? exp.visitIds : []).filter((v) => ownedIds.has(v));
    const keptSet = new Set(kept);
    const missing = owned
      .filter((v) => !keptSet.has(v.id))
      .map((v) => ({ v, time: timeOfVisit(v) }))
      .sort(
        (a, b) =>
          compareFuzzyTime(a.time, b.time) || compareIso(a.v.createdAt, b.v.createdAt) || (a.v.id < b.v.id ? -1 : 1),
      );
    const next = [...kept, ...missing.map((x) => x.v.id)];
    if (!Array.isArray(exp.visitIds) || !sameList(next, exp.visitIds)) {
      exp.visitIds = next;
      fixedVisitOrder++;
    }
    if (!exp.time) exp.time = {};
  }
  say(fixedVisitOrder, (n) => `重新整理了 ${n} 段经历的到访顺序`);

  // 4. 悬空的地点引用。
  let visitPlaces = 0;
  for (const id of sortedIds(d.visits)) {
    const visit = d.visits[id]!;
    if (visit.placeId !== undefined && !d.places[visit.placeId]) {
      delete visit.placeId;
      visitPlaces++;
    }
  }
  say(visitPlaces, (n) => `${n} 次到访指向的地方已经不在了，改成了「地点待补」`);

  let wishPlaces = 0;
  for (const id of sortedIds(d.wishes)) {
    const wish = d.wishes[id]!;
    if (wish.placeId !== undefined && !d.places[wish.placeId]) {
      delete wish.placeId;
      wishPlaces++;
    }
  }
  say(wishPlaces, (n) => `${n} 个心愿指向的地方已经不在了，去掉了关联`);

  let parents = 0;
  for (const id of sortedIds(d.places)) {
    const place = d.places[id]!;
    if (place.parentId !== undefined && (place.parentId === id || !d.places[place.parentId])) {
      delete place.parentId;
      parents++;
    }
  }
  say(parents, (n) => `${n} 个地方的上级已经不在了，去掉了上下级关系`);

  // 5. 上下级成环：每个环在 id 最小的那个地方断开。
  let cycles = 0;
  for (const id of sortedIds(d.places)) {
    const path: ID[] = [];
    const onPath = new Set<ID>();
    let cur: ID | undefined = id;
    while (cur !== undefined && !onPath.has(cur)) {
      path.push(cur);
      onPath.add(cur);
      cur = d.places[cur]?.parentId;
    }
    if (cur === undefined) continue;
    const ring = path.slice(path.indexOf(cur)).sort();
    delete d.places[ring[0]!]!.parentId;
    cycles++;
  }
  say(cycles, (n) => `解开了 ${n} 处互相包含的地方`);

  // 6. 封面、相册、心愿、年度回顾。
  let covers = 0;
  for (const id of sortedIds(d.experiences)) {
    const exp = d.experiences[id]!;
    if (exp.coverMediaId === undefined) continue;
    const media = d.media[exp.coverMediaId];
    if (!media || d.visits[media.visitId]?.experienceId !== id) {
      delete exp.coverMediaId;
      covers++;
    }
  }
  say(covers, (n) => `${n} 段经历的封面照片已经不在了，改回了默认封面`);

  let albumMedia = 0;
  for (const id of sortedIds(d.albums)) {
    const album = d.albums[id]!;
    const list = Array.isArray(album.mediaIds) ? album.mediaIds : [];
    const next = uniqueIds(list).filter((m) => !!d.media[m]);
    if (!Array.isArray(album.mediaIds) || next.length !== list.length) {
      albumMedia += Math.max(1, list.length - next.length);
      album.mediaIds = next;
    }
  }
  say(albumMedia, (n) => `从相册里拿掉了 ${n} 张已经不在的照片`);

  let fulfilments = 0;
  for (const id of sortedIds(d.wishes)) {
    const wish = d.wishes[id]!;
    if (!wish.fulfilledBy) continue;
    const next = uniqueIds(wish.fulfilledBy).filter((e) => !!d.experiences[e]);
    if (next.length === wish.fulfilledBy.length) continue;
    fulfilments++;
    if (next.length) wish.fulfilledBy = next;
    else delete wish.fulfilledBy;
  }
  say(fulfilments, (n) => `${n} 个心愿关联的经历已经不在了，去掉了关联`);

  let picks = 0;
  for (const id of sortedIds(d.reviews)) {
    const review = d.reviews[id]!;
    const list = Array.isArray(review.picks) ? review.picks : [];
    const seen = new Set<string>();
    const next = list.filter((p) => {
      const exists = p.kind === 'place' ? !!d.places[p.id] : p.kind === 'experience' ? !!d.experiences[p.id] : false;
      const key = `${p.kind}:${p.id}`;
      if (!exists || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (!Array.isArray(review.picks) || next.length !== list.length) {
      picks += Math.max(1, list.length - next.length);
      review.picks = next;
    }
  }
  say(picks, (n) => `年度回顾里去掉了 ${n} 个已经不在的地方或经历`);

  // 7. 文字：目标不在了就删除；同一个人对同一个目标的多段文字接成一段。
  let lostVoices = 0;
  const groups = new Map<string, Voice[]>();
  for (const id of sortedIds(d.voices)) {
    const voice = d.voices[id]!;
    const collection = voice.target ? VOICE_TARGET_COLLECTION[voice.target.kind] : undefined;
    if (!collection || !(d[collection] as Record<ID, unknown>)[voice.target.id]) {
      const floor = collection ? d.deleted[tombstoneKey(collection, voice.target.id)] : undefined;
      drop('voices', id, floor);
      lostVoices++;
      continue;
    }
    const key = `${voice.target.kind}:${voice.target.id}:${voice.author}`;
    const list = groups.get(key);
    if (list) list.push(voice);
    else groups.set(key, [voice]);
  }
  say(lostVoices, (n) => `移除了 ${n} 段找不到对象的文字`);

  let mergedVoices = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    // 最后改动的那条留下；内容按写下的先后接起来，不丢任何一段。
    const byTime = [...list].sort(
      (a, b) => compareIso(a.updatedAt, b.updatedAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    const keeper = byTime[byTime.length - 1]!;
    let text: string | undefined;
    for (const v of byTime) text = joinTexts(text, v.text);
    if (text !== undefined && text !== keeper.text) keeper.text = text;
    for (const v of byTime) {
      if (v.id !== keeper.id) drop('voices', v.id);
    }
    mergedVoices += list.length - 1;
  }
  say(mergedVoices, (n) => `把 ${n} 段重复的文字接到了一起（同一个人对同一处写了不止一段）`);

  return notes;
}
