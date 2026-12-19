// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@/ui/testRender';
import { ScrollMemory, applyScroll, useScrollMemory } from './scrollMemory';

afterEach(cleanup);

describe('ScrollMemory', () => {
  it('返回时用记下的位置，新进入同一页从顶部开始并忘掉旧位置', () => {
    const memory = new ScrollMemory();
    memory.save('/time', 420);
    expect(memory.targetFor('/time', true)).toBe(420);
    expect(memory.targetFor('/time', false)).toBe(0);
    expect(memory.targetFor('/time', true)).toBe(0);
    expect(memory.targetFor('/never', true)).toBe(0);
  });

  it('只记最近的 60 条', () => {
    const memory = new ScrollMemory();
    for (let i = 0; i < 61; i++) memory.save(`/e/${i}`, i + 1);
    expect(memory.targetFor('/e/0', true)).toBe(0);
    expect(memory.targetFor('/e/60', true)).toBe(61);
  });
});

/** 一个会被内容高度限制住的滚动区：max 以下才滚得到。 */
function scroller(max: number) {
  const el = document.createElement('div');
  let top = 0;
  const box = { max };
  Object.defineProperty(el, 'scrollTop', {
    get: () => top,
    set: (v: number) => {
      top = Math.max(0, Math.min(v, box.max));
    },
  });
  document.body.appendChild(el);
  return { el, box };
}

function Probe({ el, path, returning, memory }: { el: HTMLElement; path: string; returning: boolean; memory: ScrollMemory }) {
  useScrollMemory(el, path, returning, memory);
  return null;
}

describe('useScrollMemory', () => {
  it('换页回到顶部，返回时回到原来的位置', () => {
    const memory = new ScrollMemory();
    const { el } = scroller(10_000);
    const view = render(<Probe el={el} path="/time" returning={false} memory={memory} />);

    el.scrollTop = 800;
    act(() => {
      el.dispatchEvent(new Event('scroll'));
    });

    view.rerender(<Probe el={el} path="/e/1" returning={false} memory={memory} />);
    expect(el.scrollTop).toBe(0);
    el.scrollTop = 120;
    act(() => {
      el.dispatchEvent(new Event('scroll'));
    });

    view.rerender(<Probe el={el} path="/time" returning memory={memory} />);
    expect(el.scrollTop).toBe(800);

    // 从时间线再点进同一个故事：新的一次进入，从顶部开始。
    view.rerender(<Probe el={el} path="/e/1" returning={false} memory={memory} />);
    expect(el.scrollTop).toBe(0);
  });
});

describe('applyScroll', () => {
  it('内容还不够长时等它长高；人自己动了就不再往回滚', () => {
    vi.useFakeTimers();
    try {
      const { el, box } = scroller(100);
      const stop = applyScroll(el, 500, 1000);
      expect(el.scrollTop).toBe(100);
      el.dispatchEvent(new Event('wheel'));
      box.max = 1000;
      stop();
      expect(el.scrollTop).toBe(100);
    } finally {
      vi.useRealTimers();
    }
  });

  it('目标是顶部时直接到位', () => {
    const { el } = scroller(1000);
    el.scrollTop = 300;
    applyScroll(el, 0);
    expect(el.scrollTop).toBe(0);
  });
});
