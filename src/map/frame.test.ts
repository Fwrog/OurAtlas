import { describe, expect, it } from 'vitest';
import { FRAME_MAX_ZOOM, PAPER_SINGLE_MAX_ZOOM, clampPadding, frameMaxZoom, insidePadded, screenPoint, targetBounds, toPadding } from './frame';

describe('targetBounds', () => {
  it('精确的点只框它自己；城市级的把范围一起框进去', () => {
    const exact = targetBounds([{ point: { lat: 31, lng: 121 }, precision: 'exact' }])!;
    expect(exact).toEqual({ west: 121, south: 31, east: 121, north: 31 });

    const city = targetBounds([{ point: { lat: 31, lng: 121 }, precision: 'city' }])!;
    expect(city.north - city.south).toBeCloseTo((2 * 15000) / 111320, 3);
    expect(city.east - city.west).toBeGreaterThan(city.north - city.south);
  });

  it('多个点取外接框，跳过非法坐标，停在两极之前', () => {
    const box = targetBounds([
      { point: { lat: 30, lng: 120 }, precision: 'exact' },
      { point: { lat: 40, lng: 116 }, precision: 'exact' },
      { point: { lat: Number.NaN, lng: 0 }, precision: 'exact' },
      { point: { lat: 84.9, lng: 10 }, precision: 'country' },
    ])!;
    expect(box.west).toBeLessThan(10);
    expect(box.east).toBe(120);
    expect(box.south).toBe(30);
    expect(box.north).toBe(85);
    expect(targetBounds([])).toBeNull();
  });

  it('可以先换算坐标再框', () => {
    const box = targetBounds([{ point: { lat: 1, lng: 2 }, precision: 'exact' }], (p) => ({ lat: p.lat + 1, lng: p.lng + 1 }))!;
    expect(box).toEqual({ west: 3, south: 2, east: 3, north: 2 });
  });
});

describe('padding', () => {
  it('toPadding 接受数字或四边', () => {
    expect(toPadding(10)).toEqual({ top: 10, right: 10, bottom: 10, left: 10 });
    expect(toPadding(undefined, 5)).toEqual({ top: 5, right: 5, bottom: 5, left: 5 });
  });

  it('让得太多时按比例收小，中间至少留下 96px', () => {
    const p = clampPadding({ top: 0, right: 100, bottom: 0, left: 500 }, 600, 400);
    expect(p.left + p.right).toBeCloseTo(504);
    expect(p.left / p.right).toBeCloseTo(5);
    expect(clampPadding({ top: 10, right: 10, bottom: 10, left: 10 }, 600, 400)).toEqual({ top: 10, right: 10, bottom: 10, left: 10 });
  });

  it('insidePadded', () => {
    const pad = { top: 10, right: 10, bottom: 100, left: 300 };
    expect(insidePadded(400, 200, 800, 600, pad)).toBe(true);
    expect(insidePadded(200, 200, 800, 600, pad)).toBe(false);
    expect(insidePadded(400, 550, 800, 600, pad)).toBe(false);
  });
});

describe('frameMaxZoom', () => {
  const lake = { point: { lat: 30.25, lng: 120.13 }, precision: 'exact' as const };
  const home = { point: { lat: 30.3, lng: 120.2 }, precision: 'exact' as const };

  it('街道底图照旧放到 15 级', () => {
    expect(frameMaxZoom(false, [lake])).toBe(FRAME_MAX_ZOOM);
  });

  it('纸面底图上只框一个地方时停在 7 级，不放大成一片米色', () => {
    expect(frameMaxZoom(true, [lake])).toBe(PAPER_SINGLE_MAX_ZOOM);
    expect(frameMaxZoom(true, [lake, { ...lake, precision: 'city' }])).toBe(PAPER_SINGLE_MAX_ZOOM);
    expect(frameMaxZoom(true, [])).toBe(PAPER_SINGLE_MAX_ZOOM);
  });

  it('纸面底图上几个地方照常框住，看得清它们之间的连线', () => {
    expect(frameMaxZoom(true, [lake, home])).toBe(FRAME_MAX_ZOOM);
  });
});

describe('screenPoint', () => {
  it('中心点在容器正中；往东、往北的点分别在右边、上边', () => {
    const view = { center: { lat: 30, lng: 120 }, zoom: 5 };
    expect(screenPoint(view, { lat: 30, lng: 120 }, 800, 600)).toEqual({ x: 400, y: 300 });
    const east = screenPoint(view, { lat: 30, lng: 121 }, 800, 600);
    // 5 级时整个世界宽 512×32 像素，1° 经度约 45.5 像素
    expect(east.x - 400).toBeCloseTo((512 * 32) / 360, 5);
    expect(screenPoint(view, { lat: 31, lng: 120 }, 800, 600).y).toBeLessThan(300);
  });

  it('放得很近时，几百公里外的地方远在容器之外', () => {
    const view = { center: { lat: 30.25, lng: 120.13 }, zoom: 15 };
    const far = screenPoint(view, { lat: 24.48, lng: 118.09 }, 1024, 768);
    expect(insidePadded(far.x, far.y, 1024, 768, { top: 0, right: 0, bottom: 0, left: 0 })).toBe(false);
  });
});
