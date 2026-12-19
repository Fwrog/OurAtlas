/**
 * 修改一段已有的回忆：先把库里的样子拍一张「原样」（orig），人改的是一份副本（cur）。
 * 收好时只把 cur 相对 orig 改过的地方写回库里，所以另一个人同时改的别的字段、新加的照片都还在。
 * 草稿 'edit:<id>' 里同时存这两份，重新打开也能接着比。
 */
import { hasKnownTime } from '@/model/fuzzyDate';
import {
  ModelError,
  addMedia,
  addVisit,
  deleteMedia,
  deleteVisit,
  fulfilWish,
  moveMedia,
  moveVisit,
  newId,
  restoreTakenAtFile,
  updateExperience,
  updateMedia,
  updateVisit,
  upsertVoice,
  type ExperiencePatch,
  type VisitPatch,
} from '@/model/ops';
import { mediaOfVisit, visitsOfExperience, voicesOf } from '@/model/queries';
import type { AtlasIndex, FuzzyDate, FuzzyTime, GeoPoint, ID, Media, PersonId } from '@/model/types';
import type { DraftPhoto, PlaceChoice } from './draft';
import { PlaceResolver } from './save';

/** 一站里的一张：库里已有的（mediaId），或这次新放进来的（photo）。 */
export type EditItem = { key: string; mediaId: ID } | { key: string; photo: DraftPhoto };

export interface EditStop {
  /** 已有的到访用它的 id，新加的一站用新 id。 */
  key: string;
  /** 已有的到访。 */
  visitId?: ID;
  place?: PlaceChoice;
  /** 这一站自己的时间；缺省沿用经历的时间。 */
  time?: FuzzyTime;
  note: string;
  items: EditItem[];
}

/** 改过的拍摄时间：null = 改成时间待补；'restore' = 恢复相机时间。 */
export type MediaTimeEdit = { takenAt: FuzzyDate | null } | 'restore';

export interface EditDraft {
  v: 1;
  exp: ID;
  title: string;
  time: FuzzyTime;
  /** 我写的话。 */
  text: string;
  moment?: { label: string };
  orderConfirmed: boolean;
  cover?: ID;
  stops: EditStop[];
  times: Record<ID, MediaTimeEdit>;
}

export interface EditSession {
  orig: EditDraft;
  cur: EditDraft;
}

/** 库里这段回忆现在的样子。 */
export function editDraftOf(index: AtlasIndex, expId: ID, me: PersonId): EditDraft | undefined {
  const exp = index.experiences[expId];
  if (!exp) return undefined;
  const mine = voicesOf(index, { kind: 'experience', id: expId }).filter((v) => v.author === me).at(-1);
  const draft: EditDraft = {
    v: 1,
    exp: expId,
    title: exp.title,
    time: { ...exp.time },
    text: mine?.text ?? '',
    orderConfirmed: !!exp.orderConfirmed,
    stops: visitsOfExperience(index, expId).map((visit) => {
      const stop: EditStop = {
        key: visit.id,
        visitId: visit.id,
        note: visit.note ?? '',
        items: mediaOfVisit(index, visit.id).map((m) => ({ key: m.id, mediaId: m.id })),
      };
      if (visit.placeId && index.places[visit.placeId]) stop.place = { kind: 'place', placeId: visit.placeId };
      if (hasKnownTime(visit.time)) stop.time = visit.time;
      return stop;
    }),
    times: {},
  };
  if (exp.moment) draft.moment = { label: exp.moment.label ?? '' };
  if (exp.coverMediaId && index.media[exp.coverMediaId]) draft.cover = exp.coverMediaId;
  return draft;
}

export function sanitizeEditSession(raw: unknown, expId: ID): EditSession | undefined {
  const s = raw as Partial<EditSession> | undefined;
  const ok = (d: unknown): d is EditDraft =>
    !!d && typeof d === 'object' && (d as EditDraft).v === 1 && (d as EditDraft).exp === expId && Array.isArray((d as EditDraft).stops);
  return s && ok(s.orig) && ok(s.cur) ? { orig: s.orig, cur: s.cur } : undefined;
}

export function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export function isDirty(s: EditSession): boolean {
  return !sameJson(s.orig, s.cur);
}

export function newStop(): EditStop {
  return { key: newId(), note: '', items: [] };
}

