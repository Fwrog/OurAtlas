// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { produce } from 'immer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { nowIso } from '@/model/clock';
import { upsertShare } from '@/model/ops';
import type { AtlasIndex, PublicConfig, Share } from '@/model/types';
import { useAppStore } from '@/state/store';
import { BlobSourceProvider, ToastProvider } from '@/ui';
import { cleanup, click, render } from '@/ui/testRender';
import { NewShare, Shares } from './Manage';
import { library } from './testLibrary';

// 打包要解码、重新压图片；这里只看页面按什么顺序做事。
vi.mock('@/share/bundle', async (load) => ({
  ...(await load<typeof import('@/share/bundle')>()),
  buildShareFiles: vi.fn(async (_plan: unknown, share: Share) => [
    { area: 'shares', path: `${share.id}/manifest.enc`, data: new Uint8Array([1]) },
  ]),
}));
// 预览里的小地图在测试环境里不画。
vi.mock('@/map/MapCanvas', () => ({ default: () => null }));

const calls: string[] = [];

function unlock(index: AtlasIndex, publicConfig: PublicConfig | null = null) {
  calls.length = 0;
  useAppStore.setState({
    phase: 'unlocked',
    me: 'a',
    index: produce(index, () => {}),
    canWrite: true,
    github: null,
    publicConfig,
    mutate: (recipe) => {
      calls.push('mutate');
      useAppStore.setState({ index: produce(useAppStore.getState().index!, recipe) });
    },
    syncNow: async () => {
      calls.push('sync');
    },
    commitFiles: async (files) => {
      calls.push(`commit:${files.map((f) => (f.data ? 'put' : 'delete')).join(',')}`);
    },
    setFeatured: async (id, entry) => {
      calls.push(entry ? `feature:${id}` : `unfeature:${id}`);
    },
    listShareFiles: async (id) => [`${id}/manifest.enc`, `${id}/meta.json`],
    getBlobBytes: async () => new Uint8Array([0]),
    getBlobUrl: async (ref) => `blob:test/${ref.id}`,
  });
}

function open(entry: string) {
  const router = createMemoryRouter(
    [
      { path: '/shares', Component: Shares },
      { path: '/shares/new', Component: NewShare },
    ],
    { initialEntries: [entry] },
  );
  const view = render(
    <ToastProvider>
      <BlobSourceProvider value={{ getUrl: async (ref) => `blob:test/${ref.id}` }}>
        <RouterProvider router={router} />
      </BlobSourceProvider>
    </ToastProvider>,
  );
  return { router, ...view };
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};

function button(text: string, root: ParentNode = document.body): HTMLElement {
  const found = [...root.querySelectorAll<HTMLElement>('button, a')].find((el) => el.textContent?.trim() === text);
  if (!found) throw new Error(`找不到按钮「${text}」`);
  return found;
}

function leftOut(): string[] {
  const heading = [...document.querySelectorAll('h2')].find((h) => h.textContent === '这份分享没有带出');
  return [...(heading?.parentElement?.querySelectorAll('li') ?? [])].map((li) => li.textContent ?? '');
}

beforeEach(() => vi.useRealTimers());
afterEach(cleanup);

