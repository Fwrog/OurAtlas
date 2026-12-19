// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addVisit, createExperience, createPlace, createWish, fulfilWish } from '@/model/ops';
import { emptyIndex } from '@/model/types';
import { cleanup, click, settle, typeInto } from '@/ui/testRender';
import { byText, renderRoutes } from '../places/testPage';
import { resetStore, useAppStore } from '../places/testStore';
import { experienceChoices, sortWishes } from './wishBook';
import { Wishes } from './Wishes';

vi.mock('@/state/store', () => import('../places/testStore'));

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

function library() {
  const d = emptyIndex('2024-01-01T00:00:00.000Z', ['山茶', '白鸽']);
  const sea = createPlace(d, { name: '海边' }, 'a');
  const sunrise = createWish(d, { title: '去海边看日出', placeId: sea.id, note: '明年春天' }, 'b');
  const snow = createWish(d, { title: '一起看一场雪' }, 'a');
  const morning = createExperience(d, { title: '海边的早晨', time: { start: { value: '2024-10-02' } } }, 'a');
  addVisit(d, morning.id, { placeId: sea.id }, 'a');
  const other = createExperience(d, { title: '楼下的面馆', time: { start: { value: '2024-11' } } }, 'b');
  addVisit(d, other.id, {}, 'b');
  return { d, sea, sunrise, snow, morning, other };
}

const routes = [
  { path: '/wishes', element: <Wishes /> },
  { path: '/new', element: <p>写一段</p> },
];

function openMenu(title: string) {
  click(document.querySelector(`button[aria-label="「${title}」的更多操作"]`));
}