/** 一站里全部照片的定位（新地方据此算坐标）。 */
function stopPoints(index: AtlasIndex, stop: EditStop): (GeoPoint | undefined)[] {
  return stop.items.map((item) => ('photo' in item ? item.photo.media.originalGeo : index.media[item.mediaId]?.originalGeo));
}

function samePlace(a: PlaceChoice | undefined, b: PlaceChoice | undefined): boolean {
  const norm = (c: PlaceChoice | undefined) => (c?.kind === 'none' ? undefined : c);
  return sameJson(norm(a), norm(b));
}

/** 这一站完全是空的（新加的一站什么都没填）：不建到访。 */
function isEmptyStop(stop: EditStop): boolean {
  const place = stop.place && stop.place.kind !== 'none';
  return !place && !stop.items.length && !stop.note.trim() && !hasKnownTime(stop.time);
}

/** 把改动写回库里。只写 cur 相对 orig 变了的部分。 */
export function applyEdit(d: AtlasIndex, s: EditSession, me: PersonId, opts: { wishId?: ID } = {}): void {
  const { orig, cur } = s;
  const id = cur.exp;
  if (!d.experiences[id]) throw new ModelError('这段回忆已经不在了，可能刚被删掉。改动还在草稿里，可以复制出来另写一段。');

  const patch: ExperiencePatch = {};
  if (cur.title !== orig.title) patch.title = cur.title;
  if (!sameJson(cur.time, orig.time)) patch.time = cur.time;
  if (!sameJson(cur.moment, orig.moment)) patch.moment = cur.moment ? { label: cur.moment.label } : undefined;
  if (cur.orderConfirmed !== orig.orderConfirmed) patch.orderConfirmed = cur.orderConfirmed;
  if (Object.keys(patch).length) updateExperience(d, id, patch, me);
  if (cur.text !== orig.text) upsertVoice(d, { kind: 'experience', id }, me, cur.text);

  const origStop = new Map(orig.stops.map((x) => [x.key, x]));
  const places = new PlaceResolver(d, me);
  for (const stop of cur.stops) places.note(stop.place, stopPoints(d, stop));

  // 1. 到访：改已有的，建新加的。
  const visitOf = new Map<string, ID>();
  for (const stop of cur.stops) {
    const o = origStop.get(stop.key);
    const existing = stop.visitId && d.visits[stop.visitId]?.experienceId === id ? stop.visitId : undefined;
    if (existing) {
      const vp: VisitPatch = {};
      if (!samePlace(stop.place, o?.place)) vp.placeId = places.resolve(stop.place);
      if (!sameJson(stop.time, o?.time)) vp.time = stop.time;
      if (stop.note !== (o?.note ?? '')) vp.note = stop.note;
      if (Object.keys(vp).length) updateVisit(d, existing, vp, me);
      visitOf.set(stop.key, existing);
    } else if (!isEmptyStop(stop)) {
      // 新加的一站，或者编辑期间被另一个人删掉的到访：照样建一次，免得这一站的照片和字没处放。
      const placeId = places.resolve(stop.place);
      const time = hasKnownTime(stop.time) ? stop.time : undefined;
      const visit = addVisit(d, id, { ...(placeId ? { placeId } : {}), ...(time ? { time } : {}), note: stop.note }, me);
      visitOf.set(stop.key, visit.id);
    }
  }

  // 2. 照片：新放进来的加上，挪过的、调过顺序的按新位置放好。没动过的一站不碰，另一个人新加的照片留在原处。
  for (const stop of cur.stops) {
    const vid = visitOf.get(stop.key);
    if (!vid) continue;
    const o = origStop.get(stop.key);
    const reordered = !o || o.visitId !== vid || !sameJson(stop.items.map((x) => x.key), o.items.map((x) => x.key));
    let at = 0;
    for (const item of stop.items) {
      if ('photo' in item) {
        const m = addMedia(d, { ...item.photo.media, visitId: vid }, me);
        moveMedia(d, m.id, vid, at, me);
        at++;
      } else if (d.media[item.mediaId]) {
        if (reordered || d.media[item.mediaId]!.visitId !== vid) moveMedia(d, item.mediaId, vid, at, me);
        at++;
      }
    }
  }

  // 3. 拿掉的照片、删掉的到访（照片已经先挪出去了）。
  const kept = new Set(cur.stops.flatMap((x) => x.items.map((i) => ('mediaId' in i ? i.mediaId : ''))));
  for (const o of orig.stops) for (const item of o.items) if ('mediaId' in item && !kept.has(item.mediaId)) deleteMedia(d, item.mediaId, me);
  for (const o of orig.stops) {
    if (o.visitId && !cur.stops.some((x) => x.key === o.key) && d.visits[o.visitId]?.experienceId === id) deleteVisit(d, o.visitId, me);
  }

  // 4. 到访的先后：只在人调整过时才写。
  if (!sameJson(cur.stops.map((x) => x.key), orig.stops.map((x) => x.key))) {
    cur.stops.forEach((stop, i) => {
      const vid = visitOf.get(stop.key);
      if (vid) moveVisit(d, vid, i, me);
    });
  }

  // 5. 封面。
  if (cur.cover !== orig.cover) {
    const media = cur.cover ? d.media[cur.cover] : undefined;
    if (media && d.visits[media.visitId]?.experienceId === id) updateExperience(d, id, { coverMediaId: media.id }, me);
    else if (!cur.cover && d.experiences[id]!.coverMediaId === orig.cover) updateExperience(d, id, { coverMediaId: undefined }, me);
  }

  // 6. 拍摄时间。
  for (const [mediaId, edit] of Object.entries(cur.times)) {
    if (sameJson(edit, orig.times[mediaId]) || !d.media[mediaId]) continue;
    if (edit === 'restore') {
      if (d.media[mediaId]!.takenAtFile) restoreTakenAtFile(d, mediaId, me);
    } else {
      updateMedia(d, mediaId, { takenAt: edit.takenAt ?? undefined }, me);
    }
  }

  if (opts.wishId && d.wishes[opts.wishId]) fulfilWish(d, opts.wishId, id, me);
}

