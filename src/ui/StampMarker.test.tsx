// @vitest-environment happy-dom
import { HashRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatFuzzyDate } from '@/model/fuzzyDate';
import { BlobSourceProvider } from './BlobSource';
import type { BlobSource } from './BlobSource';
import { StampMarker } from './StampMarker';
import type { StampMarkerProps } from './StampMarker';
import { cleanup, click, render } from './testRender';

afterEach(cleanup);

const source: BlobSource = { getUrl: async (ref) => `blob:test/${ref.id}` };
const photo = { id: 'cover', mime: 'image/webp' };
const date = { value: '2019-05-20' };

function stamp(props: Partial<StampMarkerProps> = {}) {
  const { container } = render(
    <HashRouter>
      <BlobSourceProvider value={source}>
        <StampMarker label="外滩" date={date} {...props} />
      </BlobSourceProvider>
    </HashRouter>,
  );
  return container.firstElementChild as HTMLElement;
}

describe('StampMarker', () => {
  it('普通到访：一枚邮票加一枚酒红邮戳，读屏念地名和时间', () => {
    const el = stamp({ photo });
    expect(el.tagName).toBe('SPAN');
    expect(el.getAttribute('role')).toBe('img');
    expect(el.dataset.variant).toBe('visit');
    expect(el.getAttribute('aria-label')).toBe(`外滩，${formatFuzzyDate(date)}`);
    expect(el.querySelectorAll('[data-layer]')).toHaveLength(0);
    const postmark = el.querySelector('svg[data-variant]');
    expect(postmark?.getAttribute('data-variant')).toBe('visit');
    expect(postmark?.getAttribute('aria-hidden')).toBe('true');
    expect(el.dataset.count).toBeUndefined();
  });

  it('没有封面照片时印地名首字', () => {
    const el = stamp();
    expect(el.textContent).toContain('外');
  });

  it('多段回忆：后面最多叠两层，左上角标数量', () => {
    const el = stamp({ photo, count: 5, behind: [{ id: 'older', mime: 'image/webp' }] });
    expect(el.dataset.count).toBe('5');
    expect(Array.from(el.querySelectorAll('[data-layer]')).map((l) => l.getAttribute('data-layer'))).toEqual(['1', '2']);
    expect(el.textContent).toContain('5');
    expect(el.getAttribute('aria-label')).toBe(`外滩，${formatFuzzyDate(date)}，5 段回忆`);
  });

  it('postmark={false}：还没去过的地方只是一枚邮票，不压邮戳', () => {
    const el = stamp({ date: undefined, postmark: false, label: '洱海' });
    expect(el.querySelector('svg[data-variant]')).toBeNull();
    expect(el.textContent).toContain('洱');
  });

  it('心愿：虚线空位印一个「愿」，没有邮戳也不叠层', () => {
    const el = stamp({ variant: 'wish', count: 3, label: '洱海' });
    expect(el.dataset.variant).toBe('wish');
    expect(el.getAttribute('aria-label')).toBe('心愿：洱海');
    expect(el.textContent).toContain('愿');
    expect(el.querySelector('svg[data-variant]')).toBeNull();
    expect(el.querySelectorAll('[data-layer]')).toHaveLength(0);
    expect(el.textContent).not.toContain('3');
  });

  it('重要时刻：邮戳换成纪念戳', () => {
    const el = stamp({ variant: 'moment', momentLabel: '在一起', size: 'card' });
    expect(el.dataset.variant).toBe('moment');
    expect(el.dataset.size).toBe('card');
    expect(el.getAttribute('aria-label')).toBe(`重要时刻：在一起，外滩，${formatFuzzyDate(date)}`);
    expect(el.querySelector('svg[data-variant]')?.getAttribute('data-variant')).toBe('commemorative');
  });

  it('选中：是按钮，标为当前项，下面出现地名标签', () => {
    const onClick = vi.fn();
    const el = stamp({ selected: true, onClick });
    expect(el.tagName).toBe('BUTTON');
    expect(el.getAttribute('aria-current')).toBe('true');
    expect(el.hasAttribute('data-selected')).toBe(true);
    expect(el.textContent).toContain('外滩');
    click(el);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('其他年份：缩小变淡，读屏说明里写出来，仍然能点', () => {
    const el = stamp({ dimmed: true, onClick: () => {} });
    expect(el.hasAttribute('data-dimmed')).toBe(true);
    expect(el.getAttribute('aria-label')).toBe(`外滩，${formatFuzzyDate(date)}（其他年份）`);
    expect(el.tagName).toBe('BUTTON');
  });

  it('给了 #/ 开头的地址就是路由链接', () => {
    const el = stamp({ href: '#/p/abc' });
    expect(el.tagName).toBe('A');
    expect(el.getAttribute('href')).toBe('#/p/abc');
  });

  it('时间待补时照样能读', () => {
    const el = stamp({ date: undefined });
    expect(el.getAttribute('aria-label')).toBe(`外滩，${formatFuzzyDate(undefined)}`);
  });
});
