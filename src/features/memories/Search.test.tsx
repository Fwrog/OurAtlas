// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { upsertVoice } from '@/model/ops';
import { cleanup, typeInto } from '@/ui/testRender';
import { SearchPage } from './Search';
import { SEARCH_DELAY_MS } from './Search';
import { day, library, story } from './fixtures';
import { open, unlock } from './testApp';
import { useAppStore } from '@/state/store';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  // 每个测试最后锁上：内存里记的搜索词跟着清空，不带到下一个测试（内存路由的第一条记录 key 都是 default）。
  useAppStore.setState({ phase: 'locked', index: null });
});

const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

function setup(entry = '/search') {
  const d = library();
  const rain = story(d, { title: '那天一起躲的雨', time: day('2019-04-06'), place: '便利店屋檐' });
  upsertVoice(d, { kind: 'experience', id: rain.experience.id }, 'a', '雨下得很突然');
  story(d, { title: '海边', time: day('2021-08-01'), place: '北戴河' });
  unlock(d);
  return open([
    { path: '/search', element: <SearchPage /> },
    { path: '/e/:id', element: <p>故事页</p> },
  ], [entry]);
}

const input = () => document.querySelector<HTMLInputElement>('input[type="search"]')!;

describe('搜索', () => {
  it('输入停一下就搜，按回忆、地方分组；搜索词不进地址栏，也不多留历史', async () => {
    const { router } = setup();
    expect(input().placeholder).not.toContain('文件名');
    typeInto(input(), '突然');
    await wait(SEARCH_DELAY_MS + 50);
    expect(router.state.location.search).toBe('');
    expect(router.state.historyAction).toBe('POP');
    expect(document.body.textContent).toContain('那天一起躲的雨');
    expect([...document.querySelectorAll('h2')].map((h) => h.textContent)).toContain('回忆');
  });

  it('点开结果再返回，搜索框和结果都还在', async () => {
    const { router } = setup();
    typeInto(input(), '便利店');
    await wait(SEARCH_DELAY_MS + 50);
    const link = document.querySelector<HTMLAnchorElement>('a[href*="/e/"]')!;
    await act(async () => {
      link.click();
    });
    expect(router.state.location.pathname).toMatch(/^\/e\//);
    await act(async () => {
      await router.navigate(-1);
    });
    expect(router.state.location.pathname).toBe('/search');
    expect(input().value).toBe('便利店');
    expect(document.body.textContent).toContain('那天一起躲的雨');
    expect([...document.querySelectorAll('h2')].map((h) => h.textContent)).toContain('地方');
  });

  it('直接打开带 ?q= 的旧链接时照着搜，读完就从地址栏去掉；没有结果时说一句人话', async () => {
    const { router } = setup('/search?q=%E5%8C%97%E6%88%B4%E6%B2%B3');
    expect(input().value).toBe('北戴河');
    expect(document.body.textContent).toContain('海边');
    expect(router.state.location.search).toBe('');
    typeInto(input(), '月球');
    await wait(SEARCH_DELAY_MS + 50);
    expect(document.body.textContent).toContain('没有找到「月球」。试试这个地方的另一个叫法，或者只搜年份。');
  });

  it('空关键词时给几个可以点的提示，点了就搜；两个人起的地名不进地址栏', async () => {
    const { router } = setup();
    const hint = [...document.querySelectorAll('button')].find((b) => b.textContent === '北戴河')!;
    expect(hint).toBeTruthy();
    await act(async () => {
      hint.click();
    });
    expect(input().value).toBe('北戴河');
    expect(document.body.textContent).toContain('海边');
    expect(router.state.location.search).toBe('');
  });

  it('锁上回忆册后，返回那一页也不再记得搜过什么', async () => {
    const { router } = setup();
    typeInto(input(), '便利店');
    await wait(SEARCH_DELAY_MS + 50);
    await act(async () => {
      document.querySelector<HTMLAnchorElement>('a[href*="/e/"]')!.click();
    });
    act(() => {
      useAppStore.setState({ phase: 'locked', index: null });
    });
    unlock(library());
    await act(async () => {
      await router.navigate(-1);
    });
    expect(router.state.location.pathname).toBe('/search');
    expect(input().value).toBe('');
  });

  it('从别处重新打开「找一找」是空的，不带上一次的词', async () => {
    const { router } = setup();
    typeInto(input(), '便利店');
    await wait(SEARCH_DELAY_MS + 50);
    await act(async () => {
      await router.navigate('/e/x');
    });
    await act(async () => {
      await router.navigate('/search');
    });
    expect(input().value).toBe('');
  });
});
