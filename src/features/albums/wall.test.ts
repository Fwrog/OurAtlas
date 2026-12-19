import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setClockForTests } from '@/model/clock';
import { mediaTimeline } from '@/model/stories';
import type { MediaTimelineGroup } from '@/model/stories';
import type { Media } from '@/model/types';
import { albumFixture, FIXTURE_NOW } from './albumsFixture';
import { albumCover, albumMedia, albumPlaceIds, groupKey, slicesThrough, wallGroups, wallYears, withCover } from './wall';

beforeEach(() => setClockForTests(() => FIXTURE_NOW));
afterEach(() => setClockForTests(null));

const fake = (n: number): Media[] => Array.from({ length: n }, (_, i) => ({ id: `m${i}` }) as Media);

describe('照片墙分段', () => {
  it('每组切成固定大小的小段，顺序不变', () => {
    const groups: MediaTimelineGroup[] = [
      { year: 2023, month: 8, label: '2023 年 8 月', media: fake(100) },
      { year: 2023, label: '2023 年（月份不详）', media: fake(3) },
      { label: '时间待补', media: fake(1) },
    ];
    const wall = wallGroups(groups, 48);
    expect(wall.map((g) => g.key)).toEqual(['2023-8', '2023-0', 'unknown']);
    expect(wall[0]!.slices.map((s) => s.media.length)).toEqual([48, 48, 4]);
    expect(wall[0]!.slices.flatMap((s) => s.media)).toEqual(groups[0]!.media);
    expect(wall[2]!.year).toBeUndefined();
    expect(slicesThrough(wall, 0)).toBe(3);
    expect(slicesThrough(wall, 2)).toBe(5);
    expect(slicesThrough(wall, 9)).toBe(5);
    expect(wallYears(wall)).toEqual({ years: [2023], unknown: true });
    expect(groupKey({ year: 2021, month: 4 })).toBe('2021-4');
  });

  it('真实的库：从新到旧，时间待补在最后', () => {
    const f = albumFixture();
    const wall = wallGroups(mediaTimeline(f.index));
    expect(wall.map((g) => g.label)).toEqual(['2023 年 8 月', '2021 年 4 月', '时间待补']);
    expect(wall.flatMap((g) => g.media.map((m) => m.id))).toEqual([f.sunset, f.shell, f.corner, f.old]);
    expect(wallYears(wall)).toEqual({ years: [2021, 2023], unknown: true });
  });
});

describe('相册', () => {
  it('封面是相册里排第一张还在的照片；设为封面就是挪到最前', () => {
    const f = albumFixture((k) => [k.shell, k.sunset, k.corner]);
    const album = f.index.albums[f.albumId]!;
    expect(albumCover(f.index, album)?.id).toBe(f.shell);
    expect(withCover(album.mediaIds, f.corner)).toEqual([f.corner, f.shell, f.sunset]);
    expect(withCover(album.mediaIds, f.shell)).toEqual(album.mediaIds);
    // 不在相册里的照片不会被塞进去。
    expect(withCover(album.mediaIds, f.old)).toEqual(album.mediaIds);

    // 封面照片在另一台设备上删掉了：下一张顶上。
    delete f.index.media[f.shell];
    expect(albumCover(f.index, album)?.id).toBe(f.sunset);
    expect(albumMedia(f.index, album).map((m) => m.id)).toEqual([f.sunset, f.corner]);
  });

  it('相册的地点：只算有地点的照片，不重复', () => {
    const f = albumFixture((k) => [k.shell, k.sunset, k.corner]);
    expect(albumPlaceIds(f.index, f.index.albums[f.albumId]!)).toEqual([f.seaId]);
  });
});
