import { describe, expect, it } from 'vitest';
import { atlasSearchOf, defaultTitleOf, frameInsets, layoutOf, navSectionOf, sheetWidthOf, stepsBackToMap, uncoveredSpan } from './layout';
import type { HistoryOrigin } from './layout';

describe('layoutOf', () => {
  it('地图、信纸抽屉、全屏', () => {
    expect(layoutOf('/atlas')).toBe('map');
    for (const path of ['/time', '/time/2023', '/e/x', '/p/x', '/places', '/search', '/wishes', '/settings', '/albums', '/albums/a', '/tidy', '/shares', '/shares/new']) {
      expect(layoutOf(path), path).toBe('sheet');
    }
    for (const path of ['/new', '/e/x/edit', '/review', '/review/2023', '/m/x']) {
      expect(layoutOf(path), path).toBe('full');
    }
  });
});

describe('sheetWidthOf', () => {
  it('时间线最宽，故事、地方、搜索、照片墙用宽信纸', () => {
    expect(sheetWidthOf('/time/2023')).toBe('timeline');
    expect(sheetWidthOf('/e/x')).toBe('wide');
    expect(sheetWidthOf('/p/x')).toBe('wide');
    expect(sheetWidthOf('/search')).toBe('wide');
    expect(sheetWidthOf('/albums/a')).toBe('wide');
    expect(sheetWidthOf('/places')).toBe('default');
    expect(sheetWidthOf('/settings')).toBe('default');
  });
});

describe('defaultTitleOf', () => {
  it('每个抽屉页都有默认标题', () => {
    expect(defaultTitleOf('/time')).toBe('时间线');
    expect(defaultTitleOf('/shares/new')).toBe('寄出一份分享');
    expect(defaultTitleOf('/shares')).toBe('分享');
    for (const path of ['/time', '/e/x', '/search', '/places', '/p/x', '/wishes', '/albums', '/tidy', '/settings']) {
      expect(defaultTitleOf(path), path).not.toBe('');
    }
  });
});

describe('navSectionOf', () => {
  it('故事归时间，地方页归地方，修改和设置不属于任何一格', () => {
    expect(navSectionOf('/atlas')).toBe('atlas');
    expect(navSectionOf('/e/x')).toBe('time');
    expect(navSectionOf('/e/x/edit')).toBeNull();
    expect(navSectionOf('/p/x')).toBe('places');
    expect(navSectionOf('/new')).toBe('new');
    expect(navSectionOf('/settings')).toBeNull();
    expect(navSectionOf('/search')).toBeNull();
  });
});

describe('atlasSearchOf', () => {
  it('回到地图时保留年份月份，不保留明信片', () => {
    expect(atlasSearchOf('?year=2023&month=5&place=p1')).toBe('?year=2023&month=5');
    expect(atlasSearchOf('?place=p1')).toBe('');
    expect(atlasSearchOf('')).toBe('');
  });
});

describe('frameInsets', () => {
  const base = { width: 1200, height: 800, sheet: null, bottomUi: 0, topUi: 0 };

  it('地图页让开底部的日期轮', () => {
    expect(frameInsets({ ...base, layout: 'map', phone: false, bottomUi: 100 })).toEqual({ top: 56, right: 56, bottom: 156, left: 56 });
  });

  it('桌面让开左侧的信纸', () => {
    const p = frameInsets({ ...base, layout: 'sheet', phone: false, sheet: { left: 16, right: 576 } });
    expect(p.left).toBe(632);
    expect(p.right).toBe(56);
  });

  it('横屏矮屏上信纸在右侧，就让开右边', () => {
    const p = frameInsets({ ...base, layout: 'sheet', phone: false, sheet: { left: 812, right: 1192 } });
    expect(p.right).toBe(444);
    expect(p.left).toBe(56);
  });

  it('手机让开底部半开的抽屉', () => {
    const p = frameInsets({ ...base, width: 390, height: 700, layout: 'sheet', phone: true, topUi: 56 });
    expect(p).toEqual({ top: 84, right: 28, bottom: 336, left: 28 });
  });
});

describe('uncoveredSpan', () => {
  it('抽屉在左边时露出右边那段，在右边时露出左边那段，没有抽屉就是整张', () => {
    expect(uncoveredSpan(1024, { left: 16, right: 576 })).toEqual({ from: 576, to: 1024 });
    expect(uncoveredSpan(900, { left: 512, right: 892 })).toEqual({ from: 0, to: 512 });
    expect(uncoveredSpan(800, null)).toEqual({ from: 0, to: 800 });
  });
});

describe('stepsBackToMap', () => {
  const history = (entries: Record<string, HistoryOrigin>) => (key: string) => entries[key];

  it('从地图打开的抽屉：退一步回到那张地图', () => {
    const origin = history({ places: { key: 'map', pathname: '/atlas', search: '?year=2023' } });
    expect(stepsBackToMap(origin, 'places')).toBe(1);
  });

  it('在抽屉里翻过几页：一起退掉，停在打开它的地图上', () => {
    const origin = history({
      places: { key: 'map', pathname: '/atlas', search: '' },
      place: { key: 'places', pathname: '/places', search: '' },
      story: { key: 'place', pathname: '/p/x', search: '' },
    });
    expect(stepsBackToMap(origin, 'story')).toBe(3);
  });

  it('从明信片进来的：连明信片那一步也退掉，回到没开明信片的地图', () => {
    const origin = history({
      postcard: { key: 'map', pathname: '/atlas', search: '' },
      story: { key: 'postcard', pathname: '/atlas', search: '?place=p1' },
    });
    expect(stepsBackToMap(origin, 'story')).toBe(2);
  });

  it('地址里 place 是空的：当作没开明信片的地图', () => {
    const origin = history({ story: { key: 'map', pathname: '/atlas', search: '?place=' } });
    expect(stepsBackToMap(origin, 'story')).toBe(1);
  });

  it('直接打开的链接、刷新过、中间隔着全屏页面：不退，原地换成地图', () => {
    expect(stepsBackToMap(history({}), 'story')).toBeNull();
    const origin = history({
      new: { key: 'map', pathname: '/atlas', search: '' },
      story: { key: 'new', pathname: '/new', search: '' },
    });
    expect(stepsBackToMap(origin, 'story')).toBeNull();
  });
});