/** 编辑中的一张照片现在的拍摄时间（考虑还没收好的修改）。 */
export function editedTakenAt(media: Media, edit: MediaTimeEdit | undefined): FuzzyDate | undefined {
  if (!edit) return media.takenAt;
  if (edit === 'restore') return media.takenAtFile ?? media.takenAt;
  return edit.takenAt ?? undefined;
}

/** 删掉一站会跟着没的：照片（库里的 id）和写在这一站的话。 */
export interface StopLoss {
  media: ID[];
  voices: ID[];
}

function keptMedia(stops: readonly EditStop[]): Set<ID> {
  return new Set(stops.flatMap((x) => x.items.flatMap((i) => ('mediaId' in i ? [i.mediaId] : []))));
}

/**
 * 删掉这次到访会连带删掉的（和 deleteVisit 的范围一致）：库里现在挂在它上面、又不在留下的那几站里的照片，
 * 以及写在这一站的话（两个人的都算）。编辑器里看不到写在某一站的话，另一个人刚放进来的照片也可能还没显示。
 */
export function visitLoss(index: AtlasIndex, visitId: ID, remaining: readonly EditStop[]): StopLoss {
  const kept = keptMedia(remaining);
  return {
    media: Object.values(index.media).filter((m) => m.visitId === visitId && !kept.has(m.id)).map((m) => m.id),
    voices: voicesOf(index, { kind: 'visit', id: visitId }).map((v) => v.id),
  };
}

/**
 * 收好时会跟着删掉、人却没在确认里看到过的：删掉的那几站上，打开修改时还没有的照片，和写在那几站的话。
 * agreed 是人在「删掉这一站？」里已经同意过的。stops 是有这些东西的站（orig 里的 key）。
 */
export function unseenLoss(index: AtlasIndex, s: EditSession, agreed: ReadonlySet<ID>): StopLoss & { stops: string[] } {
  const known = keptMedia(s.orig.stops);
  const out: StopLoss & { stops: string[] } = { media: [], voices: [], stops: [] };
  for (const o of s.orig.stops) {
    if (!o.visitId || s.cur.stops.some((x) => x.key === o.key) || index.visits[o.visitId]?.experienceId !== s.cur.exp) continue;
    const loss = visitLoss(index, o.visitId, s.cur.stops);
    const media = loss.media.filter((id) => !known.has(id) && !agreed.has(id));
    const voices = loss.voices.filter((id) => !agreed.has(id));
    if (!media.length && !voices.length) continue;
    out.media.push(...media);
    out.voices.push(...voices);
    out.stops.push(o.key);
  }
  return out;
}
