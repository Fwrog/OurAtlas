// @vitest-environment happy-dom
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChromeContext, type ChromeSlots } from '@/app/chrome';
import { setClockForTests } from '@/model/clock';
import { BlobSourceProvider, ToastProvider, type BlobSource } from '@/ui';
import { buttonByText, cleanup, click, render, settle, typeInto } from '@/ui/testRender';
import { fakeAtlas } from '../review/testAtlas';
import { albumFixture, FIXTURE_NOW, type AlbumFixture } from './albumsFixture';
import { Albums } from './Albums';

const holder = vi.hoisted(() => ({ store: undefined as undefined | (() => unknown) }));
vi.mock('@/app/atlas', () => ({ useAtlas: () => holder.store!() }));

const source: BlobSource = { getUrl: async (ref) => `data:image/gif;base64,R0lGODlhAQABAAAAACw=#${ref.id}` };

beforeEach(() => {
  setClockForTests(() => FIXTURE_NOW);
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('reduce'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  setClockForTests(null);
  vi.unstubAllGlobals();
});

function setup(f: AlbumFixture, path: string) {
  const store = fakeAtlas(f.index);
  holder.store = store;
  // 抽屉头部：标题和「…」菜单由页面 portal 进来。
  const title = document.createElement('h1');
  const actions = document.createElement('div');
  document.body.append(title, actions);
  const focus = vi.fn();
  const slots: ChromeSlots = { title, actions, claimTitle: () => () => {}, setMapFocus: focus };
  const router = createMemoryRouter(
    [
      { path: '/albums/:id?', element: <Albums /> },
      { path: '/shares/new', element: <p>新的分享</p> },
    ],
    { initialEntries: [path] },
  );
  render(
    <ChromeContext.Provider value={slots}>
      <ToastProvider>
        <BlobSourceProvider value={source}>
          <RouterProvider router={router} />
        </BlobSourceProvider>
      </ToastProvider>
    </ChromeContext.Provider>,
  );
  const album = () => store.getState().index.albums[f.albumId];
  return { store, router, title, focus, album };
}

function menuItem(label: string) {
  click(document.querySelector('button[aria-label="这本相册的更多操作"]'));
  const item = Array.from(document.querySelectorAll('[role="menuitem"]')).find((el) => el.textContent?.trim() === label);
  click(item);
}

const tile = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

describe('相册', () => {
  it('相册架：封面、名字、张数；新建一本后直接去挑照片', async () => {
    const f = albumFixture((k) => [k.shell, k.corner]);
    const { store, router, title } = setup(f, '/albums');
    await settle();
    expect(title.textContent).toBe('照片墙');
    const card = Array.from(document.querySelectorAll('a')).find((a) => a.textContent?.includes('一起看过的海'));
    expect(card?.getAttribute('href')).toBe(`/albums/${f.albumId}`);
    expect(card?.textContent).toContain('2 张');
    expect(Array.from(document.querySelectorAll('h2')).map((h) => h.textContent)).toEqual(['相册', '全部照片']);
    expect(Array.from(document.querySelectorAll('h3')).map((h) => h.textContent)).toEqual(['2023 年 8 月', '2021 年 4 月', '时间待补']);

    click(buttonByText(document.body, '新建相册'));
    const name = document.querySelector<HTMLInputElement>('input[aria-label="相册的名字"]')!;
    expect(buttonByText(document.body, '建好，去挑照片')?.disabled).toBe(true);
    typeInto(name, '  路口  ');
    click(buttonByText(document.body, '建好，去挑照片'));
    await settle();

    const created = Object.values(store.getState().index.albums).find((a) => a.title === '路口');
    expect(created?.mediaIds).toEqual([]);
    expect(router.state.location.pathname).toBe(`/albums/${created!.id}`);
    expect(title.textContent).toBe('路口');
    expect(document.querySelector('h2')?.textContent).toBe('挑照片放进来');
    // 「新建后直接挑」只用一次：state 已经清掉，刷新不会再进挑选。
    expect(router.state.location.state).toBeNull();
  });

  it('照片墙：一个月只有一张照片时按行高摆着，不铺成整行宽的大图', async () => {
    const f = albumFixture(() => []);
    setup(f, '/albums');
    await settle();
    const month = Array.from(document.querySelectorAll('section')).find((el) => el.querySelector('h3')?.textContent === '2021 年 4 月')!;
    const rows = month.querySelectorAll('[role="list"] > div');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.getAttribute('data-fill')).toBe('false');
    expect(month.querySelector('[data-kind="cover"]')).toBeNull();
  });

  it('加照片：已在相册里的不能再选，放进去的按照片墙的先后排', async () => {
    const f = albumFixture((k) => [k.corner]);
    const { album } = setup(f, `/albums/${f.albumId}`);
    await settle();
    menuItem('挑照片放进来');

    const kept = tile('第一次见面的路口，已经在相册里')!;
    expect(kept.getAttribute('aria-disabled')).toBe('true');
    click(kept);
    expect(document.body.textContent).toContain('还没选');

    // 故意倒着点：先点时间待补的旧照，再点 2023 年的日落。
    click(tile('没写时间的旧照'));
    click(tile('海边日落'));
    expect(tile('海边日落')?.getAttribute('aria-pressed')).toBe('true');
    expect(document.body.textContent).toContain('选了 2 张');
    click(buttonByText(document.body, '放进相册'));

    expect(album()?.mediaIds).toEqual([f.corner, f.sunset, f.old]);
    // 回到看相册：三张都在拼贴里。
    expect(document.body.textContent).toContain('3 张，第一张是封面');
  });

  it('一组一起选：「这一组都要」再点一次就都不要', async () => {
    const f = albumFixture(() => []);
    const { album } = setup(f, `/albums/${f.albumId}`);
    await settle();
    click(buttonByText(document.body, '从照片墙挑几张'));
    click(buttonByText(document.body, '这一组都要'));
    expect(document.body.textContent).toContain('选了 2 张');
    click(buttonByText(document.body, '这一组都不要'));
    expect(document.body.textContent).toContain('还没选');
    click(buttonByText(document.body, '这一组都要'));
    click(buttonByText(document.body, '放进相册'));
    expect(album()?.mediaIds).toEqual([f.sunset, f.shell]);
  });

  it('拿出相册：照片离开这本相册，但还在库里', async () => {
    const f = albumFixture((k) => [k.sunset, k.shell, k.corner]);
    const { store, album } = setup(f, `/albums/${f.albumId}`);
    await settle();
    menuItem('挑几张拿出去');
    expect(buttonByText(document.body, '拿出相册')?.disabled).toBe(true);
    click(tile('捡到的贝壳'));
    click(tile('海边日落'));
    click(buttonByText(document.body, '拿出相册'));

    expect(album()?.mediaIds).toEqual([f.corner]);
    expect(store.getState().index.media[f.shell]).toBeDefined();
    expect(store.getState().index.media[f.sunset]).toBeDefined();
  });

  it('在暗房里设为封面：挪到第一张，其余顺序不变，暗房还停在这张上', async () => {
    const f = albumFixture((k) => [k.sunset, k.shell, k.corner]);
    const { album } = setup(f, `/albums/${f.albumId}`);
    await settle();
    click(tile('第一次见面的路口'));
    await settle();
    const viewer = document.querySelector('[role="dialog"][aria-label="一起看过的海"]');
    expect(viewer).not.toBeNull();
    expect(viewer!.querySelector('[aria-live="polite"]')?.textContent).toBe('第 3 张，共 3 张');
    click(viewer!.querySelector('button[aria-label="这张照片的更多操作"]'));
    const cover = Array.from(document.querySelectorAll('[role="menuitem"]')).find((el) => el.textContent?.trim() === '设为相册封面');
    click(cover);
    expect(album()?.mediaIds).toEqual([f.corner, f.sunset, f.shell]);
    await settle();
    // 路口挪到了第一张：暗房跟着它到第 1 张，没有换成别的照片。
    const after = document.querySelector('[role="dialog"][aria-label="一起看过的海"]')!;
    expect(after.querySelector('[aria-live="polite"]')?.textContent).toBe('第 1 张，共 3 张');
    expect(after.textContent).toContain('第一次见面的路口');
    expect(after.textContent).not.toContain('捡到的贝壳');
  });

  it('删除相册要先确认，删完回到相册架，照片不动', async () => {
    const f = albumFixture((k) => [k.sunset]);
    const { store, router, album } = setup(f, `/albums/${f.albumId}`);
    await settle();
    menuItem('删除这本相册');
    expect(document.body.textContent).toContain('删除「一起看过的海」这本相册？');
    click(buttonByText(document.body, '删除相册'));
    await settle();
    expect(album()).toBeUndefined();
    expect(store.getState().index.media[f.sunset]).toBeDefined();
    expect(router.state.location.pathname).toBe('/albums');
  });

  it('背后的地图框住相册里照片拍的地方；分享带上相册 id', async () => {
    const f = albumFixture((k) => [k.sunset, k.corner]);
    const { focus, router } = setup(f, `/albums/${f.albumId}`);
    await settle();
    expect(focus).toHaveBeenCalledWith({ placeIds: [f.seaId] });
    menuItem('分享这本相册');
    await settle();
    expect(`${router.state.location.pathname}${router.state.location.search}`).toBe(`/shares/new?album=${f.albumId}`);
  });

  it('不在了的相册说清楚，并给回去的路', async () => {
    const f = albumFixture();
    setup(f, '/albums/gone');
    await settle();
    expect(document.body.textContent).toContain('这本相册已经不在了');
    const back = Array.from(document.querySelectorAll('a')).find((a) => a.textContent === '回到全部相册');
    expect(back?.getAttribute('href')).toMatch(/\/albums$/);
  });
});
