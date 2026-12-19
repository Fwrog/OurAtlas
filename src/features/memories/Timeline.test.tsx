// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { updateExperience, upsertVoice } from '@/model/ops';
import { cleanup } from '@/ui/testRender';
import { Timeline } from './Timeline';
import { day, library, story } from './fixtures';
import { open, unlock } from './testApp';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

function timeline(entry: string) {
  return open([
    { path: '/time/:year?', element: <Timeline /> },
    { path: '/new', element: <p>写一段</p> },
  ], [entry], { sheet: true });
}

// 内存路由下链接写成 /xxx，浏览器里是 #/xxx。
const links = () => [...document.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')?.replace(/^#/, '')]);

describe('时间线页面', () => {
  it('按年分册：年份头部有去小册和地图的链接；只到年的在「这一年里」，时间待补在最后并能去慢慢补', () => {
    const d = library();
    story(d, { title: '五月的雨', time: day('2023-05-20') });
    story(d, { title: '只记得是那年', time: day('2023') });
    story(d, { title: '想不起来了' });
    unlock(d);
    timeline('/time');
    const text = document.body.textContent!;
    expect(text).toContain('五月');
    expect(text).toContain('这一年里');
    expect(text.indexOf('五月的雨')).toBeLessThan(text.indexOf('只记得是那年'));
    expect(text.indexOf('只记得是那年')).toBeLessThan(text.indexOf('想不起来了'));
    expect(links()).toEqual(expect.arrayContaining([
      ['翻开 2023 年的明信片', '/review/2023'],
      ['在地图上看这一年', '/atlas?year=2023'],
      ['去慢慢补上', '/tidy'],
    ]));
    // 不做统计数字
    expect(text).not.toMatch(/\d+ 段回忆/);
    // 标题不跳级：年份 h2 → 月份 h3 → 卡片 h4；「时间待补」那一册没有月份，卡片直接是 h3
    expect([...document.querySelectorAll('h4')].map((h) => h.textContent)).toEqual(['五月的雨', '只记得是那年']);
    expect([...document.querySelectorAll('h3')].map((h) => h.textContent)).toContain('想不起来了');
  });

  it('选了年份只看这一年；没有回忆的年份给一个写一段的入口', () => {
    const d = library();
    story(d, { title: '今年', time: day('2023-05-20') });
    story(d, { title: '去年', time: day('2022-05-20') });
    unlock(d);
    timeline('/time/2022');
    expect(document.body.textContent).toContain('去年');
    expect(document.body.textContent).not.toContain('今年');
    cleanup();
    document.body.innerHTML = '';
    timeline('/time/1999');
    expect(document.body.textContent).toContain('1999 年还没有回忆');
    expect(links()).toEqual(expect.arrayContaining([['写一段 1999 年的回忆', '/new?year=1999']]));
  });

  it('对方写了话而我还没回时，有一行轻提示；重要时刻放在插票条里', () => {
    const d = library();
    const a = story(d, { title: '散步', time: day('2023-05-20') });
    const b = story(d, { title: '在一起', time: day('2019-05-20') });
    upsertVoice(d, { kind: 'experience', id: a.experience.id }, 'b', '那天的晚霞');
    updateExperience(d, b.experience.id, { moment: { label: '在一起' } }, 'a');
    unlock(d, 'a');
    timeline('/time');
    expect(document.body.textContent).toContain('小河在「散步」里写了话，等你回一句');
    expect(document.body.textContent).toContain('我们的重要时刻');
    expect(document.querySelector(`a[href="/e/${b.experience.id}"][aria-label^="重要时刻"]`)).toBeTruthy();
  });

  it('空库时是一封等着写的信', () => {
    unlock(library());
    timeline('/time');
    expect(document.body.textContent).toContain('第一封信，写在哪里？');
    expect(links()).toEqual(expect.arrayContaining([['写下第一段回忆', '/new']]));
  });
});
