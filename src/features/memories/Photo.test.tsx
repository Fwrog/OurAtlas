// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { createAlbum, upsertShare } from '@/model/ops';
import { buttonByText, cleanup, click, press } from '@/ui/testRender';
import { Photo } from './Photo';
import { day, library, photo, story } from './fixtures';
import { current, open, unlock } from './testApp';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

function setup() {
  const d = library();
  const s = story(d, { title: '海边', time: day('2021-08-01'), place: '北戴河', photos: 3 });
  const [a, b, c] = s.media as [typeof s.media[0], typeof s.media[0], typeof s.media[0]];
  return { d, s, a, b, c };
}

function viewer(entries: string[]) {
  return open([
    { path: '/m/:id', element: <Photo /> },
    { path: '/e/:id', element: <p>故事页</p> },
    { path: '/time', element: <p>时间线</p> },
  ], entries);
}

const darkroom = () => document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]')!;

describe('照片查看器', () => {
  it('左右切换时用替换的方式改地址，关掉后回到进来之前的那一页', async () => {
    const { d, s, a, b } = setup();
    unlock(d);
    const { router } = viewer([`/e/${s.experience.id}`, `/m/${a.id}`]);
    expect(darkroom().textContent).toContain('1 / 3');
    press(document.body, 'ArrowRight');
    await act(async () => {});
    expect(router.state.location.pathname).toBe(`/m/${b.id}`);
    expect(router.state.historyAction).toBe('REPLACE');
    expect(darkroom().textContent).toContain('2 / 3');
    click(darkroom().querySelector('button[aria-label="关闭"]'));
    await act(async () => {});
    expect(router.state.location.pathname).toBe(`/e/${s.experience.id}`);
  });

  it('直接打开照片链接时，关掉去这张照片所属的故事', async () => {
    const { d, s, b } = setup();
    unlock(d);
    const { router } = viewer([`/m/${b.id}`]);
    click(darkroom().querySelector('button[aria-label="关闭"]'));
    await act(async () => {});
    expect(router.state.location.pathname).toBe(`/e/${s.experience.id}`);
  });

  it('拍摄时间被改过时显示相机记录，可以恢复相机时间', async () => {
    const d = library();
    const s = story(d, { title: '生日', place: '家' });
    const m = photo(d, s.visit.id, {
      takenAt: { value: '2020-05-21' },
      takenAtSource: 'manual',
      takenAtFile: { value: '2020-05-20T18:30' },
    });
    unlock(d);
    viewer([`/e/${s.experience.id}`, `/m/${m.id}`]);
    // 暗房右上角的「照片信息」
    click(darkroom().querySelector<HTMLElement>('button[aria-label="照片信息"]')!);
    await act(async () => {});
    const info = darkroom().querySelector('[aria-label="这张照片的更多信息"]')!;
    expect(info.textContent).toContain('相机记录：2020 年 5 月 20 日 18:30');
    expect(info.textContent).toContain('我们自己填的');
    click(buttonByText(info as HTMLElement, '恢复相机时间'));
    await act(async () => {});
    expect(current().media[m.id]!.takenAt).toEqual({ value: '2020-05-20T18:30' });
    expect(current().media[m.id]!.takenAtSource).toBe('exif');
  });

  it('删除确认后翻到下一张，库里没有了它', async () => {
    const { d, s, a, b } = setup();
    unlock(d);
    const { router } = viewer([`/e/${s.experience.id}`, `/m/${a.id}`]);
    click(darkroom().querySelector('button[aria-label="更多操作"]'));
    click([...document.querySelectorAll('[role="menuitem"]')].find((el) => el.textContent?.includes('删除这张照片')));
    const confirm = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
    expect(confirm.textContent).toContain('删掉后找不回来');
    click(buttonByText(confirm, '删掉这张照片'));
    await act(async () => {});
    expect(current().media[a.id]).toBeUndefined();
    expect(router.state.location.pathname).toBe(`/m/${b.id}`);
    expect(router.state.historyAction).toBe('REPLACE');
  });

  it('删除确认里说清楚它还在哪些分享里：单张分享、相册分享都算，放在公开首页的单独说', async () => {
    const { d, s, a, b } = setup();
    const album = createAlbum(d, { title: '夏天', mediaIds: [a.id] }, 'a');
    const options = { location: 'city', date: 'day', includeText: false, includeCaptions: false, showPlaceNames: false } as const;
    upsertShare(d, { id: 'one', key: 'k', audience: 'home', options, items: { experienceIds: [], albumIds: [], mediaIds: [a.id] } });
    upsertShare(d, { id: 'album', key: 'k', audience: 'link', options, items: { experienceIds: [], albumIds: [album.id], mediaIds: [] } });
    upsertShare(d, { id: 'other', key: 'k', audience: 'home', options, items: { experienceIds: [], albumIds: [], mediaIds: [b.id] } });
    unlock(d);
    viewer([`/e/${s.experience.id}`, `/m/${a.id}`]);
    click(darkroom().querySelector('button[aria-label="更多操作"]'));
    click([...document.querySelectorAll('[role="menuitem"]')].find((el) => el.textContent?.includes('删除这张照片')));
    const confirm = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
    expect(confirm.textContent).toContain('有 2 个分享链接里有它，其中 1 个还放在公开首页上，删掉后不会自动收回');
    expect(confirm.querySelector('a[href="/shares"]')?.textContent).toBe('先去分享里收回');
  });

  it('照片已经不在时，说一句话并能关掉', async () => {
    const { d } = setup();
    unlock(d);
    const { router } = viewer(['/time', '/m/nope']);
    expect(darkroom().textContent).toContain('这里没有可以看的照片');
    click(darkroom().querySelector('button[aria-label="关闭"]'));
    await act(async () => {});
    expect(router.state.location.pathname).toBe('/time');
  });
});
