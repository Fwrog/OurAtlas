import { describe, expect, it } from 'vitest';
import { addMedia, addVisit, createExperience, createPlace, createWish, upsertVoice } from '@/model/ops';
import { excerpt, placeYears } from '@/model/stories';
import { emptyIndex } from '@/model/types';
import type { AtlasIndex, Media } from '@/model/types';
import { filterPlaceBook, groupByCity, groupByRecent, NO_CITY_LABEL, placeBook } from './placeBook';
import { deleteDescription, firstVisitId, mergeDescription, photoYears, placeImpact, visitCardData } from './placePage';
import { areaText, precisionPhrase } from './placeText';

function photo(d: AtlasIndex, visitId: string, id: string, takenAt?: string): Media {
  return addMedia(
    d,
    {
      kind: 'image',
      visitId,
      takenAtSource: takenAt ? 'exif' : 'unknown',
      ...(takenAt ? { takenAt: { value: takenAt } } : {}),
      width: 4000,
      height: 3000,
      variants: { thumb: { id: `${id}t`, size: 1, mime: 'image/webp' }, view: { id: `${id}v`, size: 1, mime: 'image/webp' } },
    },
    'a',
  );
}

/** 「躲雨的小店」：2019 年躲雨、2021 年过生日、还有一次时间待补；另有一处在杭州、一处还没写城市。 */
function library() {
  const d = emptyIndex('2024-01-01T00:00:00.000Z', ['山茶', '白鸽']);
  const city = createPlace(d, { name: '杭州', kind: 'city' }, 'a');
  const shop = createPlace(d, { name: '躲雨的小店', parentId: city.id, aliases: ['雨棚'] }, 'a');
  const lake = createPlace(d, {
    name: '西湖边',
    geo: { point: { lat: 30.24, lng: 120.15 }, precision: 'street', source: 'map' },
    area: { country: '中国', region: '浙江', city: '杭州', district: '西湖区' },
  }, 'b');
  const nowhere = createPlace(d, { name: '那条小路' }, 'b');

  const rain = createExperience(d, { title: '第一次躲雨', time: { start: { value: '2019', season: 'spring' } } }, 'a');
  const v1 = addVisit(d, rain.id, { placeId: shop.id }, 'a');
  photo(d, v1.id, 'm1');
  upsertVoice(d, { kind: 'experience', id: rain.id }, 'a', '雨下得好大，\n我们挤在小小的屋檐下。');
  upsertVoice(d, { kind: 'visit', id: v1.id }, 'b', '那杯热可可');

  const birthday = createExperience(d, { title: '', time: { start: { value: '2021-10-12' } } }, 'b');
  const v2 = addVisit(d, birthday.id, { placeId: shop.id, title: '生日那天' }, 'b');
  photo(d, v2.id, 'm2');
  photo(d, v2.id, 'm3');

  const again = createExperience(d, { title: '又路过' }, 'a');
  addVisit(d, again.id, { placeId: shop.id }, 'a');

  const walk = createExperience(d, { title: '湖边散步', time: { start: { value: '2022-04' } } }, 'a');
  addVisit(d, walk.id, { placeId: lake.id }, 'a');

  createWish(d, { title: '再去躲一次雨', placeId: shop.id }, 'b');
  upsertVoice(d, { kind: 'place', id: shop.id }, 'a', '老板的猫叫豆豆。');
  return { d, city, shop, lake, nowhere, rain, birthday, again };
}

