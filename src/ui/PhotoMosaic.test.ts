import { describe, expect, it } from 'vitest';
import { mediaTransitionName, mosaicLayout } from './PhotoMosaic';
import type { MosaicCell, MosaicItem, MosaicRow } from './PhotoMosaic';

const items: MosaicItem[] = [
  { id: 'a', width: 4000, height: 3000 },
  { id: 'b', width: 3000, height: 4000 },
  { id: 'c', width: 1080, height: 1920 },
  { id: 'd', width: 4000, height: 3000 },
  { id: 'e', width: 1920, height: 1080 },
  { id: 'f', width: 3000, height: 3000 },
  { id: 'g', width: 3000, height: 4000 },
  { id: 'h', width: 6000, height: 1500 },
  { id: 'i', width: 4000, height: 3000 },
  { id: 'j', width: 3000, height: 4000 },
  { id: 'k', width: 4000, height: 3000 },
];

const cellsOf = (rows: MosaicRow[]): MosaicCell[] =>
  rows.flatMap((r) => (r.type === 'row' ? r.cells : r.tallFirst ? [r.tall, ...r.stack] : [...r.stack, r.tall]));

describe('mosaicLayout', () => {
  it('同样的照片和种子，每次排出同一个版式', () => {
    const one = mosaicLayout(items, { width: 640, seed: 'visit-1' });
    const two = mosaicLayout([...items], { width: 640, seed: 'visit-1' });
    expect(two).toEqual(one);
    expect(JSON.stringify(two)).toBe(JSON.stringify(one));
  });

  it('每张照片正好出现一次，照片顺序不被打乱', () => {
    for (const seed of ['visit-1', 'visit-2', 'x', '在一起']) {
      for (const width of [320, 560, 900]) {
        const rows = mosaicLayout(items, { width, seed });
        const indexes = rows.flatMap((r) => (r.type === 'row' ? r.cells : [r.tall, ...r.stack])).map((c) => c.index);
        expect([...indexes].sort((x, y) => x - y)).toEqual(items.map((_, i) => i));
        // 纵向格里三张是连着的三张，行与行之间保持先后
        const ordered = rows.flatMap((r) => (r.type === 'row' ? r.cells.map((c) => c.index) : [r.tall.index, ...r.stack.map((c) => c.index)].sort((x, y) => x - y)));
        expect(ordered).toEqual(items.map((_, i) => i));
      }
    }
  });

  it('不同种子可以排出不同的版式，但都只取决于种子', () => {
    // 竖图打头时才有「一竖两叠」的机会，由种子决定
    const portraits = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, width: 3000, height: 4000 }));
    const seeds = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'];
    const layouts = seeds.map((seed) => JSON.stringify(mosaicLayout(portraits, { width: 640, seed })));
    expect(new Set(layouts).size).toBeGreaterThan(1);
    seeds.forEach((seed, i) => expect(JSON.stringify(mosaicLayout(portraits, { width: 640, seed }))).toBe(layouts[i]));
    expect(layouts.some((l) => l.includes('"tall"'))).toBe(true);
  });

  it('封面单独占第一行', () => {
    const rows = mosaicLayout(items, { width: 640, seed: 'v', coverId: 'e' });
    const first = rows[0]!;
    expect(first.type).toBe('row');
    if (first.type !== 'row') return;
    expect(first.cells).toHaveLength(1);
    expect(first.cells[0]).toMatchObject({ id: 'e', kind: 'cover', index: 4 });
    expect(cellsOf(rows.slice(1)).some((c) => c.id === 'e')).toBe(false);
  });

  it('没有照片就没有行；一张照片占满一行', () => {
    expect(mosaicLayout([], { width: 640, seed: 'v' })).toEqual([]);
    const rows = mosaicLayout([{ id: 'only', width: 1000, height: 100 }], { width: 640, seed: 'v' });
    expect(rows).toEqual([{ type: 'row', fill: true, cells: [{ id: 'only', index: 0, aspect: 2, kind: 'cover' }] }]);
  });

  it('照片墙（fillSingle: false）：一张照片按目标行高摆，不铺满一行', () => {
    // 竖拍：铺满 520 宽会有 650 高；照片墙上只按 200 的行高摆着。
    const portrait = mosaicLayout([{ id: 'p', width: 3000, height: 4000 }], { width: 520, seed: 'wall:2026-07', fillSingle: false });
    expect(portrait).toEqual([{ type: 'row', fill: false, cells: [{ id: 'p', index: 0, aspect: 0.75, kind: 'row' }] }]);
    const landscape = mosaicLayout([{ id: 'l', width: 4000, height: 3000 }], { width: 360, seed: 'wall:2026-07', fillSingle: false });
    expect(landscape[0]).toMatchObject({ type: 'row', fill: false });
    // 很宽的全景本来就不比一行高多少，照常铺满。
    const pano = mosaicLayout([{ id: 'w', width: 9000, height: 1000 }], { width: 360, seed: 'wall:2026-07', fillSingle: false });
    expect(pano).toEqual([{ type: 'row', fill: true, cells: [{ id: 'w', index: 0, aspect: 2.5, kind: 'row' }] }]);
    // 给了封面时仍然以封面为准。
    const cover = mosaicLayout([{ id: 'c', width: 3000, height: 4000 }], { width: 520, seed: 'v', coverId: 'c', fillSingle: false });
    expect(cover[0]).toMatchObject({ type: 'row', fill: true, cells: [{ id: 'c', kind: 'cover' }] });
  });

  it('宽高比限制在合理范围内，宽高读不出来时按方图', () => {
    const rows = mosaicLayout(
      [
        { id: 'pano', width: 9000, height: 1000 },
        { id: 'broken', width: 0, height: 0 },
        { id: 'sliver', width: 100, height: 2000 },
      ],
      { width: 640, seed: 'v' },
    );
    for (const cell of cellsOf(rows)) {
      expect(cell.aspect).toBeGreaterThanOrEqual(0.5);
      expect(cell.aspect).toBeLessThanOrEqual(2.5);
    }
    expect(cellsOf(rows).find((c) => c.id === 'broken')?.aspect).toBe(1);
  });

  it('一行不超过上限', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ id: `w${i}`, width: 1000, height: 3000 }));
    for (const row of mosaicLayout(many, { width: 1200, seed: 'v', maxPerRow: 3 })) {
      if (row.type === 'row') expect(row.cells.length).toBeLessThanOrEqual(3);
    }
  });

  it('宽度给 0（还没量出来）时按 560 排', () => {
    expect(mosaicLayout(items, { width: 0, seed: 'v' })).toEqual(mosaicLayout(items, { width: 560, seed: 'v' }));
  });
});

describe('mediaTransitionName', () => {
  it('只留下 view-transition-name 认的字符', () => {
    expect(mediaTransitionName('AbC_-12')).toBe('m-AbC_-12');
    expect(mediaTransitionName('a/b+c=')).toBe('m-a_b_c_');
  });
});
