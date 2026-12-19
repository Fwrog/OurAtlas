// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { addVisit, createAlbum, createPlace, upsertShare, upsertVoice } from '@/model/ops';
import type { AtlasIndex, Share } from '@/model/types';
import { buttonByText, cleanup, click, typeInto } from '@/ui/testRender';
import { Story } from './Story';
import { day, library, photo, story } from './fixtures';
import { current, open, unlock } from './testApp';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

function show(id: string, entries = ['/time', `/e/${id}`]) {
  return open([
    { path: '/e/:id', element: <Story /> },
    { path: '/time', element: <p>时间线</p> },
    { path: '/e/:id/edit', element: <p>修改</p> },
  ], entries, { sheet: true });
}

describe('一段故事', () => {
  it('只有对方写了：显示 TA 的字，我这边是一张可以直接写的信纸，不显示「等…来写」', () => {
    const d = library();
    const { experience } = story(d, { title: '那天一起躲的雨', time: day('2019-04-06') });
    upsertVoice(d, { kind: 'experience', id: experience.id }, 'b', '我记得你把外套给了我');
    unlock(d, 'a');
    show(experience.id);
    expect(document.body.textContent).toContain('我记得你把外套给了我');
    expect(document.querySelector('textarea[aria-label="小山写的话"]')).toBeTruthy();
    expect(document.body.textContent).not.toContain('等小河来写');
    expect(document.body.textContent).not.toContain('等小山来写');
  });

  it('只有我写了：显示我的字和「改一改」，对方留着「等小河来写」', () => {
    const d = library();
    const { experience } = story(d, { title: '海边', time: day('2021-08-01') });
    upsertVoice(d, { kind: 'experience', id: experience.id }, 'a', '风很大');
    unlock(d, 'a');
    show(experience.id);
    expect(document.body.textContent).toContain('风很大');
    expect(document.body.textContent).toContain('等小河来写');
    expect(buttonByText(document.body, '改一改')).toBeTruthy();
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('对方只在某一站写了字：不在开头留空位等 TA', () => {
    const d = library();
    const { experience, visit } = story(d, { title: '两地', place: '杭州' });
    const place = createPlace(d, { name: '上海', kind: 'city' }, 'a');
    addVisit(d, experience.id, { placeId: place.id }, 'a');
    upsertVoice(d, { kind: 'visit', id: visit.id }, 'b', '西湖边的长椅');
    unlock(d, 'a');
    show(experience.id);
    expect(document.body.textContent).toContain('西湖边的长椅');
    expect(document.body.textContent).not.toContain('等小河来写');
  });

  it('我就地写的字停笔后存进库，并说明存到了哪里', async () => {
    const d = library();
    const { experience } = story(d, { title: '那天' });
    unlock(d, 'a');
    show(experience.id);
    const editor = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="小山写的话"]')!;
    typeInto(editor, '下次还去');
    await wait(800);
    const voices = Object.values(current().voices);
    expect(voices.map((v) => [v.author, v.text, v.target.id])).toEqual([['a', '下次还去', experience.id]]);
    expect(document.body.textContent).toContain('先收在这台设备上');
  });

  it('没有标题时写「没有名字的回忆」；空的到访不单独成一章', () => {
    const d = library();
    const { experience } = story(d, {});
    unlock(d, 'a');
    const { title } = show(experience.id);
    expect(title.textContent).toBe('没有名字的回忆');
    expect(document.querySelectorAll('section h2').length).toBe(0);
    expect(document.body.textContent).not.toContain('地点待补');
  });

  it('删除：说清会删掉什么，确认后回到时间线', async () => {
    const d = library();
    const { experience, visit } = story(d, { title: '要删的', place: '某地', photos: 2 });
    photo(d, visit.id);
    unlock(d, 'a');
    const { router, actions } = show(experience.id);
    click(actions.querySelector('button[aria-label="更多操作"]'));
    const item = [...document.querySelectorAll('[role="menuitem"]')].find((el) => el.textContent?.includes('删除这段回忆'));
    click(item);
    const dialog = document.querySelector('[role="alertdialog"]')!;
    expect(dialog.textContent).toContain('删掉「要删的」？');
    expect(dialog.textContent).toContain('3 张照片和视频');
    expect(dialog.textContent).toContain('找不回来');
    click(buttonByText(dialog, '删掉这段回忆'));
    await act(async () => {});
    expect(router.state.location.pathname).toBe('/time');
    expect(current().experiences[experience.id]).toBeUndefined();
  });

  it('删除：只通过相册或单张照片分享出去的，也说清楚还在分享里，并给去收回的入口', () => {
    const d = library();
    const { experience, media } = story(d, { title: '海边', place: '北戴河', photos: 2 });
    const album = createAlbum(d, { title: '夏天', mediaIds: [media[0]!.id] }, 'a');
    share(d, 'by-album', { albumIds: [album.id] }, 'home');
    share(d, 'by-photo', { mediaIds: [media[1]!.id] });
    share(d, 'revoked', { experienceIds: [experience.id] }, 'link', true);
    unlock(d, 'a');
    const { actions } = show(experience.id);
    click(actions.querySelector('button[aria-label="更多操作"]'));
    click([...document.querySelectorAll('[role="menuitem"]')].find((el) => el.textContent?.includes('删除这段回忆')));
    const dialog = document.querySelector('[role="alertdialog"]')!;
    expect(dialog.textContent).toContain('有 2 个分享链接里有它，其中 1 个还放在公开首页上，删掉后不会自动收回');
    expect(dialog.querySelector('a[href="/shares"]')?.textContent).toBe('先去分享里收回');
  });

  it('只有一张照片：页首是它，下面不再拼一遍', () => {
    const d = library();
    const { experience, media } = story(d, { title: '第一次一起出远门', place: '西湖', photos: 1 });
    unlock(d, 'a');
    show(experience.id);
    const links = [...document.querySelectorAll<HTMLAnchorElement>('a[href*="/m/"]')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual([`/m/${media[0]!.id}`]);
    expect(document.querySelector('[role="list"][aria-label="西湖的照片"]')).toBeNull();
  });

  it('封面之外只剩一张：按行高摆，不铺成和封面一样的整行大图', () => {
    const d = library();
    const { experience, media } = story(d, { title: '湖边', place: '西湖', photos: 2 });
    unlock(d, 'a');
    show(experience.id);
    const mosaic = document.querySelector('[role="list"][aria-label="西湖的照片"]')!;
    const cells = [...mosaic.querySelectorAll<HTMLElement>(`a[href="/m/${media[1]!.id}"]`)];
    expect(cells).toHaveLength(1);
    expect(mosaic.querySelector(`a[href="/m/${media[0]!.id}"]`)).toBeNull();
    const cell = cells[0]!.closest<HTMLElement>('[style*="flex"]')!;
    expect(cell.style.flex.startsWith('0 1')).toBe(true);
  });

  it('页底按时间翻到上一段、下一段', () => {
    const d = library();
    const a = story(d, { title: '早', time: day('2019-01-01') });
    const b = story(d, { title: '中', time: day('2020-01-01') });
    const c = story(d, { title: '晚', time: day('2021-01-01') });
    unlock(d, 'a');
    show(b.experience.id);
    const prev = document.querySelector<HTMLAnchorElement>('a[rel="prev"]')!;
    const next = document.querySelector<HTMLAnchorElement>('a[rel="next"]')!;
    expect(prev.getAttribute('href')).toContain(a.experience.id);
    expect(prev.textContent).toContain('早');
    expect(next.getAttribute('href')).toContain(c.experience.id);
  });
});

function share(d: AtlasIndex, id: string, items: Partial<Share['items']>, audience: Share['audience'] = 'link', revoked = false) {
  upsertShare(d, {
    id,
    key: 'k',
    audience,
    options: { location: 'city', date: 'day', includeText: false, includeCaptions: false, showPlaceNames: false },
    items: { experienceIds: [], albumIds: [], mediaIds: [], ...items },
    ...(revoked ? { revokedAt: '2026-02-01T00:00:00.000Z' } : {}),
  });
}
