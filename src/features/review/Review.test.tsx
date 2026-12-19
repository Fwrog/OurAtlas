// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setClockForTests } from '@/model/clock';
import { addMedia, addVisit, createExperience, createPlace } from '@/model/ops';
import { emptyIndex, type AtlasIndex } from '@/model/types';
import { BlobSourceProvider, ToastProvider, type BlobSource } from '@/ui';
import { buttonByText, cleanup, click, press, render, settle, typeInto } from '@/ui/testRender';
import { Review } from './Review';
import { PRINT_PAGE_RULE } from './ReviewPrint';
import { fakeAtlas } from './testAtlas';

const holder = vi.hoisted(() => ({ store: undefined as undefined | (() => unknown) }));
vi.mock('@/app/atlas', () => ({ useAtlas: () => holder.store!() }));

const NOW = '2026-12-19T08:00:00.000Z';
const source: BlobSource = { getUrl: async (ref) => `data:image/gif;base64,R0lGODlhAQABAAAAACw=#${ref.id}` };

beforeEach(() => {
  setClockForTests(() => NOW);
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('reduce'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});
afterEach(() => {
  cleanup();
  setClockForTests(null);
  vi.unstubAllGlobals();
});

function library(): AtlasIndex {
  const d = emptyIndex(NOW, ['山茶', '白鸽']);
  const sea = createPlace(d, { name: '海边', kind: 'spot' });
  const old = createExperience(d, { title: '第一次见面', time: { start: { value: '2021-04-02' } } });
  addVisit(d, old.id);
  const trip = createExperience(d, { title: '看海', time: { start: { value: '2023-08-15' } } });
  addVisit(d, trip.id, { placeId: sea.id });
  createExperience(d, { title: '搬家', time: { start: { value: '2023-03' } }, moment: { label: '新家' } });
  return d;
}

function withPhoto(d: AtlasIndex): AtlasIndex {
  const trip = Object.values(d.experiences).find((e) => e.title === '看海')!;
  addMedia(d, {
    visitId: trip.visitIds[0]!,
    kind: 'image',
    width: 4,
    height: 3,
    takenAtSource: 'unknown',
    variants: { thumb: { id: 't1', size: 1, mime: 'image/jpeg' }, view: { id: 'v1', size: 1, mime: 'image/jpeg' } },
  });
  return d;
}

function setup(index: AtlasIndex, path: string) {
  const store = fakeAtlas(index);
  holder.store = store;
  const router = createMemoryRouter(
    [
      { path: '/review/:year?', element: <Review /> },
      { path: '/time/:year?', element: <p>时间线</p> },
      { path: '/shares/new', element: <p>新的分享</p> },
    ],
    { initialEntries: [path] },
  );
  render(
    <ToastProvider>
      <BlobSourceProvider value={source}>
        <RouterProvider router={router} />
      </BlobSourceProvider>
    </ToastProvider>,
  );
  return { store, router };
}

function menuItem(label: string) {
  click(document.querySelector('button[aria-label="这本小册的更多操作"]'));
  const item = Array.from(document.querySelectorAll('[role="menuitem"]')).find((el) => el.textContent?.trim() === label);
  click(item);
}

describe('年度回顾', () => {
  it('没给年份时跳到最近一个有回忆的年份，封面写着两个人和这一年', async () => {
    const { router } = setup(library(), '/review');
    await settle();
    expect(router.state.location.pathname).toBe('/review/2023');
    expect(document.querySelector('h1')?.textContent).toBe('山茶 和 白鸽 的 2023');
    expect(document.body.textContent).toContain('这是自动挑的，可以换。');
    // 封面、两张推荐、末页写给这一年的话（海边是今年第一次去，有一张集邮插条）。
    expect(document.querySelectorAll('[aria-roledescription="明信片"]')).toHaveLength(5);
  });

  it('一段回忆都没有时邀请去写第一段', async () => {
    const { router } = setup(emptyIndex(NOW, ['山茶', '白鸽']), '/review');
    await settle();
    expect(router.state.location.pathname).toBe('/review');
    expect(document.body.textContent).toContain('还没有可以回顾的一年');
    const write = Array.from(document.querySelectorAll('a')).find((a) => a.textContent === '写下第一段回忆');
    expect(write?.getAttribute('href')).toMatch(/\/new$/);
  });

  it('←/→ 翻页，「3 / 5」跟着变', async () => {
    setup(library(), '/review/2023');
    await settle();
    expect(document.body.textContent).toContain('1 / 5');
    press(document.body, 'ArrowRight');
    press(document.body, 'ArrowRight');
    expect(document.body.textContent).toContain('3 / 5');
    press(document.body, 'ArrowLeft');
    expect(document.body.textContent).toContain('2 / 5');
  });

  it('挑选：换掉自动挑的，收进小册后按挑的顺序写进库', async () => {
    const { store } = setup(library(), '/review/2023');
    await settle();
    menuItem('挑选放进小册的瞬间');
    expect(document.querySelector('h1')?.textContent).toBe('挑选 2023 年的瞬间');
    const moving = Array.from(document.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')).find((b) => b.textContent?.includes('搬家'))!;
    expect(moving.getAttribute('aria-pressed')).toBe('true');
    click(moving);
    expect(moving.getAttribute('aria-pressed')).toBe('false');
    const sea = Array.from(document.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')).find((b) => b.textContent?.includes('海边'))!;
    click(sea);
    typeInto(document.querySelector<HTMLInputElement>('input[aria-label="为什么挑「海边」"]')!, '第一次看见海');
    click(buttonByText(document.body, '收进小册'));
    const index = store.getState().index;
    const trip = Object.values(index.experiences).find((e) => e.title === '看海')!;
    const place = Object.values(index.places)[0]!;
    expect(index.reviews['2023']!.picks).toEqual([
      { kind: 'experience', id: trip.id },
      { kind: 'place', id: place.id, note: '第一次看见海' },
    ]);
    expect(document.body.textContent).not.toContain('这是自动挑的');
  });

  it('写给这一年的话停笔一会儿就收进库里', async () => {
    vi.useFakeTimers();
    try {
      const { store } = setup(library(), '/review/2023');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      typeInto(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="山茶写给 2023 年的话"]')!, '这一年搬了家。');
      expect(Object.values(store.getState().index.voices)).toHaveLength(0);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      const [voice] = Object.values(store.getState().index.voices);
      expect(voice).toMatchObject({ author: 'a', text: '这一年搬了家。', target: { kind: 'review', id: '2023' } });
      expect(document.body.textContent).toContain('等白鸽来写');
    } finally {
      vi.useRealTimers();
    }
  });

  it('打印成小册子：挂上 A5 的纸张设置，照片到了就叫出打印，印完收起', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    setup(withPhoto(library()), '/review/2023');
    await settle();
    menuItem('打印成小册子');
    expect(document.documentElement.hasAttribute('data-print-book')).toBe(true);
    const book = document.querySelector('[data-print-book]:not(html)')!;
    expect(book.querySelector('style')?.textContent).toBe(PRINT_PAGE_RULE);
    expect(PRINT_PAGE_RULE).toMatch(/@page\s*\{[^}]*size:\s*A5/);
    await settle();
    for (const img of book.querySelectorAll('img')) act(() => void img.dispatchEvent(new Event('load')));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 120));
    });
    expect(print).toHaveBeenCalledTimes(1);
    act(() => void window.dispatchEvent(new Event('afterprint')));
    expect(document.querySelector('[data-print-book]:not(html)')).toBeNull();
    expect(document.documentElement.hasAttribute('data-print-book')).toBe(false);
  });

  it('打印样式：@media print 里只留小册子，一张明信片一页', () => {
    // 测试从仓库根目录运行。
    const css = readFileSync(resolve(process.cwd(), 'src/features/review/Review.module.css'), 'utf8');
    const print = css.slice(css.indexOf('@media print'));
    expect(print).toContain('html[data-print-book] body) > :not(.printBook)');
    expect(print).toMatch(/\.printPage\s*\{[^}]*break-after:\s*page/);
    expect(print).toMatch(/\.printLines span\s*\{[^}]*border-bottom/);
  });
});
