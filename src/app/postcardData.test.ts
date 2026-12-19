import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setClockForTests } from '@/model/clock';
import { addMedia, addVisit, createExperience, createPlace, createWish } from '@/model/ops';
import { emptyIndex } from '@/model/types';
import type { AtlasIndex } from '@/model/types';
import { areaLine, postcardOf } from './postcardData';

let tick = 0;
beforeEach(() => {
  tick = 0;
  setClockForTests(() => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)).toISOString());
});
afterEach(() => setClockForTests(null));

describe('areaLine', () => {
  it('城市加区县，直辖市不重复；没有时写省或国家', () => {
    expect(areaLine({ country: '中国', region: '上海市', city: '上海市', district: '静安区' })).toBe('上海市 静安区');
    expect(areaLine({ region: '北京市', city: '北京市' })).toBe('北京市');
    expect(areaLine({ country: '日本', region: '北海道' })).toBe('北海道');
    expect(areaLine({ country: '冰岛' })).toBe('冰岛');
    expect(areaLine({})).toBeUndefined();
    expect(areaLine(undefined)).toBeUndefined();
  });
});

describe('postcardOf', () => {
  function photo(d: AtlasIndex, visitId: string, n: number) {
    const ref = { id: n.toString(16).padStart(32, '0'), size: 10, mime: 'image/webp' };
    return addMedia(d, { kind: 'image', visitId, takenAtSource: 'unknown', width: 4, height: 3, variants: { thumb: ref, view: ref } }, 'a');
  }

  it('每段回忆一条（同一段来两次只算一段），封面最近的在前，带上未实现的心愿', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z', ['小山', '小河']);
    const id = createPlace(d, { name: '外滩', kind: 'spot', area: { city: '上海市', district: '黄浦区' } }, 'a').id;
    const first = createExperience(d, { title: '第一次', time: { start: { value: '2019-05-01' } } }, 'a');
    const v1 = addVisit(d, first.id, { placeId: id }, 'a');
    const p1 = photo(d, v1.id, 1);
    addVisit(d, first.id, { placeId: id }, 'a');
    const second = createExperience(d, { title: '  ', moment: { label: '求婚' }, time: { start: { value: '2021-05-01' } } }, 'a');
    const v2 = addVisit(d, second.id, { placeId: id, title: '晚上' }, 'a');
    const p2 = photo(d, v2.id, 2);
    createWish(d, { title: '再去一次', placeId: id }, 'a');

    const card = postcardOf(d, id)!;
    expect(card.area).toBe('上海市 黄浦区');
    expect(card.entries.map((e) => e.title)).toEqual(['第一次', '晚上']);
    expect(card.entries[1]!.moment).toEqual({ label: '求婚' });
    expect(card.covers.map((m) => m.id)).toEqual([p2.id, p1.id]);
    expect(card.wishes.map((w) => w.title)).toEqual(['再去一次']);
    expect(postcardOf(d, 'missing')).toBeUndefined();
  });
});
