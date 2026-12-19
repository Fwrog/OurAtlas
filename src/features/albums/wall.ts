/**
 * 照片墙与相册的纯计算：按年月分组后再切成小段（分段渲染，几千张也不一次排版），
 * 相册封面、设为封面、相册里的照片在哪些地方。
 */
import type { MediaTimelineGroup } from '@/model/stories';
import type { Album, AtlasIndex, ID, Media } from '@/model/types';

/** 一段最多排多少张：一段一个拼贴，滚到附近才往下摆。 */
export const SLICE_SIZE = 48;

export interface WallSlice {
  key: string;
  media: Media[];
}

export interface WallGroup {
  /** 'unknown' 或 '<年>-<月，0 表示月份不详>'。 */
  key: string;
  /** 「2021 年 5 月」「2021 年（月份不详）」「时间待补」。 */
  label: string;
  year?: number;
  media: Media[];
  slices: WallSlice[];
}

export function groupKey(group: Pick<MediaTimelineGroup, 'year' | 'month'>): string {
  return group.year === undefined ? 'unknown' : `${group.year}-${group.month ?? 0}`;
}

/** mediaTimeline 的结果切成小段。顺序不变：从新到旧，时间待补在最后。 */
export function wallGroups(groups: readonly MediaTimelineGroup[], size = SLICE_SIZE): WallGroup[] {
  return groups.map((group) => {
    const key = groupKey(group);
    const slices: WallSlice[] = [];
    for (let i = 0; i < group.media.length; i += size) slices.push({ key: `${key}:${i / size}`, media: group.media.slice(i, i + size) });
    const out: WallGroup = { key, label: group.label, media: group.media, slices };
    if (group.year !== undefined) out.year = group.year;
    return out;
  });
}

/** 摆到第 groupIndex 组（含）一共要摆几段。 */
export function slicesThrough(groups: readonly WallGroup[], groupIndex: number): number {
  let n = 0;
  for (let i = 0; i <= groupIndex && i < groups.length; i++) n += groups[i]!.slices.length;
  return n;
}

/** 照片墙上有照片的年份（给日期轮），以及有没有时间待补的。 */
export function wallYears(groups: readonly WallGroup[]): { years: number[]; unknown: boolean } {
  const years = new Set<number>();
  let unknown = false;
  for (const g of groups) {
    if (g.year === undefined) unknown = true;
    else years.add(g.year);
  }
  return { years: [...years].sort((a, b) => a - b), unknown };
}

/** 相册里还在的照片，按相册的顺序。 */
export function albumMedia(index: AtlasIndex, album: Album): Media[] {
  const out: Media[] = [];
  for (const id of album.mediaIds) {
    const m = index.media[id];
    if (m) out.push(m);
  }
  return out;
}

/** 相册封面：相册里排第一张的照片（「设为封面」就是把它挪到最前面）。 */
export function albumCover(index: AtlasIndex, album: Album): Media | undefined {
  for (const id of album.mediaIds) {
    const m = index.media[id];
    if (m) return m;
  }
  return undefined;
}

/** 设为封面：挪到最前，其余顺序不变。不在相册里的不动。 */
export function withCover(ids: readonly ID[], coverId: ID): ID[] {
  if (!ids.includes(coverId)) return [...ids];
  return [coverId, ...ids.filter((id) => id !== coverId)];
}

/** 相册里的照片拍在哪些地方（给背后的大地图框选）。 */
export function albumPlaceIds(index: AtlasIndex, album: Album): ID[] {
  const out = new Set<ID>();
  for (const m of albumMedia(index, album)) {
    const placeId = index.visits[m.visitId]?.placeId;
    if (placeId !== undefined && index.places[placeId]) out.add(placeId);
  }
  return [...out];
}
