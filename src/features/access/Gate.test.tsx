// @vitest-environment happy-dom
import { act, useEffect, useState } from 'react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/state/store';
import { cleanup, click, render } from '@/ui/testRender';
import { isUnlockedNow } from '@/features/home/opening';
import { Gate } from './Access';

// 只留 Gate 用到的两样：phase 与 boot。
vi.mock('@/state/store', async () => {
  const { create } = await import('zustand');
  return { useAppStore: create(() => ({ phase: 'locked', boot: async () => {} })) };
});
// 纸面世界地图会去取海岸线数据，这里用不上。
vi.mock('@/features/home/Desk', () => ({ Desk: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock('./Unlock', () => ({
  UnlockLetter: ({ onStart }: { onStart: () => void }) => <button type="button" onClick={onStart}>拆开</button>,
}));

afterEach(() => {
  cleanup();
  useAppStore.setState({ phase: 'locked' });
});

/** 记下页面第一次挂上时看到的地址和 state.from（外壳就是在第一次挂上时决定要不要播到达动画）。 */
function setup(start: string) {
  const mounts: { pathname: string; from: unknown }[] = [];
  function Probe() {
    const { pathname, state } = useLocation();
    const [first] = useState(() => ({ pathname, from: (state as { from?: unknown } | null)?.from }));
    useEffect(() => {
      mounts.push(first);
    }, [first]);
    return <p>页面</p>;
  }
  const router = createMemoryRouter(
    [
      {
        element: <Gate />,
        children: [
          { path: '/unlock', element: null },
          { path: '/atlas', element: <Probe /> },
          { path: '/e/:id', element: <Probe /> },
        ],
      },
    ],
    { initialEntries: [start] },
  );
  const { container } = render(<RouterProvider router={router} />);
  return { container, router, mounts };
}

async function unlockHere(container: HTMLElement) {
  click([...container.querySelectorAll('button')].find((b) => b.textContent === '拆开'));
  await act(async () => {
    useAppStore.setState({ phase: 'unlocked' });
  });
  await act(async () => {});
}

describe('Gate', () => {
  it('在口令页解开：去地图，地图第一次挂上时就带着 from: unlock', async () => {
    const { container, router, mounts } = setup('/unlock');
    await unlockHere(container);
    expect(router.state.location.pathname).toBe('/atlas');
    expect(mounts).toEqual([{ pathname: '/atlas', from: 'unlock' }]);
  });

  it('在深链接上解开：留在原处，页面只挂一次，而且挂上时就带着 from: unlock', async () => {
    const { container, router, mounts } = setup('/e/abc');
    await unlockHere(container);
    expect(router.state.location.pathname).toBe('/e/abc');
    expect(mounts).toEqual([{ pathname: '/e/abc', from: 'unlock' }]);
  });

  it('设备记住了、自己解开的不算到达：直接显示页面', async () => {
    useAppStore.setState({ phase: 'unlocked' });
    const { mounts } = setup('/e/abc');
    await act(async () => {});
    expect(mounts).toEqual([{ pathname: '/e/abc', from: undefined }]);
  });
});

describe('首页怎么知道这个标签页里解开了没有', () => {
  it('Gate 载入后，首页读到的是此刻的状态：解开是 true，锁上又变回 false', () => {
    useAppStore.setState({ phase: 'locked' });
    expect(isUnlockedNow()).toBe(false);
    useAppStore.setState({ phase: 'unlocked' });
    expect(isUnlockedNow()).toBe(true);
    useAppStore.setState({ phase: 'locked' });
    expect(isUnlockedNow()).toBe(false);
  });
});
