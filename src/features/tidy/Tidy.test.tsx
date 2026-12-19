// @vitest-environment happy-dom
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setClockForTests } from '@/model/clock';
import { addVisit, createExperience, createPlace } from '@/model/ops';
import { experienceTime } from '@/model/queries';
import { emptyIndex, type AtlasIndex } from '@/model/types';
import { ToastProvider } from '@/ui';
import { buttonByText, cleanup, click, render, settle, typeInto } from '@/ui/testRender';
import { fakeAtlas } from '../editor/testAtlas';
import { Tidy } from './Tidy';

const holder = vi.hoisted(() => ({ store: undefined as undefined | (() => unknown) }));
vi.mock('@/app/atlas', () => ({ useAtlas: () => holder.store!() }));

const NOW = '2026-12-19T08:00:00.000Z';

beforeEach(() => {
  setClockForTests(() => NOW);
  localStorage.clear();
  // 减少动态效果：补好的那件立刻拿掉，不等淡出。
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

function setup(index: AtlasIndex, fake = fakeAtlas(index)) {
  holder.store = fake.store;
  const router = createMemoryRouter(
    [
      { path: '/tidy', element: <Tidy /> },
      { path: '/e/:id', element: <p>故事页</p> },
    ],
    { initialEntries: ['/tidy'] },
  );
  const view = render(
    <ToastProvider>
      <RouterProvider router={router} />
    </ToastProvider>,
  );
  return { ...fake, view };
}

function undatedOnly() {
  const index = emptyIndex(NOW, ['山茶', '白鸽']);
  const exp = createExperience(index, { title: '冬天的海' }, 'a');
  return { index, exp };
}

describe('待整理', () => {
  it('补上时间后这一件拿掉；全部补完说「都整理好了」，还能撤销', async () => {
    const { index, exp } = undatedOnly();
    const t = setup(index);
    await settle();
    expect(document.body.textContent).toContain('时间待补的回忆');
    expect(document.body.textContent).toContain('冬天的海');

    click(buttonByText(document.body, '补个时间'));
    const save = buttonByText(document.body, '记下这个时间')!;
    expect(save.disabled).toBe(true);
    typeInto(document.querySelector<HTMLInputElement>('input[aria-label="年"]')!, '2019');
    expect(save.disabled).toBe(false);
    click(save);
    await settle();

    const after = t.store.getState().index;
    expect(after.experiences[exp.id]!.time.start?.value).toBe('2019');
    expect(experienceTime(after, after.experiences[exp.id]!)).toBeDefined();
    expect(document.body.textContent).not.toContain('冬天的海');
    expect(document.body.textContent).toContain('都整理好了');

    click(buttonByText(document.body, '撤销'));
    await settle();
    expect(t.store.getState().index.experiences[exp.id]!.time.start).toBeUndefined();
    expect(document.body.textContent).toContain('冬天的海');
  });

  it('「先放着」只记在这台设备上：不改记录，再打开也还放着，可以都拿出来', async () => {
    const { index } = undatedOnly();
    const t = setup(index);
    await settle();
    click(buttonByText(document.body, '先放着'));
    await settle();
    expect(t.store.getState().index).toBe(index);
    expect(document.body.textContent).not.toContain('冬天的海');
    expect(document.body.textContent).toContain('剩下的都先放着了');

    cleanup();
    setup(index);
    await settle();
    expect(document.body.textContent).toContain('剩下的都先放着了');
    click(buttonByText(document.body, '都拿出来'));
    await settle();
    expect(document.body.textContent).toContain('冬天的海');
  });

  it('没有地点的到访：建议的地方点了才归进去', async () => {
    const index = emptyIndex(NOW, ['山茶', '白鸽']);
    const place = createPlace(index, { name: '巷口的面馆' }, 'a');
    const old = createExperience(index, { title: '第一碗面' }, 'a');
    addVisit(index, old.id, { placeId: place.id, time: { start: { value: '2025-03-02' } } }, 'a');
    const exp = createExperience(index, { title: '下雨那天' }, 'a');
    const visit = addVisit(index, exp.id, { time: { start: { value: '2026-11-08' } } }, 'a');
    const t = setup(index);
    await settle();

    const section = document.querySelector<HTMLElement>('section[aria-labelledby="tidy-placeless"]')!;
    expect(section.textContent).toContain('下雨那天');
    const chip = Array.from(section.querySelectorAll('button')).find((b) => b.textContent?.includes('巷口的面馆'));
    expect(chip?.getAttribute('aria-pressed')).toBe('false');
    // 只是摆出来，没有写进记录
    expect(t.store.getState().index.visits[visit.id]!.placeId).toBeUndefined();

    click(chip);
    await settle();
    expect(t.store.getState().index.visits[visit.id]!.placeId).toBe(place.id);
    expect(document.querySelector('section[aria-labelledby="tidy-placeless"]')).toBeNull();
  });
});
