/**
 * 分享区测试用的小库（只给本目录的 *.test.ts(x) 用，不进页面代码）：
 * 西湖一段（湖边的长椅可精确分享、我们家隐去位置，两个人都写了话、有重要时刻），
 * 海边一段（小岛最多写到省份），以及只装了一张海边照片的相册「夏天」。
 */
import { randomId } from '@/crypto';
import { addMedia, addVisit, createAlbum, createExperience, createPlace, upsertVoice } from '@/model/ops';
import type { MediaInput } from '@/model/ops';
import { emptyIndex } from '@/model/types';
import type { AtlasIndex, ID } from '@/model/types';

export const NOW = '2026-12-19T08:00:00.000Z';

export function photo(d: AtlasIndex, visitId: ID, extra: Partial<MediaInput> = {}) {
  return addMedia(d, {
    visitId,
    kind: 'image',
    width: 1200,
    height: 800,
    takenAtSource: 'exif',
    takenAt: { value: '2023-05-20T18:30' },
    variants: {
      thumb: { id: randomId(), size: 1, mime: 'image/jpeg' },
      view: { id: randomId(), size: 1, mime: 'image/jpeg' },
      orig: { id: randomId(), size: 1, mime: 'image/jpeg' },
    },
    originalGeo: { lat: 30.25, lng: 120.15 },
    fileName: 'IMG_0001.JPG',
    ...extra,
  });
}

export function library() {
  const d = emptyIndex(NOW, ['阿青', '小舟']);
  const lake = createPlace(d, {
    name: '湖边的长椅',
    area: { country: '中国', region: '浙江省', city: '杭州市', district: '西湖区' },
    geo: { point: { lat: 30.2591, lng: 120.1301 }, precision: 'exact', source: 'map' },
    shareCap: 'exact',
  });
  const home = createPlace(d, {
    name: '我们家',
    area: { country: '中国', region: '浙江省', city: '杭州市' },
    geo: { point: { lat: 30.3, lng: 120.2 }, precision: 'exact', source: 'map' },
    shareCap: 'hidden',
  });
  const island = createPlace(d, {
    name: '小岛',
    area: { country: '日本', region: '冲绳县' },
    geo: { point: { lat: 26.2, lng: 127.7 }, precision: 'city', source: 'map' },
    shareCap: 'region',
  });
  const trip = createExperience(d, { title: '第一次去西湖', time: { start: { value: '2023-05-20' } }, moment: { label: '在一起' } });
  const v1 = addVisit(d, trip.id, { placeId: lake.id, note: '下雨了' });
  const v2 = addVisit(d, trip.id, { placeId: home.id });
  photo(d, v1.id, { caption: '湖面' });
  photo(d, v2.id);
  upsertVoice(d, { kind: 'experience', id: trip.id }, 'a', '那天的雨很小。');
  upsertVoice(d, { kind: 'experience', id: trip.id }, 'b', '我记得伞是蓝色的。');
  const beach = createExperience(d, { title: '海边', time: { start: { value: '2024' } } });
  const v3 = addVisit(d, beach.id, { placeId: island.id });
  const shell = photo(d, v3.id, { takenAt: { value: '2024-08' } });
  const album = createAlbum(d, { title: '夏天', mediaIds: [shell.id] });
  return { d, lake, home, island, trip, beach, album, shell };
}
