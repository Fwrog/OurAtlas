import { describe, expect, it } from 'vitest';
import { WrongPassphraseError } from '@/crypto';
import { parseFuzzyDate } from '@/model/fuzzyDate';
import type { FuzzyDate } from '@/model/types';
import {
  arrivalTarget, inferRepo, isAccessPath, parseRepoInput, readLastPerson, sinceText, unlockErrorText, writeLastPerson,
} from './gateRules';

describe('解锁后去哪里', () => {
  it('从口令页、建册页、首页来的去地图', () => {
    expect(arrivalTarget('/unlock')).toBe('/atlas');
    expect(arrivalTarget('/setup', '?x=1')).toBe('/atlas');
    expect(arrivalTarget('/')).toBe('/atlas');
    expect(arrivalTarget('')).toBe('/atlas');
  });

  it('从深链接来的回到那个深链接，查询参数原样带上', () => {
    expect(arrivalTarget('/e/abc')).toBe('/e/abc');
    expect(arrivalTarget('/atlas', '?year=2023&place=p1')).toBe('/atlas?year=2023&place=p1');
    expect(arrivalTarget('/shares/new', 'e=x')).toBe('/shares/new?e=x');
    expect(arrivalTarget('/time/2021', '?')).toBe('/time/2021');
  });

  it('只有口令页和建册页算 Gate 自己的地址', () => {
    expect(isAccessPath('/unlock')).toBe(true);
    expect(isAccessPath('/setup')).toBe(true);
    expect(isAccessPath('/atlas')).toBe(false);
  });
});

describe('这台设备上次是谁', () => {
  it('只记 a 或 b，读到别的值当没有', () => {
    const data = new Map<string, string>();
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    expect(readLastPerson(store)).toBeUndefined();
    writeLastPerson(store, 'b');
    expect(readLastPerson(store)).toBe('b');
    for (const k of data.keys()) data.set(k, '小 B');
    expect(readLastPerson(store)).toBeUndefined();
    expect(readLastPerson(null)).toBeUndefined();
  });
});

describe('在一起的日子交给 createVault', () => {
  const cases: FuzzyDate[] = [
    { value: '2019' },
    { value: '2019-05' },
    { value: '2019-05-20' },
    { value: '2019', season: 'spring' },
    { value: '2019-05', approx: true },
    { value: '2018', season: 'winter', approx: true },
  ];
  it.each(cases)('精度、季节、大约都原样保留：%o', (date) => {
    const text = sinceText(date);
    expect(text).toBeDefined();
    expect(parseFuzzyDate(text!)).toEqual(date);
  });

  it('没填就不传', () => {
    expect(sinceText(undefined)).toBeUndefined();
  });
});

describe('仓库地址', () => {
  it('认得 owner/repo 和各种网址', () => {
    expect(parseRepoInput('lin/our-atlas')).toEqual({ owner: 'lin', repo: 'our-atlas' });
    expect(parseRepoInput(' https://github.com/lin/our-atlas.git ')).toEqual({ owner: 'lin', repo: 'our-atlas' });
    expect(parseRepoInput('github.com/lin/our.atlas/tree/main')).toEqual({ owner: 'lin', repo: 'our.atlas' });
    expect(parseRepoInput('git@github.com:lin/our-atlas.git')).toEqual({ owner: 'lin', repo: 'our-atlas' });
  });

  it('读不懂的返回 null', () => {
    expect(parseRepoInput('')).toBeNull();
    expect(parseRepoInput('our-atlas')).toBeNull();
    expect(parseRepoInput('lin/我们的')).toBeNull();
  });

  it('从 GitHub Pages 的地址猜仓库，自定义域名猜不出', () => {
    expect(inferRepo('https://lin.github.io/our-atlas/#/unlock')).toEqual({ owner: 'lin', repo: 'our-atlas' });
    expect(inferRepo('https://lin.github.io/')).toEqual({ owner: 'lin', repo: 'lin.github.io' });
    expect(inferRepo('https://lin.github.io/index.html')).toEqual({ owner: 'lin', repo: 'lin.github.io' });
    expect(inferRepo('https://atlas.example.com/')).toBeNull();
    expect(inferRepo('not a url')).toBeNull();
  });
});

describe('口令不对时怎么说', () => {
  it('说清楚怎么办，并点出可以帮忙的另一个人', () => {
    const text = unlockErrorText(new WrongPassphraseError(), ['阿青', '小舟'], 'a');
    expect(text).toContain('口令不对');
    expect(text).toContain('请小舟解锁后在设置里帮你换一个新口令');
  });

  it('没有公开称呼时不编名字', () => {
    expect(unlockErrorText(new WrongPassphraseError())).toContain('请另一个人解锁后');
  });

  it('其他错误原样给出，空的给一句兜底', () => {
    expect(unlockErrorText(new Error('仓库暂时连不上'))).toBe('仓库暂时连不上');
    expect(unlockErrorText(new Error(''))).toContain('检查网络');
  });
});
