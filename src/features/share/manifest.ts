/**
 * 读分享包（ShareManifest）用的纯函数：访客页、首页陈列、发出前的预览共用。
 * 只读包里本来就有的字段：地名是生成分享时按披露级别写好的文字，这里绝不反查。
 */
import { compareFuzzyTime } from '@/model/fuzzyDate';
import type { FuzzyDate, FuzzyTime, SharedExperience, SharedMedia, SharedPlace, ShareManifest } from '@/model/types';

/**
 * 地点的文字：两个人的称呼（选了带出时）加上截断过的行政区。
 * 行政区从大到小写；有省市时不再写国家。隐藏的地点返回空串。
 */
export function sharedPlaceText(place?: SharedPlace): string {
  if (!place || place.level === 'hidden') return '';
  const { country, region, city, district } = place.area ?? {};
  const parts = [...new Set([region, city, district].filter((x): x is string => !!x?.trim()).map((x) => x.trim()))];
  if (!parts.length && country?.trim()) parts.push(country.trim());
  const area = parts.join(' ');
  const name = place.name?.trim();
  if (name && area && !area.includes(name)) return `${name}，${area}`;
  return name || area;
}

/** 一段回忆里的全部照片，按到访的记录顺序。 */
export function mediaOfShared(story: SharedExperience): SharedMedia[] {
  return story.visits.flatMap((v) => v.media);
}

/** 整份分享里的全部照片：先是各段回忆，再是零散的照片。顺序与访客页一致。 */
export function allSharedMedia(manifest: ShareManifest, stories = sortedStories(manifest)): SharedMedia[] {
  return [...stories.flatMap(mediaOfShared), ...manifest.loose.map((l) => l.media)];
}

/** 时间早的在前，时间待补的排最后；时间相同时保持分享者挑选的顺序。 */
export function sortedStories(manifest: ShareManifest): SharedExperience[] {
  return manifest.experiences
    .map((story, i) => ({ story, i }))
    .sort((a, b) => compareFuzzyTime(a.story.time, b.story.time) || a.i - b.i)
    .map((x) => x.story);
}

/** 一段回忆的时间：整段的时间，没有就用第一次有时间的到访。 */
export function storyTime(story: SharedExperience): FuzzyTime | undefined {
  if (story.time?.start || story.time?.end) return story.time;
  return story.visits.find((v) => v.time?.start || v.time?.end)?.time;
}

/** 首页陈列用的封面：第一张照片或视频（视频的 thumb 也是一张小图）。 */
export function manifestCover(manifest: ShareManifest): SharedMedia | undefined {
  return allSharedMedia(manifest)[0];
}

/** 邮戳上的日期：最早一段回忆的开始，没有就用第一张有拍摄时间的照片。 */
export function manifestDate(manifest: ShareManifest): FuzzyDate | undefined {
  for (const story of sortedStories(manifest)) {
    const t = storyTime(story);
    if (t?.start ?? t?.end) return t.start ?? t.end;
  }
  return allSharedMedia(manifest).find((m) => m.takenAt)?.takenAt;
}

/** 小图：照片和视频都有 thumb，打包时一律重新压成 JPEG。 */
export function sharedThumb(media: SharedMedia): { id: string; mime: string } {
  return { id: media.thumb, mime: 'image/jpeg' };
}

/** 有坐标的地点（地图用），去掉重复的格点。 */
export function sharedPoints(manifest: ShareManifest): SharedPlace[] {
  const places = [
    ...manifest.experiences.flatMap((e) => e.visits.map((v) => v.place)),
    ...manifest.loose.map((l) => l.place),
  ];
  const seen = new Set<string>();
  const out: SharedPlace[] = [];
  for (const p of places) {
    if (!p?.point || p.level === 'hidden') continue;
    const key = `${p.point.lat.toFixed(5)},${p.point.lng.toFixed(5)},${p.level}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}
