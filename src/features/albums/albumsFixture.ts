/**
 * 相册测试用的小库：四张照片，按照片墙的先后是 日落、贝壳（2023 年 8 月）、路口（2021 年 4 月）、旧照（时间待补）。
 * 只给本目录的测试用。
 */
import { addMedia, addVisit, createAlbum, createExperience, createPlace } from '@/model/ops';
import { emptyIndex, type AtlasIndex, type ID } from '@/model/types';

export const FIXTURE_NOW = '2026-12-19T08:00:00.000Z';

export interface AlbumFixture {
  index: AtlasIndex;
  /** 照片 id，按照片墙上的先后。 */
  sunset: ID;
  shell: ID;
  corner: ID;
  old: ID;
  seaId: ID;
  albumId: ID;
}

export function albumFixture(albumPhotos: (keys: Omit<AlbumFixture, 'index' | 'albumId' | 'seaId'>) => ID[] = (k) => [k.corner]): AlbumFixture {
  const d = emptyIndex(FIXTURE_NOW, ['山茶', '白鸽']);
  const sea = createPlace(d, { name: '海边', kind: 'spot' });
  let n = 0;
  const photo = (date: string | undefined, caption: string, placeId?: ID): ID => {
    const e = createExperience(d, date ? { title: caption, time: { start: { value: date } } } : { title: caption });
    const visit = addVisit(d, e.id, placeId ? { placeId } : {});
    n += 1;
    return addMedia(d, {
      visitId: visit.id,
      kind: 'image',
      width: 4,
      height: 3,
      caption,
      takenAtSource: 'unknown',
      variants: { thumb: { id: `t${n}`, size: 1, mime: 'image/jpeg' }, view: { id: `v${n}`, size: 1, mime: 'image/jpeg' } },
    }).id;
  };
  const keys = {
    sunset: photo('2023-08-20', '海边日落', sea.id),
    shell: photo('2023-08-15', '捡到的贝壳', sea.id),
    corner: photo('2021-04-02', '第一次见面的路口'),
    old: photo(undefined, '没写时间的旧照'),
  };
  const album = createAlbum(d, { title: '一起看过的海', mediaIds: albumPhotos(keys) }, 'a');
  return { index: d, ...keys, seaId: sea.id, albumId: album.id };
}
