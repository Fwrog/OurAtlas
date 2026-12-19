/**
 * 回忆区几页共用的小工具：边写边存、前后翻页的顺序、存好了没有的说法、删除时还在哪些分享里。
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { compareIso } from '@/model/clock';
import { compareFuzzyTime } from '@/model/fuzzyDate';
import { experienceTime } from '@/model/queries';
import type { AtlasIndex, Experience, ID, Share } from '@/model/types';
import type { SyncState } from '@/state/types';

export type AutosaveState = 'idle' | 'waiting' | 'saved' | 'failed';

/**
 * 边写边存：停笔 delay 毫秒后存一次；失焦（调用 flush）和离开页面时立刻存，不丢最后几个字。
 * save 抛错时状态是 failed，error 是可以直接给人看的说明（ops 的 ModelError 都是人话）。
 */
export function useAutosave(save: (value: string) => void, delay = 700) {
  const saveRef = useRef(save);
  useLayoutEffect(() => {
    saveRef.current = save;
  });
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [state, setState] = useState<AutosaveState>('idle');
  const [error, setError] = useState<string>();

  /** 立刻存掉还没存的字。返回 true = 存好了，false = 没存成，null = 本来就没有要存的。 */
  const flush = useCallback((): boolean | null => {
    clearTimeout(timer.current);
    const value = pending.current;
    if (value === null) return null;
    pending.current = null;
    try {
      saveRef.current(value);
      setState('saved');
      setError(undefined);
      return true;
    } catch (e) {
      setState('failed');
      setError(e instanceof Error ? e.message : String(e));
      return false;
    }
  }, []);

  const schedule = useCallback(
    (value: string) => {
      pending.current = value;
      setState('waiting');
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, delay);
    },
    [delay, flush],
  );

  // 卸载时把还没存的存掉：点了别的链接、关掉查看器都不该丢字。
  useEffect(() => () => void flush(), [flush]);

  const hasPending = useCallback(() => pending.current !== null, []);
  return { schedule, flush, state, error, hasPending };
}

/**
 * 存下之后那一行小字。刚存进这台设备时还没寄到仓库，不说「已收好」，免得人以为另一台设备也看得到了。
 */
export function savedText(status: SyncState['status']): string {
  switch (status) {
    case 'idle':
      return '已收好';
    case 'syncing':
      return '正在寄往仓库';
    case 'readonly':
      return '收在这台设备上';
    default:
      return '先收在这台设备上，连上网会自动寄出';
  }
}

const orderCache = new WeakMap<object, ID[]>();

/** 全部回忆按时间排好的 id（时间待补的在最后，按写下的先后）。 */
export function storyOrder(index: AtlasIndex): ID[] {
  const build = () =>
    Object.values(index.experiences)
      .map((e) => ({ e, t: experienceTime(index, e) }))
      .sort(
        (a, b) =>
          compareFuzzyTime(a.t, b.t) ||
          compareIso(a.e.createdAt, b.e.createdAt) ||
          (a.e.id < b.e.id ? -1 : a.e.id > b.e.id ? 1 : 0),
      )
      .map((x) => x.e.id);
  // 冻结的快照不会再变，按对象缓存；测试里直接改的对象每次现算。
  if (!Object.isFrozen(index)) return build();
  let ids = orderCache.get(index);
  if (!ids) {
    ids = build();
    orderCache.set(index, ids);
  }
  return ids;
}

/** 按时间的上一段、下一段。 */
export function storyNeighbors(index: AtlasIndex, id: ID): { prev?: Experience; next?: Experience } {
  const ids = storyOrder(index);
  const i = ids.indexOf(id);
  if (i < 0) return {};
  const prev = i > 0 ? index.experiences[ids[i - 1]!] : undefined;
  const next = i < ids.length - 1 ? index.experiences[ids[i + 1]!] : undefined;
  return { ...(prev ? { prev } : {}), ...(next ? { next } : {}) };
}

/** 没有标题时的称呼（与 StoryCard 一致）。 */
export function storyTitle(experience: Pick<Experience, 'title'> | undefined): string {
  return experience?.title?.trim() || '没有名字的回忆';
}

/**
 * 还没收回、又带出了这些回忆或照片的分享：分享里有这段回忆，或者有这张照片，或者分享的相册里有这张照片。
 * 分享包是寄出时做好的一份副本，库里删掉不会改动它，要到「分享」里收回。
 */
export function sharesHolding(
  index: AtlasIndex,
  target: { experienceIds?: readonly ID[]; mediaIds?: readonly ID[] },
): Share[] {
  const experiences = new Set(target.experienceIds ?? []);
  const media = new Set(target.mediaIds ?? []);
  return Object.values(index.shares).filter((share) => {
    if (share.revokedAt) return false;
    const { experienceIds, albumIds, mediaIds } = share.items;
    return (
      experienceIds.some((id) => experiences.has(id)) ||
      mediaIds.some((id) => media.has(id)) ||
      albumIds.some((id) => index.albums[id]?.mediaIds.some((m) => media.has(m)))
    );
  });
}

/** 删除说明里关于分享的那一句；没有分享就是空串。 */
export function sharedNote(shares: readonly Share[]): string {
  const n = shares.length;
  if (!n) return '';
  const home = shares.filter((share) => share.audience === 'home').length;
  const where = !home ? '' : home < n ? `，其中 ${home} 个还放在公开首页上` : n === 1 ? '，还放在公开首页上' : '，都放在公开首页上';
  return `有 ${n} 个分享链接里有它${where}，删掉后不会自动收回，要到「分享」里收回。`;
}