describe('地方簿', () => {
  it('按最近去过：去过的在前（最近的在最前），没写过回忆的另成一组', () => {
    const { d, shop, lake, city, nowhere } = library();
    const groups = groupByRecent(placeBook(d));
    expect(groups.map((g) => g.label)).toEqual(['最近去过的', '还没写过回忆的']);
    expect(groups[0]!.entries.map((e) => e.place.id)).toEqual([lake.id, shop.id]);
    expect(groups[1]!.entries.map((e) => e.place.id).sort()).toEqual([city.id, nowhere.id].sort());
  });

  it('按城市：城市来自自己或上级的行政区，缺失的归「没写城市」并放在最后', () => {
    const { d, shop, lake, nowhere } = library();
    const groups = groupByCity(placeBook(d));
    expect(groups.map((g) => g.label)).toEqual(['杭州', NO_CITY_LABEL]);
    expect(groups[0]!.entries.map((e) => e.place.id)).toContain(shop.id);
    expect(groups[0]!.entries.map((e) => e.place.id)).toContain(lake.id);
    expect(groups[1]!.entries.map((e) => e.place.id)).toEqual([nowhere.id]);
  });

  it('一枚邮票：几段回忆、最近一次的封面和叠在后面的较早封面', () => {
    const { d, shop } = library();
    const entry = placeBook(d).find((e) => e.place.id === shop.id)!;
    expect(entry.stories).toBe(3);
    expect(entry.cover?.variants.thumb.id).toBe('m2t');
    expect(entry.behind.map((m) => m.variants.thumb.id)).toEqual(['m1t']);
    expect(entry.lastTime?.start?.value).toBe('2021-10-12');
  });

  it('本页的小搜索按称呼、别名、城市找，全半角不影响', () => {
    const { d, shop, lake } = library();
    const book = placeBook(d);
    expect(filterPlaceBook(book, '雨棚').map((e) => e.place.id)).toEqual([shop.id]);
    expect(filterPlaceBook(book, '西湖区').map((e) => e.place.id)).toEqual([lake.id]);
    expect(filterPlaceBook(book, '杭州 小店').map((e) => e.place.id)).toEqual([shop.id]);
    expect(filterPlaceBook(book, '  ')).toHaveLength(book.length);
  });
});

describe('一个地方', () => {
  it('每次到访一张明信片：那次的封面、时间、标题、两个人的话；最早那张写「第一次来这里」', () => {
    const { d, shop, rain, birthday } = library();
    const years = placeYears(d, shop.id, { includeDescendants: true });
    expect(years.map((y) => y.year)).toEqual([2019, 2021, null]);
    const first = firstVisitId(years);
    const people = d.couple.people;

    const rainCard = visitCardData(d, years[0]!.visits[0]!, people, { first: years[0]!.visits[0]!.visit.id === first });
    expect(rainCard.title).toBe(rain.title);
    expect(rainCard.revisitNote).toBe('第一次来这里');
    expect(rainCard.cover?.id).toBe('m1t');
    expect(rainCard.voices.map((v) => [v.person.id, v.text])).toEqual([
      ['b', '那杯热可可'],
      ['a', '雨下得好大， 我们挤在小小的屋檐下。'],
    ]);

    // 回忆没有标题时，用这一站自己的标题；照片多的带上小图
    const bdayCard = visitCardData(d, years[1]!.visits[0]!, people);
    expect(bdayCard.title).toBe('生日那天');
    expect(bdayCard.extraPhotos?.map((p) => p.id)).toEqual(['m3t']);
    expect(bdayCard.revisitNote).toBeUndefined();
    expect(years[1]!.visits[0]!.experience.id).toBe(birthday.id);

    // 没有照片的是信纸样式
    expect(visitCardData(d, years[2]!.visits[0]!, people).variant).toBe('text');
  });

  it('可以拿来对照的年份只算有照片的', () => {
    const { d, shop } = library();
    const years = placeYears(d, shop.id, { includeDescendants: true });
    expect(photoYears(d, years).map((y) => y.year)).toEqual([2019, 2021]);
  });

  it('合并、删除前说清楚会怎样', () => {
    const { d, shop, lake, nowhere } = library();
    const impact = placeImpact(d, shop.id);
    expect(impact).toEqual({ visits: 3, wishes: 1, voices: 1, children: 0 });
    const merge = mergeDescription(shop, lake, impact);
    expect(merge).toContain('的 3 次到访、1 个心愿和写给这里的话都会挪到「西湖边」');
    expect(merge).toContain('别名');
    expect(deleteDescription(shop, impact)).toContain('变成「地点待补」');
    expect(deleteDescription(nowhere, placeImpact(d, nowhere.id))).toBe('删掉后不能恢复。');
  });

  it('精度和行政区用白话', () => {
    const { lake, shop } = library();
    expect(precisionPhrase(lake)).toBe('大概在这条街');
    expect(precisionPhrase(shop)).toBeUndefined();
    expect(precisionPhrase({ geo: { point: { lat: 30, lng: 120 }, precision: 'city', source: 'search' }, area: { city: '杭州' } })).toBe(
      '只记得在杭州',
    );
    expect(areaText({ region: '上海', city: '上海', district: '静安' })).toBe('上海 静安');
    expect(excerpt('一'.repeat(130)).endsWith('…')).toBe(true);
  });
});
