/**
 * 浮层（对话框、信纸、菜单、看大图）共用的行为：焦点圈定与归还、Esc 的先后顺序、锁定页面滚动。
 * 这些是内部工具，不从 index.ts 导出。
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';

const FOCUSABLE = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'audio[controls]',
  'video[controls]',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]',
].join(',');

/** 容器内可以用 Tab 到达的元素，按文档顺序。 */
export function focusableWithin(root: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (const el of Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE))) {
    const tabindex = el.getAttribute('tabindex');
    if (tabindex !== null && Number(tabindex) < 0) continue;
    if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') continue;
    if (el.closest('[inert]') || el.closest('[hidden]')) continue;
    out.push(el);
  }
  return out;
}

function activeElement(): HTMLElement | null {
  const el = typeof document === 'undefined' ? null : document.activeElement;
  return el instanceof HTMLElement ? el : null;
}

/* ── Esc 的先后顺序：最后打开的浮层先关 ───────────────────────── */

interface Layer {
  onEscape: () => void;
}
const layers: Layer[] = [];
let listening = false;

function onDocumentKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
  const top = layers[layers.length - 1];
  if (!top) return;
  e.preventDefault();
  e.stopPropagation();
  top.onEscape();
}

/**
 * 打开期间登记为一层浮层；按 Esc 时只有最上面一层收到 onEscape。
 * onEscape 为 undefined 表示这一层不响应 Esc（但仍会挡住下面的层）。
 */
export function useEscapeLayer(active: boolean, onEscape: (() => void) | undefined): void {
  const handler = useRef(onEscape);
  useLayoutEffect(() => {
    handler.current = onEscape;
  });
  useEffect(() => {
    if (!active) return;
    const layer: Layer = { onEscape: () => handler.current?.() };
    layers.push(layer);
    if (!listening) {
      document.addEventListener('keydown', onDocumentKeyDown);
      listening = true;
    }
    return () => {
      const i = layers.indexOf(layer);
      if (i >= 0) layers.splice(i, 1);
      if (layers.length === 0 && listening) {
        document.removeEventListener('keydown', onDocumentKeyDown);
        listening = false;
      }
    };
  }, [active]);
}

/* ── 焦点 ─────────────────────────────────────────────────────── */

export interface FocusScopeOptions {
  /** 是否把 Tab 圈在容器里（模态浮层为 true）。 */
  trap: boolean;
  /** 打开时把焦点放到哪里；缺省是容器里带 data-autofocus 的元素，否则是容器本身。 */
  initialFocus?: RefObject<HTMLElement | null>;
  /** 关闭后是否把焦点还给打开之前的元素（默认 true）。 */
  restoreFocus?: boolean;
}

/**
 * 打开时把焦点移进容器，关闭时归还。trap 为 true 时 Tab / Shift+Tab 在容器内循环。
 * 容器自身需要 tabIndex={-1}，这样没有可聚焦内容时焦点也有落脚处。
 */
export function useFocusScope(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  { trap, initialFocus, restoreFocus = true }: FocusScopeOptions,
): void {
  const initialRef = useRef(initialFocus);
  initialRef.current = initialFocus;

  useEffect(() => {
    if (!active) return;
    const root = ref.current;
    if (!root) return;
    const previous = activeElement();

    // 焦点已经在里面（例如 autoFocus 的输入框）就不动它。
    if (!root.contains(document.activeElement)) {
      const target =
        initialRef.current?.current ?? root.querySelector<HTMLElement>('[data-autofocus]') ?? root;
      target.focus({ preventScroll: true });
    }

    return () => {
      if (!restoreFocus || !previous || !previous.isConnected) return;
      // 只有焦点还留在（已经消失的）浮层里、或已经掉到 body 上时才归还，
      // 不打断使用者在别处已经开始的操作。
      const now = document.activeElement;
      if (now === null || now === document.body || root.contains(now) || !now.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [active, ref, restoreFocus]);

  useEffect(() => {
    if (!active || !trap) return;
    const root = ref.current;
    if (!root) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const items = focusableWithin(root);
      if (items.length === 0) {
        e.preventDefault();
        root.focus({ preventScroll: true });
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const current = document.activeElement;
      if (e.shiftKey) {
        if (current === first || current === root || !root.contains(current)) {
          e.preventDefault();
          last.focus();
        }
      } else if (current === last || !root.contains(current)) {
        e.preventDefault();
        first.focus();
      }
    };
    // 焦点被别的东西带到外面时拉回来。
    const onFocusIn = (e: FocusEvent) => {
      const target = e.target;
      if (!(target instanceof Node) || root.contains(target)) return;
      // 别的浮层（例如对话框里打开的菜单、叠在上面的确认框、提示条）不归这一层管。
      const layer = target instanceof Element ? target.closest('[data-overlay-layer]') : null;
      if (layer && !layer.contains(root)) return;
      (focusableWithin(root)[0] ?? root).focus({ preventScroll: true });
    };
    root.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      root.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [active, trap, ref]);
}

/* ── 锁定页面滚动 ─────────────────────────────────────────────── */

let lockCount = 0;
let savedOverflow = '';
let savedPaddingRight = '';

/** 模态浮层打开期间不让后面的页面滚动；可以嵌套。 */
export function useScrollLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const body = document.body;
    if (lockCount === 0) {
      savedOverflow = body.style.overflow;
      savedPaddingRight = body.style.paddingRight;
      // 滚动条消失会让页面横向跳一下，用等宽的内边距补上。
      const gap = window.innerWidth - document.documentElement.clientWidth;
      if (gap > 0) body.style.paddingRight = `${gap}px`;
      body.style.overflow = 'hidden';
    }
    lockCount += 1;
    return () => {
      lockCount -= 1;
      if (lockCount === 0) {
        body.style.overflow = savedOverflow;
        body.style.paddingRight = savedPaddingRight;
      }
    };
  }, [active]);
}
