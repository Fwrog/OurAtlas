/**
 * 回忆区测试用的小库：用 ops 一条条写进去，和真实数据走同一条路。只给 *.test.ts(x) 用。
 */
import { addMedia, addVisit, createExperience, createPlace } from '@/model/ops';
import { emptyIndex } from '@/model/types';
import type { AtlasIndex, FuzzyTime, Media } from '@/model/types';

export function library(): AtlasIndex {
  return emptyIndex('2026-01-01T00:00:00.000Z', ['小山', '小河']);
}

let blobSeq = 0;
function ref(mime = 'image/webp') {
  blobSeq += 1;
  return { id: blobSeq.toString(16).padStart(32, '0'), size: 10, mime };
}

export function photo(d: AtlasIndex, visitId: string, extra: Partial<Media> = {}): Media {
  return addMedia(d, {
    kind: 'image',
    visitId,
    takenAtSource: 'unknown',
    width: 4000,
    height: 3000,
    variants: { thumb: ref(), view: ref() },
    ...extra,
  }, 'a');
}

/** 一段回忆：一次到访，可选地点、照片张数。返回经历、到访和照片。 */
export function story(
  d: AtlasIndex,
  opts: { title?: string; time?: FuzzyTime; place?: string; photos?: number; visitTime?: FuzzyTime } = {},
) {
  const experience = createExperience(d, { title: opts.title ?? '', ...(opts.time ? { time: opts.time } : {}) }, 'a');
  const placeId = opts.place ? createPlace(d, { name: opts.place, kind: 'spot' }, 'a').id : undefined;
  const visit = addVisit(d, experience.id, {
    ...(placeId ? { placeId } : {}),
    ...(opts.visitTime ? { time: opts.visitTime } : {}),
  }, 'a');
  const media = Array.from({ length: opts.photos ?? 0 }, () => photo(d, visit.id));
  return { experience: d.experiences[experience.id]!, visit: d.visits[visit.id]!, media, placeId };
}

export const day = (value: string): FuzzyTime => ({ start: { value } });
