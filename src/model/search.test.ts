import { describe, expect, it } from 'vitest';
import { addMedia, addVisit, createExperience, createPlace, createWish, upsertVoice, type MediaInput } from './ops';
import { searchIndex } from './search';
import { emptyIndex, type AtlasIndex, type ID } from './types';

function photo(d: AtlasIndex, visitId: ID, extra: Partial<MediaInput> = {}) {
  return addMedia(d, {
    visitId,
    kind: 'image',
    width: 4,
    height: 3,
    takenAtSource: 'unknown',
    variants: { thumb: { id: 'thumb', size: 1, mime: 'image/jpeg' }, view: { id: 'view', size: 1, mime: 'image/jpeg' } },
    ...extra,
  });
}

function sample() {
  const d = emptyIndex('2026-01-01T00:00:00.000Z');
  const shop = createPlace(d, { name: '第一次一起躲雨的屋檐', aliases: ['那家便利店'], area: { city: '上海' } });
  const together = createExperience(d, { title: '那天', time: { start: { value: '2019-05-20' } }, moment: { label: '在一起' } });
  const unnamed = createExperience(d, { title: '第一次旅行', time: { start: { value: '2020-07' } }, moment: {} });
  const plain = createExperience(d, { title: '普通的周末', time: { start: { value: '2021-03' } } });
  const rainVisit = addVisit(d, plain.id, { placeId: shop.id });
  upsertVoice(d, { kind: 'visit', id: rainVisit.id }, 'b', '又下雨了');
  const pic = photo(d, rainVisit.id, { caption: '湿漉漉的鞋', fileName: 'IMG_20210301_120000.jpg', takenAt: { value: '2021-03-01T12:00' } });
  photo(d, rainVisit.id, { fileName: '微信图片_20210301.jpg' });
  const wish = createWish(d, { title: '再去一次', placeId: shop.id });
  return { d, shop, together, unnamed, plain, pic, wish };
}

describe('searchIndex', () => {
  it('重要时刻的名字能搜到；搜「重要时刻」列出全部重要时刻', () => {
    const { d, together, unnamed } = sample();
    expect(searchIndex(d, '在一起').experiences.map((e) => e.id)).toEqual([together.id]);
    expect(searchIndex(d, '重要时刻').experiences.map((e) => e.id)).toEqual([together.id, unnamed.id]);
    expect(searchIndex(d, '重要').experiences.map((e) => e.id)).toEqual([together.id, unnamed.id]);
  });

  it('照片只按说明匹配，不再匹配文件名或拍摄时间', () => {
    const { d, pic } = sample();
    expect(searchIndex(d, '湿漉漉').media.map((m) => m.id)).toEqual([pic.id]);
    expect(searchIndex(d, 'IMG_2021').media).toEqual([]);
    expect(searchIndex(d, '微信图片').media).toEqual([]);
    expect(searchIndex(d, '2021 年 3 月 1 日').media).toEqual([]);
  });

  it('地方、到访上的文字、时间都能找到经历；多个词要同时对上；全角和空格不影响', () => {
    const { d, shop, plain, wish } = sample();
    const rain = searchIndex(d, '躲雨');
    expect(rain.places.map((p) => p.id)).toEqual([shop.id]);
    expect(rain.experiences.map((e) => e.id)).toEqual([plain.id]);
    expect(rain.wishes.map((w) => w.id)).toEqual([wish.id]);
    expect(searchIndex(d, '又下雨').experiences.map((e) => e.id)).toEqual([plain.id]);
    expect(searchIndex(d, '2021年3月').experiences.map((e) => e.id)).toEqual([plain.id]);
    expect(searchIndex(d, '２０２１ 便利店').experiences.map((e) => e.id)).toEqual([plain.id]);
    expect(searchIndex(d, '2019 便利店').experiences).toEqual([]);
  });

  it('空关键词什么也不返回；文字指向已经不在的到访也不会出错', () => {
    const { d } = sample();
    expect(searchIndex(d, '   ')).toEqual({ places: [], experiences: [], media: [], wishes: [] });
    d.voices.dangling = {
      id: 'dangling',
      createdAt: d.updatedAt,
      updatedAt: d.updatedAt,
      target: { kind: 'visit', id: 'gone' },
      author: 'a',
      text: '孤零零的一句',
    };
    expect(searchIndex(d, '孤零零')).toEqual({ places: [], experiences: [], media: [], wishes: [] });
  });
});