describe('心愿页', () => {
  it('每个心愿是一个还没盖戳的邮票位：手写的心愿、地点、想在什么时候、谁许的', async () => {
    const { d } = library();
    resetStore(d);
    const { container, title } = renderRoutes(routes, '/wishes');
    await settle();
    expect(title.textContent).toBe('心愿');
    const item = byText(container, 'h3', '去海边看日出')!.closest('li')!;
    expect(item.textContent).toContain('海边');
    expect(item.textContent).toContain('明年春天');
    expect(item.textContent).toContain('白鸽许于');
    expect(item.querySelector('[data-variant="wish"]')).not.toBeNull();
  });

  it('实现了：挑一段写过的回忆盖上戳，「当时想的」和「后来真的」放在一起；再标记为没实现可以撤回', async () => {
    const { d, sunrise, morning } = library();
    resetStore(d);
    const { container } = renderRoutes(routes, '/wishes');
    await settle();

    openMenu('去海边看日出');
    click(byText(document.body, '[role="menuitem"]', '已经写过那段回忆'));
    const picker = document.querySelector('[role="dialog"]')!;
    // 去过心愿那个地方的排在前面
    const rows = Array.from(picker.querySelectorAll('ul button'));
    expect(rows[0]!.textContent).toContain('海边的早晨');
    expect(rows[0]!.textContent).toContain('去过海边');
    click(rows[0]);
    await settle();

    expect(useAppStore.getState().index!.wishes[sunrise.id]!.fulfilledBy).toEqual([morning.id]);
    const done = byText(container, 'h2', '实现了的')!.closest('section')!;
    expect(done.textContent).toContain('当时想的');
    expect(done.textContent).toContain('后来真的');
    expect(done.textContent).toContain('2024 年 10 月 2 日实现了');
    expect(done.querySelector(`a[href="/e/${morning.id}"], a[href="#/e/${morning.id}"]`)).not.toBeNull();

    openMenu('去海边看日出');
    click(byText(document.body, '[role="menuitem"]', '标记为没实现'));
    await settle();
    expect(useAppStore.getState().index!.wishes[sunrise.id]!.fulfilledBy).toBeUndefined();
    expect(byText(container, 'h2', '实现了的')).toBeUndefined();

    click(byText(document.body, 'button', '撤回'));
    await settle();
    expect(useAppStore.getState().index!.wishes[sunrise.id]!.fulfilledBy).toEqual([morning.id]);
  });

  it('「实现了，写下来」带着心愿和地点去写一段', async () => {
    const { d, sunrise, sea } = library();
    resetStore(d);
    const { router } = renderRoutes(routes, '/wishes');
    await settle();
    openMenu('去海边看日出');
    click(byText(document.body, '[role="menuitem"]', '实现了，写下来'));
    await settle();
    expect(router.state.location.pathname).toBe('/new');
    expect(router.state.location.search).toBe(`?wish=${sunrise.id}&place=${sea.id}`);
  });

  it('许一个心愿：写一句就能记下，新称呼的地方在记下时才建', async () => {
    const { d } = library();
    resetStore(d, 'a');
    const { container } = renderRoutes(routes, '/wishes');
    await settle();
    click(byText(container, 'button', '许一个心愿'));
    const letter = container.querySelector<HTMLFormElement>('form[aria-label="许一个心愿"]')!;
    typeInto(letter.querySelector<HTMLInputElement>('input[placeholder="比如：坐最早一班车去看海"]')!, '去看一次极光');

    click(byText(letter, 'button', '加上地方，可以不填'));
    const picker = document.querySelector<HTMLElement>('[role="dialog"]')!;
    typeInto(picker.querySelector<HTMLInputElement>('input[type="search"]')!, '特罗姆瑟');
    click(Array.from(picker.querySelectorAll('button')).find((b) => b.textContent?.includes('新起一个地方')));
    expect(letter.textContent).toContain('会作为一个新地方记进地方簿');
    expect(Object.values(useAppStore.getState().index!.places).some((p) => p.name === '特罗姆瑟')).toBe(false);

    typeInto(letter.querySelector<HTMLInputElement>('input[placeholder="比如：明年春天，可以不填"]')!, '三十岁以前');
    click(byText(letter, 'button', '记下这个心愿'));
    await settle();

    const index = useAppStore.getState().index!;
    const wish = Object.values(index.wishes).find((w) => w.title === '去看一次极光')!;
    expect(wish.createdBy).toBe('a');
    expect(wish.note).toBe('三十岁以前');
    expect(index.places[wish.placeId!]!.name).toBe('特罗姆瑟');
    expect(index.places[wish.placeId!]!.geo).toBeUndefined();
  });

  it('删掉要确认', async () => {
    const { d, snow } = library();
    resetStore(d);
    renderRoutes(routes, '/wishes');
    await settle();
    openMenu('一起看一场雪');
    click(byText(document.body, '[role="menuitem"]', '删掉这个心愿'));
    const confirm = document.querySelector('[role="alertdialog"]')!;
    expect(confirm.textContent).toContain('删掉后不能恢复');
    expect(useAppStore.getState().index!.wishes[snow.id]).toBeDefined();
    click(byText(confirm, 'button', '删掉这个心愿'));
    await settle();
    expect(useAppStore.getState().index!.wishes[snow.id]).toBeUndefined();
  });

  it('一个心愿也没有时：一句邀请加一个操作', async () => {
    resetStore(emptyIndex('2024-01-01T00:00:00.000Z'));
    const { container } = renderRoutes(routes, '/wishes');
    await settle();
    expect(container.textContent).toContain('下一次，想一起去哪里？');
    click(byText(container, 'button', '许一个心愿'));
    expect(container.querySelector('form[aria-label="许一个心愿"]')).not.toBeNull();
  });
});

describe('心愿的顺序与候选', () => {
  it('没实现的在前，各自最近许下的在前', () => {
    const { d, sunrise, snow, morning } = library();
    fulfilWish(d, sunrise.id, morning.id, 'a');
    expect(sortWishes(d, Object.values(d.wishes)).map((w) => w.id)).toEqual([snow.id, sunrise.id]);
    // 挂着的回忆已经不在了：算没实现，和别的没实现的一起按许下的先后排
    const older = { ...d.wishes[snow.id]!, createdAt: '2024-02-01T00:00:00.000Z' };
    const newer = { ...d.wishes[sunrise.id]!, fulfilledBy: ['gone'], createdAt: '2024-03-01T00:00:00.000Z' };
    expect(sortWishes(d, [older, newer]).map((w) => w.id)).toEqual([sunrise.id, snow.id]);
  });

  it('挑回忆时去过那个地方的在前，已经挂上的不再列出，可以按地名找', () => {
    const { d, sunrise, morning, other } = library();
    const wish = d.wishes[sunrise.id]!;
    expect(experienceChoices(d, wish).map((c) => c.experience.id)).toEqual([morning.id, other.id]);
    expect(experienceChoices(d, { ...wish, fulfilledBy: [morning.id] }).map((c) => c.experience.id)).toEqual([other.id]);
    expect(experienceChoices(d, wish, '海边').map((c) => c.experience.id)).toEqual([morning.id]);
  });
});
