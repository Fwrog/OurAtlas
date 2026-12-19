// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@/ui/testRender';
import { ChromeContext, PageTitle, useInSheet, useMapFocus } from './chrome';
import type { ChromeSlots, MapFocus } from './chrome';

afterEach(cleanup);

function slots(extra: Partial<ChromeSlots> = {}): ChromeSlots {
  return { title: null, actions: null, claimTitle: () => () => {}, setMapFocus: vi.fn(), ...extra };
}

function Focus({ ids, links }: { ids: string[]; links?: MapFocus['links'] }) {
  // 每次渲染都是新对象：只有内容变了才该框选。
  useMapFocus({ placeIds: [...ids], ...(links ? { links } : {}) });
  return null;
}

describe('useMapFocus', () => {
  it('内容不变时重渲染不再触发；内容变了先清空再设新的；卸载时清空', () => {
    const value = slots();
    const set = value.setMapFocus as ReturnType<typeof vi.fn>;
    const view = render(<ChromeContext.Provider value={value}><Focus ids={['a', 'b']} /></ChromeContext.Provider>);
    expect(set.mock.calls).toEqual([[{ placeIds: ['a', 'b'] }]]);

    view.rerender(<ChromeContext.Provider value={value}><Focus ids={['a', 'b']} /></ChromeContext.Provider>);
    view.rerender(<ChromeContext.Provider value={value}><Focus ids={['a', 'b']} /></ChromeContext.Provider>);
    expect(set).toHaveBeenCalledTimes(1);

    view.rerender(<ChromeContext.Provider value={value}><Focus ids={['c']} /></ChromeContext.Provider>);
    expect(set.mock.calls.slice(1)).toEqual([[null], [{ placeIds: ['c'] }]]);

    view.unmount();
    expect(set.mock.calls.at(-1)).toEqual([null]);
  });

  it('没有地点也没有连线时什么也不做', () => {
    const value = slots();
    render(<ChromeContext.Provider value={value}><Focus ids={[]} /></ChromeContext.Provider>);
    expect(value.setMapFocus).not.toHaveBeenCalled();
  });
});

describe('PageTitle', () => {
  function Probe() {
    return <span data-testid="in-sheet">{String(useInSheet())}</span>;
  }

  it('抽屉里把标题放进外壳给的节点并接管默认标题；全屏页面什么也不画', () => {
    const slot = document.createElement('span');
    const release = vi.fn();
    const claim = vi.fn(() => release);
    const view = render(
      <ChromeContext.Provider value={slots({ title: slot, claimTitle: claim })}>
        <PageTitle>外滩</PageTitle>
        <Probe />
      </ChromeContext.Provider>,
    );
    expect(slot.textContent).toBe('外滩');
    expect(claim).toHaveBeenCalledTimes(1);
    expect(view.container.textContent).toBe('true');
    view.unmount();
    expect(release).toHaveBeenCalledTimes(1);

    const full = render(
      <ChromeContext.Provider value={slots()}>
        <PageTitle>外滩</PageTitle>
        <Probe />
      </ChromeContext.Provider>,
    );
    expect(full.container.textContent).toBe('false');
  });
});
