// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addVisit, createExperience, createPlace, createWish } from '@/model/ops';
import { emptyIndex } from '@/model/types';
import type { GeoSearchResult } from '@/map/types';
import { cleanup, click, settle, typeInto } from '@/ui/testRender';
import { PlaceDetail, PlaceEditor, Places } from './Places';
import { byText, renderRoutes } from './testPage';
import { resetStore, useAppStore } from './testStore';

vi.mock('@/state/store', () => import('./testStore'));

// 地图换成一个按钮：点一下 = 在地图上点了 (30.2431, 120.1502)。
vi.mock('@/map/MapCanvas', () => ({
  default: ({ onMapClick }: { onMapClick?: (p: { lat: number; lng: number }) => void }) => (
    <button type="button" onClick={() => onMapClick?.({ lat: 30.2431, lng: 120.1502 })}>
      假地图
    </button>
  ),
}));

const westLake: GeoSearchResult = {
  name: '西湖',
  label: '西湖，杭州，浙江，中国',
  point: { lat: 30.2425, lng: 120.1495 },
  precision: 'district',
  area: { country: '中国', region: '浙江', city: '杭州', district: '西湖区' },
};
vi.mock('@/map/geocode', () => ({
  GeocodeError: class GeocodeError extends Error {},
  searchPlaces: vi.fn(async () => [westLake]),
}));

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

/** 「躲雨的小店」没有坐标：2019 年春天躲雨、2021 年生日、还有一次时间待补。另有一个「雨棚下的小店」。 */
function library() {
  const d = emptyIndex('2024-01-01T00:00:00.000Z', ['山茶', '白鸽']);
  const shop = createPlace(d, { name: '躲雨的小店' }, 'a');
  const twin = createPlace(d, { name: '雨棚下的小店', area: { city: '杭州' } }, 'b');
  const rain = createExperience(d, { title: '第一次躲雨', time: { start: { value: '2019', season: 'spring' } } }, 'a');
  addVisit(d, rain.id, { placeId: shop.id }, 'a');
  const birthday = createExperience(d, { title: '她的生日', time: { start: { value: '2021-10-12' } } }, 'b');
  addVisit(d, birthday.id, { placeId: shop.id }, 'b');
  const again = createExperience(d, { title: '又路过' }, 'a');
  addVisit(d, again.id, { placeId: shop.id }, 'a');
  createWish(d, { title: '再去躲一次雨', placeId: shop.id }, 'b');
  return { d, shop, twin, rain, birthday, again };
}

const routes = [
  { path: '/places', element: <Places /> },
  { path: '/p/:id', element: <PlaceDetail /> },
];

describe('一个地方：这些年', () => {
  it('每年一叠明信片，按年份排；时间待补的放最后', async () => {
    const { d, shop, rain } = library();
    resetStore(d);
    const { container, title, mapFocus } = renderRoutes(routes, `/p/${shop.id}`);
    await settle();

    expect(title.textContent).toBe('躲雨的小店');
    const years = Array.from(container.querySelectorAll('h2')).map((h) => h.textContent?.trim());
    expect(years.filter((t) => /年$|时间待补/.test(t ?? ''))).toEqual(['2019 年', '2021 年', '时间待补']);
    expect(container.textContent).toContain('补上以后，会放进对应的那一年');
    // 最早那张写着「第一次来这里」，点开去那段回忆
    expect(container.textContent).toContain('第一次来这里');
    expect(container.querySelector(`a[href="#/e/${rain.id}"], a[href="/e/${rain.id}"]`)).not.toBeNull();
    // 没有坐标：说明白，并给一个放上地图的入口
    expect(container.textContent).toContain('还没放上地图');
    expect(byText(container, 'button', '放上地图')).toBeDefined();
    // 唯一的酒红按钮：在这里再记一笔
    expect(byText(container, 'a', '在这里再记一笔')?.getAttribute('href')).toContain(`/new?place=${shop.id}`);
    // 心愿是一个虚线邮票位
    expect(container.textContent).toContain('再去躲一次雨');
    expect(mapFocus.current).toEqual({ placeIds: [shop.id] });
  });

  it('地方不在了（合并或删掉）时说明白，给一条回去的路', async () => {
    resetStore(library().d);
    const { container } = renderRoutes(routes, '/p/nope');
    await settle();
    expect(container.textContent).toContain('这个地方已经不在了');
    expect(byText(container, 'a', '回到地方簿')).toBeDefined();
  });
});

