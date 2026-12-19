// @vitest-environment happy-dom
import { act } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setClockForTests } from '@/model/clock';
import { addMedia, addVisit, createExperience, createPlace, createWish, upsertVoice } from '@/model/ops';
import { emptyIndex, type AtlasIndex } from '@/model/types';
import { ToastProvider } from '@/ui';
import { buttonByText, cleanup, click, render, settle, typeInto } from '@/ui/testRender';
import { DRAFT_DEBOUNCE_MS } from './useAutosave';
import { fakeAtlas } from './testAtlas';
import { Editor } from './Editor';
import { SEAL_MS } from './LetterFrame';
import { WhenLine } from './WhenLine';

const holder = vi.hoisted(() => ({ store: undefined as undefined | (() => unknown) }));
vi.mock('@/app/atlas', () => ({ useAtlas: () => holder.store!() }));

const NOW = '2026-12-19T08:00:00.000Z';

beforeEach(() => {
  setClockForTests(() => NOW);
  // 减少动态效果：收好以后直接翻到故事页，不等盖戳动画。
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

function setup(index: AtlasIndex, path: string | string[], fake = fakeAtlas(index)) {
  holder.store = fake.store;
  const entries = Array.isArray(path) ? path : [path];
  const router = createMemoryRouter(
    [
      { path: '/new', element: <Editor /> },
      { path: '/e/:id/edit', element: <Editor /> },
      { path: '/e/:id', element: <p>故事页</p> },
      { path: '/atlas', element: <p>地图</p> },
      { path: '/wishes', element: <p>心愿</p> },
    ],
    { initialEntries: entries, initialIndex: entries.length - 1 },
  );
  const view = render(
    <ToastProvider>
      <RouterProvider router={router} />
    </ToastProvider>,
  );
  return { ...fake, router, view };
}

function submit(container: HTMLElement) {
  const form = container.querySelector('form')!;
  act(() => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
}

const voiceBox = (root: ParentNode) => root.querySelector<HTMLTextAreaElement>('textarea[aria-label="山茶写的话"]')!;

describe('写一段', () => {
  it('只写字就能收好：不建空到访，清掉草稿，翻到这段故事', async () => {
    const index = emptyIndex(NOW, ['山茶', '白鸽']);
    const t = setup(index, '/new');
    await settle();
    const save = buttonByText(document.body, '收好这一页')!;
    expect(save.disabled).toBe(true);
    typeInto(voiceBox(document), '今天一起把阳台的花换了盆');
    expect(save.disabled).toBe(false);
    submit(t.view.container);
    await settle();
    const after = t.store.getState().index;
    const [exp] = Object.values(after.experiences);
    expect(exp).toBeDefined();
    expect(Object.keys(after.visits)).toHaveLength(0);
    expect(Object.values(after.voices)[0]).toMatchObject({ author: 'a', text: '今天一起把阳台的花换了盆' });
    expect(t.router.state.location.pathname).toBe(`/e/${exp!.id}`);
    expect(t.calls).toContain('clear:new:home');
  });

  it('附近去过的地方只是建议：不点就不写进记录；点了「今天」才有时间', async () => {
    const index = emptyIndex(NOW, ['山茶', '白鸽']);
    const place = createPlace(index, { name: '巷口的面馆' }, 'a');
    const old = createExperience(index, { title: '' }, 'a');
    addVisit(index, old.id, { placeId: place.id }, 'a');
    const t = setup(index, '/new');
    await settle();
    expect(document.body.textContent).toContain('巷口的面馆');
    click(buttonByText(document.body, '今天'));
    typeInto(voiceBox(document), '下雪了');
    submit(t.view.container);
    await settle();
    const after = t.store.getState().index;
    const exp = Object.values(after.experiences).find((e) => e.id !== old.id)!;
    expect(exp.visitIds).toEqual([]);
    expect(exp.time).toEqual({ start: { value: '2026-12-19' } });
  });

  it('?place= 预先采纳这个地方', async () => {
    const index = emptyIndex(NOW, ['山茶', '白鸽']);
    const place = createPlace(index, { name: '海边' }, 'a');
    const t = setup(index, `/new?place=${place.id}`);
    await settle();
    const chip = document.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')!;
    expect(chip.textContent).toContain('海边');
    typeInto(voiceBox(document), '风很大');
    submit(t.view.container);
    await settle();
    const visits = Object.values(t.store.getState().index.visits);
    expect(visits).toHaveLength(1);
    expect(visits[0]!.placeId).toBe(place.id);
  });

  it('写到一半的草稿：再打开时可以接着写，也可以重新开始', async () => {
    const index = emptyIndex(NOW, ['山茶', '白鸽']);
    const first = setup(index, '/new');
    await settle();
    typeInto(voiceBox(document), '写到一半');
    await vi.waitFor(() => expect(first.drafts.has('new:home')).toBe(true), { timeout: DRAFT_DEBOUNCE_MS * 4 });
    first.view.unmount();

    const again = setup(index, '/new', { store: first.store, drafts: first.drafts, calls: first.calls });
    await settle();
    expect(document.body.textContent).toContain('上次没写完的还在');
    click(buttonByText(document.body, '接着写'));
    expect(voiceBox(document).value).toBe('写到一半');
    again.view.unmount();

    setup(index, '/new', { store: first.store, drafts: first.drafts, calls: first.calls });
    await settle();
    click(buttonByText(document.body, '重新开始'));
    await settle();
    expect(voiceBox(document).value).toBe('');
    expect(first.drafts.has('new:home')).toBe(false);
  });

  it('收起时草稿已经存好，并告诉人一声', async () => {
    const index = emptyIndex(NOW, ['山茶', '白鸽']);
    const t = setup(index, '/new');
    await settle();
    typeInto(voiceBox(document), '先写这么多');
    click(buttonByText(document.body, '收起'));
    await settle();
    expect(t.drafts.has('new:home')).toBe(true);
    expect(t.router.state.location.pathname).toBe('/atlas');
    expect(document.body.textContent).toContain('草稿已经替你收好了');
  });

  it('从心愿进来：标题先填好心愿的名字，但什么都没写就不存草稿、不能收好，收起时也不说替你收好了', async () => {
    const index = emptyIndex(NOW, ['山茶', '白鸽']);
    const wish = createWish(index, { title: '一起去看海' }, 'a');
    const t = setup(index, ['/wishes', `/new?wish=${wish.id}`]);
    await settle();
    const title = document.querySelector<HTMLInputElement>('input[aria-label="这段回忆的名字，可以不写"]')!;
    expect(title.value).toBe('一起去看海');
    expect(buttonByText(document.body, '收好这一页')!.disabled).toBe(true);
    await act(() => new Promise((resolve) => setTimeout(resolve, DRAFT_DEBOUNCE_MS + 100)));
    expect(t.calls.filter((c) => c.startsWith('save:'))).toEqual([]);
    click(buttonByText(document.body, '收起'));
    await settle();
    expect(t.router.state.location.pathname).toBe('/wishes');
    expect(t.drafts.size).toBe(0);
    expect(document.body.textContent).not.toContain('草稿已经替你收好了');
  });

  it('写字的地方在时间、地点前面；标题的占位不会长到手机上放不下', async () => {
    const index = emptyIndex(NOW, ['山茶', '白鸽']);
    setup(index, '/new');
    await settle();
    const voice = voiceBox(document);
    const when = document.querySelector('[role="group"][aria-label="什么时候"]')!;
    expect(voice.compareDocumentPosition(when) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const title = document.querySelector<HTMLInputElement>('input[aria-label="这段回忆的名字，可以不写"]')!;
    expect(title.placeholder).toBe('起个名字（可以不写）');
  });

  it('盖戳的时候按了返回：动画放完也不会把回到的那一页换掉', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const index = emptyIndex(NOW, ['山茶', '白鸽']);
    const t = setup(index, ['/wishes', '/new']);
    await settle();
    typeInto(voiceBox(document), '在海边');
    submit(t.view.container);
    expect(document.body.textContent).toContain('收好了');
    await act(async () => {
      await t.router.navigate(-1);
    });
    expect(t.router.state.location.pathname).toBe('/wishes');
    await act(() => new Promise((resolve) => setTimeout(resolve, SEAL_MS + 100)));
    expect(t.router.state.location.pathname).toBe('/wishes');
    expect(Object.keys(t.store.getState().index.experiences)).toHaveLength(1);
  });
});

describe('时间邮戳', () => {
  it('文件名里的日期：签上只写日期，来历写在下面一行，窄屏也看得到日子', () => {
    const view = render(
      <WhenLine hints={[{ value: '2026-11-05' }]} onChoose={() => undefined} />,
    );
    const chip = [...view.container.querySelectorAll('button[aria-pressed]')].find((b) => b.textContent?.includes('2026'))!;
    const [label, detail] = [...chip.querySelectorAll('span > span')].map((x) => x.textContent);
    expect(label).toBe('2026 年 11 月 5 日左右');
    expect(detail).toBe('文件名里的日期，可能是保存日期');
  });
});

describe('修改', () => {
  function story() {
    const index = emptyIndex(NOW, ['山茶', '白鸽']);
    const exp = createExperience(index, { title: '去海边' }, 'a');
    addVisit(index, exp.id, {}, 'a');
    upsertVoice(index, { kind: 'experience', id: exp.id }, 'b', '那天风很大');
    return { index, exp };
  }

  it('对方写的只读；改了标题再收好', async () => {
    const { index, exp } = story();
    const t = setup(index, `/e/${exp.id}/edit`);
    await settle();
    expect(document.body.textContent).toContain('这是白鸽写的');
    expect(document.body.textContent).toContain('那天风很大');
    const save = buttonByText(document.body, '收好改动')!;
    expect(save.disabled).toBe(true);
    const title = document.querySelector<HTMLInputElement>('input[aria-label="这段回忆的名字，可以不写"]')!;
    expect(title.value).toBe('去海边');
    typeInto(title, '海边的风');
    submit(t.view.container);
    await settle();
    expect(t.store.getState().index.experiences[exp.id]!.title).toBe('海边的风');
    expect(t.router.state.location.pathname).toBe(`/e/${exp.id}`);
    expect(t.calls).toContain(`clear:edit:${exp.id}`);
  });

  it('有没收好的改动时离开要确认', async () => {
    const { index, exp } = story();
    const t = setup(index, `/e/${exp.id}/edit`);
    await settle();
    typeInto(document.querySelector<HTMLInputElement>('input[aria-label="这段回忆的名字，可以不写"]')!, '改了一半');
    click(buttonByText(document.body, '收起'));
    await settle();
    expect(document.body.textContent).toContain('还没收好，先离开吗？');
    expect(t.router.state.location.pathname).toBe(`/e/${exp.id}/edit`);
    click(buttonByText(document.body, '先离开'));
    await settle();
    expect(t.router.state.location.pathname).toBe(`/e/${exp.id}`);
    expect(t.store.getState().index.experiences[exp.id]!.title).toBe('去海边');
  });

  it('删掉的一站上，编辑期间另一个人放了照片：收好前再问一句，选留下就不删', async () => {
    const index = emptyIndex(NOW, ['山茶', '白鸽']);
    const exp = createExperience(index, { title: '两地' }, 'a');
    const pier = createPlace(index, { name: '码头' }, 'a');
    const lake = createPlace(index, { name: '湖边' }, 'a');
    addVisit(index, exp.id, { placeId: pier.id }, 'a');
    const v2 = addVisit(index, exp.id, { placeId: lake.id }, 'a');
    const t = setup(index, `/e/${exp.id}/edit`);
    await settle();
    // 这一站在编辑器里没有照片，直接拿掉。
    click(document.querySelector('button[aria-label="「湖边」这一站的更多操作"]'));
    click([...document.querySelectorAll('[role="menuitem"]')].find((el) => el.textContent?.includes('删掉这一站')));
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    // 另一台设备同步进来：往这一站放了一张照片。
    let theirs = '';
    act(() => {
      t.store.getState().mutate((d) => {
        theirs = addMedia(d, {
          visitId: v2.id, kind: 'image', width: 4, height: 3, takenAtSource: 'unknown',
          variants: { thumb: { id: 'bt', size: 1, mime: 'image/jpeg' }, view: { id: 'bv', size: 1, mime: 'image/jpeg' } },
        }, 'b').id;
      });
    });
    submit(t.view.container);
    await settle();
    const dialog = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
    expect(dialog.textContent).toContain('这些也一起删掉？');
    expect(dialog.textContent).toContain('删掉的那一站上还有 1 张照片');
    expect(t.store.getState().index.visits[v2.id]).toBeDefined();
    click(buttonByText(dialog, '留下那一站'));
    await settle();
    expect(document.querySelector('button[aria-label="「湖边」这一站的更多操作"]')).toBeTruthy();
    expect(t.router.state.location.pathname).toBe(`/e/${exp.id}/edit`);
    expect(t.store.getState().index.media[theirs]).toBeDefined();
  });

  it('删掉的一站上的照片和话，同意一起删掉就照做', async () => {
    const index = emptyIndex(NOW, ['山茶', '白鸽']);
    const exp = createExperience(index, { title: '两地' }, 'a');
    const pier = createPlace(index, { name: '码头' }, 'a');
    const lake = createPlace(index, { name: '湖边' }, 'a');
    addVisit(index, exp.id, { placeId: pier.id }, 'a');
    const v2 = addVisit(index, exp.id, { placeId: lake.id }, 'a');
    upsertVoice(index, { kind: 'visit', id: v2.id }, 'b', '湖边的长椅');
    const t = setup(index, `/e/${exp.id}/edit`);
    await settle();
    click(document.querySelector('button[aria-label="「湖边」这一站的更多操作"]'));
    click([...document.querySelectorAll('[role="menuitem"]')].find((el) => el.textContent?.includes('删掉这一站')));
    // 写在这一站的话编辑器里看不到，删之前要说。
    const first = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
    expect(first.textContent).toContain('连同这一站的 1 段话');
    click(buttonByText(first, '删掉这一站'));
    await settle();
    submit(t.view.container);
    await settle();
    // 已经同意过的不再问。
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(t.store.getState().index.visits[v2.id]).toBeUndefined();
    expect(Object.values(t.store.getState().index.voices)).toEqual([]);
  });

  it('找不到这段回忆时说清楚', async () => {
    setup(emptyIndex(NOW), '/e/nope/edit');
    await settle();
    expect(document.body.textContent).toContain('找不到这段回忆');
  });
});
