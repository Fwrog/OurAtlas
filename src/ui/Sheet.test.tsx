// @vitest-environment happy-dom
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Sheet } from './Sheet';
import { cleanup, render } from './testRender';

afterEach(cleanup);

describe('Sheet', () => {
  it('panelRef 指向信纸本身，scrollRef 指向里面的滚动区', () => {
    const panel = createRef<HTMLElement>();
    const scroll = createRef<HTMLDivElement>();
    render(
      <Sheet open title="地方簿" panelRef={panel} scrollRef={scroll}>
        <p>正文</p>
      </Sheet>,
    );
    expect(panel.current?.tagName).toBe('SECTION');
    expect(panel.current?.getAttribute('role')).toBe('region');
    expect(panel.current?.contains(scroll.current)).toBe(true);
    expect(scroll.current?.textContent).toContain('正文');
  });

  it('回调形式的 panelRef 在卸载时收到 null', () => {
    const seen: (HTMLElement | null)[] = [];
    const { unmount } = render(
      <Sheet open title="设置" panelRef={(el) => { seen.push(el); }}>
        <p>正文</p>
      </Sheet>,
    );
    expect(seen[0]?.tagName).toBe('SECTION');
    unmount();
    expect(seen.at(-1)).toBeNull();
  });
});
