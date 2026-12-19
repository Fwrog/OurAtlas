// @vitest-environment happy-dom
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { setClockForTests } from '@/model/clock';
import { emptyIndex } from '@/model/types';
import type { AppState } from '@/state/types';
import { ToastProvider } from '@/ui';
import { buttonByText, cleanup, click, render, settle, typeInto } from '@/ui/testRender';
import { fakeAtlas } from '../review/testAtlas';
import { Settings } from './Settings';

const holder = vi.hoisted(() => ({ store: undefined as undefined | (() => unknown) }));
vi.mock('@/app/atlas', () => ({ useAtlas: () => holder.store!() }));
// 仓库连接与口令输入归首页区，这里只要它们在。
vi.mock('@/features/access/Access', () => ({
  Repository: () => <p>仓库连接</p>,
  Password: ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) => (
    <input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));

const NOW = '2026-12-19T08:00:00.000Z';

beforeEach(() => {
  setClockForTests(() => NOW);
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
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

function setup(overrides: Partial<Omit<AppState, 'me' | 'index'>> = {}) {
  const store = fakeAtlas(emptyIndex(NOW, ['山茶', '白鸽']), overrides);
  holder.store = store;
  const router = createMemoryRouter(
    [
      { path: '/settings', element: <Settings /> },
      { path: '/', element: <p>信封</p> },
    ],
    { initialEntries: ['/settings'] },
  );
  render(
    <ToastProvider>
      <RouterProvider router={router} />
    </ToastProvider>,
  );
  return { store, router };
}

const labelled = <T extends Element>(label: string) => document.querySelector<T>(`[aria-label="${label}"]`);

describe('设置', () => {
  it('改称呼和墨水：离开输入框就收进库里，选回默认就不存颜色', async () => {
    const { store } = setup();
    await settle();
    const name = Array.from(document.querySelectorAll<HTMLInputElement>('input')).find((i) => i.value === '山茶')!;
    typeInto(name, '小茶');
    name.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    await settle();
    expect(store.getState().index.couple.people.a.name).toBe('小茶');

    const inks = labelled('小茶的墨水')!;
    click(Array.from(inks.querySelectorAll('button')).find((b) => b.textContent === '墨绿'));
    expect(store.getState().index.couple.people.a.color).toBe('#2f5d50');
    click(Array.from(inks.querySelectorAll('button')).find((b) => b.textContent?.startsWith('蓝黑')));
    expect(store.getState().index.couple.people.a.color).toBeUndefined();
  });

  it('自定义瓦片地址：不依赖 URL.canParse，写错了说清楚，写对了存进这台设备', async () => {
    // iOS 16 的 Safari 没有 URL.canParse。
    const canParse = Object.getOwnPropertyDescriptor(URL, 'canParse');
    Reflect.deleteProperty(URL, 'canParse');
    onTestFinished(() => {
      if (canParse) Object.defineProperty(URL, 'canParse', canParse);
    });
    const { store } = setup();
    await settle();
    const radio = (text: string) =>
      Array.from(document.querySelectorAll<HTMLInputElement>('input[type="radio"]')).find((r) => r.closest('label')?.textContent?.includes(text));
    click(radio('街道地图'));
    expect(store.getState().device.basemap).toBe('detail');
    click(radio('自己填一个地址'));
    const url = document.querySelector<HTMLInputElement>('input[type="url"]')!;
    typeInto(url, 'http://tiles.example.com/{z}/{x}/{y}.png');
    click(buttonByText(document.body, '用这个地址'));
    expect(document.body.textContent).toContain('只能用 https:// 开头的地址');
    expect(store.getState().device.detail.provider).toBe('openfreemap');
    typeInto(url, 'https://tiles.example.com/{z}/{x}/{y}.png');
    click(buttonByText(document.body, '用这个地址'));
    expect(store.getState().device.detail).toEqual({ provider: 'custom', url: 'https://tiles.example.com/{z}/{x}/{y}.png', coord: 'wgs84' });
  });

  it('忘掉这台设备：先问一句，提醒还没寄出的改动，再清掉回到信封', async () => {
    const forgetDevice = vi.fn(async () => {});
    const { router } = setup({ forgetDevice, sync: { status: 'dirty', pending: 3 } });
    await settle();
    click(buttonByText(document.body, '忘掉这台设备'));
    expect(document.body.textContent).toContain('还有 3 个改动只在这台设备上');
    const confirm = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button, [role="dialog"] button')).find(
      (b) => b.textContent?.trim() === '忘掉这台设备',
    );
    click(confirm);
    await settle();
    expect(forgetDevice).toHaveBeenCalledTimes(1);
    expect(router.state.location.pathname).toBe('/');
  });

  it('只读设备：公开首页和口令写明为什么改不了', async () => {
    setup({ canWrite: false, sync: { status: 'readonly', pending: 0 } });
    await settle();
    expect(document.body.textContent).toContain('改不了公开首页');
    expect(document.body.textContent).toContain('换不了口令');
    expect(buttonByText(document.body, '更新公开首页')).toBeUndefined();
    expect(buttonByText(document.body, '现在同步')).toBeUndefined();
  });

  it('公开首页：只把勾上的写进 public.json，保留陈列和仓库信息', async () => {
    const savePublicConfig = vi.fn(async () => {});
    const { store } = setup({
      savePublicConfig,
      publicConfig: { schema: 1, featured: [{ id: 'x', key: 'k', title: '海边' }], repo: { owner: 'o', name: 'r', branch: 'main' } },
    });
    await settle();
    click(Array.from(document.querySelectorAll('label')).find((l) => l.textContent?.includes('在首页写上我们的称呼')));
    typeInto(labelled<HTMLInputElement>('首页上的一句话') ?? document.querySelector<HTMLInputElement>('input[placeholder^="把一起走过"]')!, '慢慢走');
    click(buttonByText(document.body, '更新公开首页'));
    await settle();
    expect(savePublicConfig).toHaveBeenCalledWith({
      schema: 1,
      names: ['山茶', '白鸽'],
      since: undefined,
      tagline: '慢慢走',
      featured: [{ id: 'x', key: 'k', title: '海边' }],
      repo: { owner: 'o', name: 'r', branch: 'main' },
    });
    expect(store.getState().index.couple.since).toBeUndefined();
  });
});
