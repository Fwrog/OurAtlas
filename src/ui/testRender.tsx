/**
 * 组件测试用的最小渲染工具（只给 *.test.tsx 用，不进 index.ts）。
 * 用 react-dom/client 直接挂载，测试文件自己声明 happy-dom 环境。
 */
import { act } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export interface Rendered {
  container: HTMLElement;
  rerender: (node: ReactNode) => void;
  unmount: () => void;
}

const mounted = new Set<() => void>();

export function render(node: ReactNode): Rendered {
  const container = document.createElement('div');
  document.body.appendChild(container);
  let root: Root | undefined;
  act(() => {
    root = createRoot(container);
    root.render(node);
  });
  const unmount = () => {
    if (!mounted.delete(unmount)) return;
    act(() => root?.unmount());
    container.remove();
  };
  mounted.add(unmount);
  return { container, rerender: (next) => act(() => root?.render(next)), unmount };
}

/** 卸载所有还挂着的组件（放在 afterEach 里）。 */
export function cleanup(): void {
  for (const unmount of [...mounted]) unmount();
}

/** 像人一样往输入框里写字：绕过 React 记住的旧值，触发 onChange。 */
export function typeInto(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

export function click(el: Element | null | undefined): void {
  if (!(el instanceof HTMLElement)) throw new Error('要点的元素不存在');
  act(() => el.click());
}

export function press(el: Element | null | undefined, key: string): void {
  if (!el) throw new Error('要按键的元素不存在');
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
}

/** 等 Promise 和随后的渲染都完成。 */
export async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** 按文字找按钮。 */
export function buttonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
  return Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.trim() === text);
}
