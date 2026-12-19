/**
 * 页面与外壳之间的约定：页面把自己的标题、「…」菜单放进信纸抽屉的头部。
 *
 * 用 portal 而不是把 ReactNode 存进外壳的 state：菜单里的回调永远是页面最新的闭包，
 * 也不会因为「页面设置 state → 外壳重渲染 → 页面再设置」而循环。
 *
 *   <PageTitle>{experience.title}</PageTitle>
 *   <PageActions><OverflowMenu items={…} /></PageActions>
 *
 * 外壳（Shell）负责提供 ChromeSlots：抽屉头部里两个空的 DOM 节点。全屏页面（写一段、年度小册、查看器）
 * 没有抽屉头部，此时这两个组件什么也不渲染，页面应自己画标题。
 *
 * 页面也可以用 useMapFocus 告诉背后的大地图「这一页讲的是哪几个地方」：外壳据此框选、高亮、画连线。
 * 只在 focus 的内容变化时框选一次，数据同步、改字不会把地图拉回去。
 */
import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { MapLink } from '@/map/types';

export interface MapFocus {
  /** 这一页讲到的地点 id；有坐标的会被框进视野（让开抽屉）。 */
  placeIds?: readonly string[];
  /** 这段经历的先后连线（stories.experienceLinks 的结果）。style 不是 confirmed 时页面要写明「先后顺序，不是走过的路」。 */
  links?: readonly MapLink[];
  /** 需要高亮的地点 id，其余邮票变淡。缺省 = placeIds。 */
  highlight?: readonly string[];
}

export interface ChromeSlots {
  /** 抽屉头部标题位置；null = 当前没有抽屉头部。 */
  title: HTMLElement | null;
  /** 抽屉头部右侧操作位置。 */
  actions: HTMLElement | null;
  /** 页面接管标题时调用，返回释放函数；外壳据此隐藏路由表里的默认标题。 */
  claimTitle(): () => void;
  /** 由 useMapFocus 调用；null = 不再聚焦。 */
  setMapFocus(focus: MapFocus | null): void;
}

export const ChromeContext = createContext<ChromeSlots>({
  title: null,
  actions: null,
  claimTitle: () => () => {},
  setMapFocus: () => {},
});

/** 抽屉头部的标题（文楷）。页面内容里就不要再重复同一个标题。 */
export function PageTitle({ children }: { children: ReactNode }) {
  const slots = useContext(ChromeContext);
  const { claimTitle } = slots;
  useEffect(() => claimTitle(), [claimTitle]);
  return slots.title ? createPortal(children, slots.title) : null;
}

/** 抽屉头部右侧的操作，通常是一个 OverflowMenu（「…」）。 */
export function PageActions({ children }: { children: ReactNode }) {
  const slots = useContext(ChromeContext);
  return slots.actions ? createPortal(children, slots.actions) : null;
}

/** 当前页面是否在抽屉里（全屏页面返回 false），页面可据此决定是否自己画标题。 */
export function useInSheet(): boolean {
  return useContext(ChromeContext).title !== null;
}

/**
 * 让背后的大地图聚焦到这一页讲的地点。传 null 或卸载时恢复。
 * 只比较内容：每次渲染新建的对象不会反复触发框选。
 */
export function useMapFocus(focus: MapFocus | null): void {
  const { setMapFocus } = useContext(ChromeContext);
  const key = focus && (focus.placeIds?.length || focus.links?.length) ? JSON.stringify(focus) : '';
  useEffect(() => {
    if (!key) return;
    setMapFocus(JSON.parse(key) as MapFocus);
    return () => setMapFocus(null);
  }, [key, setMapFocus]);
}