describe('/shares/new', () => {
  it('带着 ?p= 进来：说出处，清单跟着选项变', () => {
    const { d, island } = library();
    unlock(d);
    const { container } = open(`/shares/new?p=${island.id}`);
    expect(container.textContent).toContain('挑好了：在「小岛」的 1 段回忆');
    // 小岛最多写到省份：默认的位置档跟着降到省份
    expect(button('只写省份').getAttribute('aria-pressed')).toBe('true');
    expect(leftOut()).toContain('没有你们写的话和标题。');
    click(button('我们写的话'));
    expect(leftOut()).not.toContain('没有你们写的话和标题。');
  });

  it('先预览，再按原来的顺序寄出：存记录、写分享包、上首页、记下寄出时间', async () => {
    const { d, trip } = library();
    unlock(d, { schema: 1, featured: [], names: ['阿青', '小舟'] });
    const { router } = open(`/shares/new?e=${trip.id}`);
    click(button('也放在公开首页'));
    click(button('看看访客收到什么样'));
    await flush();
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain('阿青 和 小舟');
    click(button('寄出，并放到首页', dialog!));
    await flush();
    const share = Object.values(useAppStore.getState().index!.shares)[0]!;
    expect(calls).toEqual(['mutate', 'sync', 'commit:put', `feature:${share.id}`, 'mutate', 'sync']);
    expect(share.audience).toBe('home');
    expect(share.builtAt).toBeDefined();
    expect(router.state.location.pathname).toBe('/shares');
    expect(document.body.textContent).toContain('刚寄出。');
  });

  it('什么都没挑时不预览，说清楚要做什么', () => {
    const { d } = library();
    unlock(d);
    open('/shares/new');
    click(button('看看访客收到什么样'));
    expect(document.querySelector('[role="alert"]')?.textContent).toBe('先挑一段回忆、一个相册或一张照片。');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});

describe('/shares', () => {
  function withShare(audience: Share['audience'], extra: Partial<Share> = {}) {
    const { d, trip } = library();
    const now = nowIso();
    const index = produce(d, (draft) => {
      upsertShare(draft, {
        id: 'share-1',
        key: 'k',
        title: '给小林',
        audience,
        builtAt: now,
        options: { location: 'city', date: 'day', includeText: false, includeCaptions: false, showPlaceNames: false },
        items: { experienceIds: [trip.id], albumIds: [], mediaIds: [] },
        ...extra,
      });
    });
    return index;
  }

  it('收回要确认：删掉分享包、从首页撤下、记下收回', async () => {
    unlock(withShare('home'), { schema: 1, featured: [{ id: 'share-1', key: 'k' }] });
    open('/shares');
    expect(document.body.textContent).toContain('在公开首页');
    click(button('收回'));
    expect(calls).toEqual([]);
    const dialog = document.querySelector('[role="alertdialog"], [role="dialog"]')!;
    click(button('收回', dialog));
    await flush();
    expect(calls).toEqual(['commit:delete,delete', 'unfeature:share-1', 'mutate', 'sync']);
    expect(useAppStore.getState().index!.shares['share-1']!.revokedAt).toBeDefined();
    expect(document.body.textContent).toContain('收回或过期的');
  });

  it('过期的不能再复制链接，但还能收回（顺便删掉留在仓库里的那一份）', () => {
    unlock(withShare('link', { expiresAt: '2020-01-01T00:00:00.000Z' }), { schema: 1, featured: [] });
    open('/shares');
    expect(document.body.textContent).toContain('收回或过期的');
    expect(document.body.textContent).toContain('过期了，链接打不开了。');
    expect(() => button('复制链接')).toThrow();
    expect(button('收回')).toBeTruthy();
  });

  it('放到首页要先确认', async () => {
    unlock(withShare('link'), { schema: 1, featured: [] });
    open('/shares');
    click(document.querySelector('button[aria-label$="的更多操作"]'));
    click(button('放到公开首页'));
    expect(calls).toEqual([]);
    click(button('放到首页', document.querySelector('[role="alertdialog"], [role="dialog"]')!));
    await flush();
    expect(calls).toEqual(['feature:share-1', 'mutate', 'sync']);
    expect(useAppStore.getState().index!.shares['share-1']!.audience).toBe('home');
  });

  it('从首页撤下不用确认，拿到链接的人还能打开', async () => {
    unlock(withShare('home'), { schema: 1, featured: [{ id: 'share-1', key: 'k' }] });
    open('/shares');
    click(document.querySelector('button[aria-label$="的更多操作"]'));
    click(button('从公开首页撤下'));
    await flush();
    expect(calls).toEqual(['unfeature:share-1', 'mutate', 'sync']);
    expect(useAppStore.getState().index!.shares['share-1']!.audience).toBe('link');
    expect(useAppStore.getState().index!.shares['share-1']!.revokedAt).toBeUndefined();
    // 撤下不等于收回：提示里照实说，并且直接给「收回它」
    expect(document.body.textContent).toContain('看过首页或拿到链接的人还能打开');
    click(button('收回它'));
    const dialog = document.querySelector('[role="alertdialog"], [role="dialog"]');
    expect(dialog?.textContent).toContain('收回这封信？');
  });

  it('放到首页之前说清楚：撤下以后看过的人还能打开，要收回才行', () => {
    unlock(withShare('link'), { schema: 1, featured: [] });
    open('/shares');
    click(document.querySelector('button[aria-label$="的更多操作"]'));
    click(button('放到公开首页'));
    const dialog = document.querySelector('[role="alertdialog"], [role="dialog"]');
    expect(dialog?.textContent).toContain('以后撤下了他们也还能打开');
    expect(dialog?.textContent).not.toContain('随时可以撤下');
  });
});