describe('一个地方：合并', () => {
  it('挑好目标、确认之后，到访和心愿都挪过去，并跳到目标地方', async () => {
    const { d, shop, twin } = library();
    resetStore(d);
    const { actions, router } = renderRoutes(routes, `/p/${shop.id}`);
    await settle();

    click(actions.querySelector('button[aria-label="这个地方的更多操作"]'));
    click(byText(document.body, '[role="menuitem"]', '合并到另一个地方'));
    const picker = document.querySelector('[role="dialog"]')!;
    expect(picker.textContent).toContain('合并到哪个地方？');
    click(Array.from(picker.querySelectorAll('button')).find((b) => b.textContent?.startsWith('雨棚下的小店')));

    const confirm = document.querySelector('[role="alertdialog"]')!;
    expect(confirm.textContent).toContain('「躲雨的小店」的 3 次到访和 1 个心愿都会挪到「雨棚下的小店」');
    expect(confirm.textContent).toContain('合并之后不能再拆开');
    click(byText(confirm, 'button', '并进「雨棚下的小店」'));
    await settle();

    expect(router.state.location.pathname).toBe(`/p/${twin.id}`);
    const index = useAppStore.getState().index!;
    expect(index.places[shop.id]).toBeUndefined();
    expect(Object.values(index.visits).every((v) => v.placeId === twin.id)).toBe(true);
    expect(Object.values(index.wishes)[0]!.placeId).toBe(twin.id);
    expect(index.places[twin.id]!.aliases).toContain('躲雨的小店');
  });

  it('不确认就什么也不变', async () => {
    const { d, shop } = library();
    resetStore(d);
    const { actions, router } = renderRoutes(routes, `/p/${shop.id}`);
    await settle();
    click(actions.querySelector('button[aria-label="这个地方的更多操作"]'));
    click(byText(document.body, '[role="menuitem"]', '合并到另一个地方'));
    click(Array.from(document.querySelectorAll('[role="dialog"] button')).find((b) => b.textContent?.startsWith('雨棚下的小店')));
    click(byText(document.querySelector('[role="alertdialog"]')!, 'button', '先不了'));
    await settle();
    expect(router.state.location.pathname).toBe(`/p/${shop.id}`);
    expect(useAppStore.getState().index!.places[shop.id]).toBeDefined();
  });
});

describe('修改地方', () => {
  it('搜索后在地图上微调：行政区留着，精度是「就是这里」', async () => {
    const { d } = library();
    resetStore(d, 'a', { geocoder: 'photon' });
    const created = vi.fn();
    renderRoutes([{ path: '/places', element: <PlaceEditor onClose={() => {}} onCreated={created} /> }], '/places');
    await settle();

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    typeInto(dialog.querySelector<HTMLInputElement>('input[placeholder="比如：第一次一起躲雨的小店"]')!, '湖边的长椅');
    typeInto(dialog.querySelector<HTMLInputElement>('input[aria-label="按地名或地址找"]')!, '西湖');
    click(byText(dialog, 'button', '找'));
    await settle();
    click(Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent?.includes('西湖，杭州')));
    expect(byText(dialog, 'button', '这一片')?.getAttribute('aria-pressed')).toBe('true');

    click(byText(dialog, 'button', '假地图'));
    expect(byText(dialog, 'button', '就是这里')?.getAttribute('aria-pressed')).toBe('true');
    expect(dialog.textContent).toContain('图钉在地图上点的位置');

    click(byText(document.body, 'button', '保存这个地方'));
    expect(created).toHaveBeenCalledTimes(1);
    const place = created.mock.calls[0]![0];
    expect(place.name).toBe('湖边的长椅');
    expect(place.area).toEqual(westLake.area);
    expect(place.geo).toEqual({ point: { lat: 30.2431, lng: 120.1502 }, precision: 'exact', source: 'map' });
  });

  it('没有坐标也能记下；别名和分享上限用白话选', async () => {
    resetStore(library().d);
    const created = vi.fn();
    renderRoutes([{ path: '/places', element: <PlaceEditor onClose={() => {}} onCreated={created} /> }], '/places');
    await settle();
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    typeInto(dialog.querySelector<HTMLInputElement>('input[placeholder="比如：第一次一起躲雨的小店"]')!, '外婆家');
    typeInto(dialog.querySelector<HTMLInputElement>('input[placeholder^="比如：老地方"]')!, '老房子，');
    // 「隐去位置」只是不写在哪：提示里说清楚照片和写下的话仍会跟着回忆寄出。
    expect(dialog.textContent).not.toContain('不要出现在分享里');
    expect(dialog.textContent).toContain('在这里拍的照片和写下的话，还是会跟着回忆一起寄出');
    click(byText(dialog, 'button', '隐去位置'));
    click(byText(document.body, 'button', '保存这个地方'));
    const place = created.mock.calls[0]![0];
    expect(place.geo).toBeUndefined();
    expect(place.aliases).toEqual(['老房子']);
    expect(place.shareCap).toBe('hidden');
  });
});

describe('地方簿', () => {
  it('按最近去过和按城市分组，没写城市的放最后；没坐标的邮票有小标记', async () => {
    const { d } = library();
    resetStore(d);
    const { container, router } = renderRoutes(routes, '/places');
    await settle();
    expect(Array.from(container.querySelectorAll('h2')).map((h) => h.textContent)).toEqual(['最近去过的', '还没写过回忆的']);
    expect(container.textContent).toContain('还没放上地图');

    click(byText(container, 'label', '按城市') ?? byText(container, 'button', '按城市'));
    await settle();
    expect(router.state.location.search).toBe('?by=city');
    expect(Array.from(container.querySelectorAll('h2')).map((h) => h.textContent)).toEqual(['杭州', '没写城市']);
  });
});
