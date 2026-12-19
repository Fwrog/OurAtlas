import { useSyncExternalStore } from 'react';

/**
 * 断点（与 src/styles/tokens.css 头部的注释一致）：
 *   < 768px 手机、768–1099px 平板、≥ 1100px 桌面。
 */
export const BREAKPOINTS = { tablet: 768, desktop: 1100 } as const;

export const PHONE_QUERY = '(max-width: 767px)';
export const TABLET_QUERY = '(min-width: 768px) and (max-width: 1099px)';
export const DESKTOP_QUERY = '(min-width: 1100px)';
/** 横屏的手机：高度太矮，抽屉改到右侧，不再从底部升起。 */
export const SHORT_LANDSCAPE_QUERY = '(orientation: landscape) and (max-height: 499px)';
/** 有悬停能力的指针（鼠标、触控板）。悬停效果只写给它。 */
export const HOVER_QUERY = '(hover: hover)';
/** 旧名，等同 PHONE_QUERY。 */
export const MOBILE_QUERY = PHONE_QUERY;
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/**
 * 订阅一个媒体查询。服务端或不支持 matchMedia 的环境返回 fallback（默认 false）。
 */
export function useMediaQuery(query: string, fallback = false): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
      const mql = window.matchMedia(query);
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    },
    () => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return fallback;
      return window.matchMedia(query).matches;
    },
    () => fallback,
  );
}

/** 是否是手机宽度（< 768px）。 */
export function useIsMobile(): boolean {
  return useMediaQuery(PHONE_QUERY);
}

/** 抽屉、明信片浮层是否该按手机的方式从底部升起（手机竖屏；横屏的矮屏除外）。 */
export function useIsPhoneLayout(): boolean {
  const phone = useMediaQuery(PHONE_QUERY);
  const short = useMediaQuery(SHORT_LANDSCAPE_QUERY);
  return phone && !short;
}

/** 使用者是否要求减少动态效果。 */
export function usePrefersReducedMotion(): boolean {
  return useMediaQuery(REDUCED_MOTION_QUERY);
}

/**
 * 低端设备（4 核以下且内存 2GB 以下）：3D 翻转、成批落下的动画也按「减少动态效果」处理。
 * deviceMemory 只有部分浏览器提供，读不到时不算低端。
 */
export function isLowEndDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const cores = navigator.hardwareConcurrency;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return typeof cores === 'number' && cores > 0 && cores <= 4 && typeof memory === 'number' && memory <= 2;
}

/** 该不该省掉装饰性的动画：使用者要求减少动态效果，或者设备太吃力。跟手拖动不受影响。 */
export function useReducedMotion(): boolean {
  return usePrefersReducedMotion() || isLowEndDevice();
}
