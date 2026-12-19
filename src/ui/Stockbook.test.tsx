// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Stockbook, StockbookSlot, stockbookPerRow } from './Stockbook';
import { cleanup, render } from './testRender';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Stockbook', () => {
  it('一条插条放几枚邮票：手机两枚，440 的抽屉三枚，宽抽屉四枚，再窄也至少一枚', () => {
    expect(stockbookPerRow(375)).toBe(2);
    expect(stockbookPerRow(440)).toBe(3);
    expect(stockbookPerRow(560)).toBe(4);
    expect(stockbookPerRow(120)).toBe(1);
  });

  it('没给 perRow 时按自己的宽度分行', () => {
    // happy-dom 不排版：把宽度和 ResizeObserver 都换成固定的。
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(375);
    const { container } = render(
      <Stockbook>
        {['甲', '乙', '丙', '丁', '戊'].map((n) => <StockbookSlot key={n} stamp={<span>{n}</span>} caption={n} />)}
      </Stockbook>,
    );
    width.mockRestore();
    const rows = [...container.querySelectorAll('ul')].map((ul) => ul.children.length);
    expect(rows).toEqual([2, 2, 1]);
  });

  it('给了 perRow 就照它分', () => {
    const { container } = render(
      <Stockbook perRow={4}>
        {['甲', '乙', '丙', '丁', '戊'].map((n) => <StockbookSlot key={n} stamp={<span>{n}</span>} caption={n} />)}
      </Stockbook>,
    );
    expect([...container.querySelectorAll('ul')].map((ul) => ul.children.length)).toEqual([4, 1]);
  });

  it('宽度变窄了就重新分行', () => {
    let resized = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    let w = 440;
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => w);
    const { container } = render(
      <Stockbook>
        {['甲', '乙', '丙', '丁', '戊'].map((n) => <StockbookSlot key={n} stamp={<span>{n}</span>} caption={n} />)}
      </Stockbook>,
    );
    const counts = () => [...container.querySelectorAll('ul')].map((ul) => ul.children.length);
    expect(counts()).toEqual([3, 2]);
    w = 375;
    act(() => resized());
    width.mockRestore();
    expect(counts()).toEqual([2, 2, 1]);
  });

  it('排好的邮票不会反过来把集邮册撑宽：宽度只听外面的', () => {
    // 不然外层是 auto 列的 grid 时（例如地方簿），量到的是被邮票撑宽后的宽度，
    // 算出来一排总放得下，手机上第三枚就被抽屉右边裁掉。happy-dom 不排版，这里守住这条样式。
    const css = readFileSync(resolve(process.cwd(), 'src/ui/Stockbook.module.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = /\.book\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toMatch(/contain:[^;]*\b(?:inline-size|size|strict)\b/);
  });
});
