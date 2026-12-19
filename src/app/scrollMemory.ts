/**
 * 信纸抽屉的滚动位置：按 location.pathname 记住。返回（POP）时恢复，进入新页面回到顶部。
 * 页面本身不处理整页滚动恢复；抽屉不再随换页重建，所以这件事由外壳统一做。
 */
import { useEffect, useLayoutEffect, useRef } from 'react';

/** 记多少条路径就够了：再早的页面回去时从顶部开始也不要紧。 */
const LIMIT = 60;
/** 人自己动了，就不再替他往回滚。 */
const USER_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

export class ScrollMemory {
  private positions = new Map<string, number>();

  save(path: string, top: number): void {
    this.positions.delete(path);
    this.positions.set(path, Math.max(0, top));
    if (this.positions.size > LIMIT) {
      const oldest = this.positions.keys().next().value;
      if (oldest !== undefined) this.positions.delete(oldest);
    }
  }

  /** 进入某条路径时该滚到哪里：返回时用记下的位置，新进入的页面从顶部开始。 */
  targetFor(path: string, returning: boolean): number {
    if (returning) return this.positions.get(path) ?? 0;
    this.positions.delete(path);
    return 0;
  }
}

/**
 * 滚到 target。内容还没长够（图片占位、分批渲染的列表）时，内容长高一次就再试一次，
 * 直到够了、超过 timeoutMs、或者人自己开始滚动。返回取消函数。
 */
export function applyScroll(el: HTMLElement, target: number, timeoutMs = 1500): () => void {
  el.scrollTop = target;
  if (target <= 0 || Math.abs(el.scrollTop - target) <= 1) return () => {};
  let done = false;
  let observer: ResizeObserver | null = null;
  const stop = () => {
    if (done) return;
    done = true;
    observer?.disconnect();
    clearTimeout(timer);
    for (const type of USER_EVENTS) el.removeEventListener(type, stop);
  };
  const retry = () => {
    el.scrollTop = target;
    if (Math.abs(el.scrollTop - target) <= 1) stop();
  };
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(retry);
    for (const child of Array.from(el.children)) observer.observe(child);
  }
  const timer = setTimeout(stop, timeoutMs);
  for (const type of USER_EVENTS) el.addEventListener(type, stop, { passive: true });
  return stop;
}

/**
 * 把抽屉的滚动区接上滚动记忆。el 是 Sheet 的 scrollRef 指向的元素（抽屉重新挂载时会换）；
 * returning = 这次换页是不是「返回」（navigationType === 'POP'）。
 */
export function useScrollMemory(el: HTMLElement | null, pathname: string, returning: boolean, memory: ScrollMemory): void {
  const current = useRef(pathname);

  useLayoutEffect(() => {
    current.current = pathname;
    if (!el) return;
    return applyScroll(el, memory.targetFor(pathname, returning));
    // 只在换页（或抽屉换了一个新的滚动区）时执行；returning 跟着同一次导航变化。
  }, [el, pathname, memory]);

  useEffect(() => {
    if (!el) return;
    const onScroll = () => memory.save(current.current, el.scrollTop);
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [el, memory]);
}
