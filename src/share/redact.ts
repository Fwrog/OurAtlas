import { randomHex, randomId } from '@/crypto';
import { compareIso, nowIso } from '@/model/clock';
import { truncateFuzzyDate, truncateFuzzyTime } from '@/model/fuzzyDate';
import { minDisclosure, snapToGrid } from '@/model/geo';
import { experienceTime, visitTime, voicesOf } from '@/model/queries';
import type {
  AreaLabel, AtlasIndex, BlobRef, FuzzyDate, FuzzyTime, Media, Place, Share,
  SharedExperience, SharedMedia, SharedPlace, SharedVisit, ShareManifest,
} from '@/model/types';

export interface SharePlan {
  manifest: ShareManifest;
  // 仅在创建者的内存中使用。包里只写 manifest，不写来源引用。
  blobs: { blobId: string; source: BlobRef; kind: 'image-thumb' | 'image-view' | 'video' | 'poster' }[];
}

export function assertActive(share: Share) {
  if (share.revokedAt) throw new Error('这份分享已经撤销了。');
  if (share.expiresAt !== undefined && compareIso(share.expiresAt, nowIso()) <= 0) {
    throw new Error('这份分享已经过期，请重新选择有效期。');
  }
}

const grid = { region: 1.5, city: 0.25, district: 0.02 };

function disclosePlace(place: Place | undefined, options: Share['options']): SharedPlace | undefined {
  if (!place) return;
  let level = minDisclosure(options.location, place.shareCap ?? 'city');
  const geo = place.geo;
  // 分享没有街道这一档，向更粗的街区取整。
  if (geo) level = minDisclosure(level, geo.precision === 'street' ? 'district' : geo.precision);
  if (level === 'hidden') return;
  const out: SharedPlace = { level };
  if (options.showPlaceNames) {
    out.name = level === 'exact' && place.officialName && place.officialName !== place.name
      ? `${place.name}（${place.officialName}）` : place.name;
  }
  if (place.area) {
    const area: AreaLabel = {};
    for (const key of ['country', 'region', 'city', 'district'] as const) {
      if (place.area[key]) area[key] = place.area[key];
      if (key === level) break;
    }
    if (Object.keys(area).length) out.area = area;
  }
  if (geo && level !== 'country') {
    const { lat, lng } = geo.point;
    out.point = level === 'exact' ? { lat, lng } : snapToGrid(geo.point, grid[level]);
  }
  return out;
}

/** 从白名单构造全新清单；不要展开私密记录再尝试删除敏感字段。 */
export function planShare(index: AtlasIndex, share: Share): SharePlan {
  assertActive(share);
  const { items, options } = share;
  const blobs: SharePlan['blobs'] = [];
  const included = new Set<string>();

  function blob(source: BlobRef, kind: SharePlan['blobs'][number]['kind']) {
    const blobId = randomHex();
    blobs.push({ blobId, source, kind });
    return blobId;
  }

  function time(value?: FuzzyTime) {
    const result = truncateFuzzyTime(value, options.date);
    if (!options.includeText) {
      if (result?.start) delete result.start.note;
      if (result?.end) delete result.end.note;
    }
    return result;
  }

  function takenAt(value: FuzzyDate) {
    const result = truncateFuzzyDate(value, options.date);
    if (result && !options.includeText) delete result.note;
    return result;
  }

  function media(m: Media): SharedMedia {
    included.add(m.id);
    const video = m.kind === 'video';
    return {
      id: randomId(), kind: m.kind, width: m.width, height: m.height,
      durationS: video ? m.durationS : undefined,
      caption: options.includeCaptions ? m.caption : undefined,
      takenAt: m.takenAt && takenAt(m.takenAt),
      thumb: blob(m.variants.thumb, 'image-thumb'),
      view: blob(m.variants.view, video ? 'video' : 'image-view'),
      poster: video && m.variants.poster ? blob(m.variants.poster, 'poster') : undefined,
      mime: video ? 'video/mp4' : 'image/jpeg',
    };
  }

  const experiences: SharedExperience[] = [];
  for (const id of new Set(items.experienceIds)) {
    const experience = index.experiences[id];
    if (!experience) continue;
    const visits: SharedVisit[] = [];
    for (const visitId of experience.visitIds) {
      const visit = index.visits[visitId];
      if (!visit || visit.experienceId !== id) continue;
      const note = options.includeText
        ? [visit.note, ...voicesOf(index, { kind: 'visit', id: visitId }).map(v => v.text)].filter(Boolean).join('\n\n')
        : undefined;
      visits.push({
        place: disclosePlace(visit.placeId ? index.places[visit.placeId] : undefined, options),
        time: time(visitTime(index, visit)),
        title: options.includeText ? visit.title : undefined,
        note: note || undefined,
        media: visit.mediaIds.map(mid => index.media[mid]).filter(m => m?.visitId === visitId).map(media),
      });
    }
    experiences.push({
      title: options.includeText ? experience.title : '一段回忆',
      time: time(experienceTime(index, experience)),
      voices: options.includeText
        ? voicesOf(index, { kind: 'experience', id }).map(v => ({ author: '', text: v.text })) : [],
      visits, orderConfirmed: experience.orderConfirmed,
    });
  }

  const loose: ShareManifest['loose'] = [];
  const selected = new Set([...items.albumIds.flatMap(id => index.albums[id]?.mediaIds ?? []), ...items.mediaIds]);
  for (const id of selected) {
    const m = index.media[id];
    if (!m || included.has(id)) continue;
    const placeId = index.visits[m.visitId]?.placeId;
    loose.push({ place: disclosePlace(placeId ? index.places[placeId] : undefined, options), media: media(m) });
  }
  const manifest: ShareManifest = {
    schema: 1, title: share.title, message: share.message, createdAt: nowIso(),
    expiresAt: share.expiresAt, experiences, loose,
  };
  return { manifest, blobs };
}
