import { describe, expect, it } from 'vitest';
import { storyDay } from './fuzzyDate';
import { addMedia, addVisit, createExperience, createPlace, type MediaInput } from './ops';
import {
  groupIngested,
  guessPlaceFromNeighbors,
  nameSimilarity,
  parseFileNameDate,
  placeMatchRadiusM,
  suggestPlaces,
  titleHint,
  GROUP_GAP_HOURS,
  GROUP_SPLIT_DISTANCE_M,
} from './suggest';
import { emptyIndex, type AtlasIndex, type FuzzyDate, type GeoPoint, type ID, type PlaceGeo } from './types';

const t = (value: string, extra: Partial<FuzzyDate> = {}): FuzzyDate => ({ value, ...extra });
const NOW = '2026-01-01T00:00:00.000Z';

/** 从 (lat, lng) 往北走 meters 米。 */
const north = (p: GeoPoint, meters: number): GeoPoint => ({ lat: p.lat + meters / 111_195, lng: p.lng });
const WEST_LAKE: GeoPoint = { lat: 30.25, lng: 120.15 };

function geo(point: GeoPoint, precision: PlaceGeo['precision']): PlaceGeo {
  return { point, precision, source: 'manual' };
}

function photo(d: AtlasIndex, visitId: ID, extra: Partial<MediaInput> = {}) {
  return addMedia(d, {
    visitId,
    kind: 'image',
    width: 4,
    height: 3,
    takenAtSource: extra.takenAt ? 'exif' : 'unknown',
    variants: { thumb: { id: `t${Math.random()}`, size: 1, mime: 'image/jpeg' }, view: { id: `v${Math.random()}`, size: 1, mime: 'image/jpeg' } },
    ...extra,
  });
}

describe('storyDay', () => {
  it('凌晨 4 点前算前一天，跨月跨年也对；精度不到日时不猜', () => {
    expect(storyDay(t('2021-05-20T03:59'))).toBe('2021-05-19');
    expect(storyDay(t('2021-05-20T04:00'))).toBe('2021-05-20');
    expect(storyDay(t('2021-03-01T01:00'))).toBe('2021-02-28');
    expect(storyDay(t('2024-03-01T01:00'))).toBe('2024-02-29');
    expect(storyDay(t('2022-01-01T00:30'))).toBe('2021-12-31');
    expect(storyDay(t('2021-05-20'))).toBe('2021-05-20');
    expect(storyDay(t('2021-05'))).toBeUndefined();
    expect(storyDay(t('2021'))).toBeUndefined();
    expect(storyDay(t('2021-02-30'))).toBeUndefined();
    expect(storyDay(undefined)).toBeUndefined();
  });
});

describe('groupIngested', () => {
  it('相隔恰好 6 小时不切，超过就切', () => {
    expect(GROUP_GAP_HOURS).toBe(6);
    const groups = groupIngested([
      { takenAt: t('2021-05-20T08:00') },
      { takenAt: t('2021-05-20T14:00') },
      { takenAt: t('2021-05-20T20:01') },
    ]);
    expect(groups.map((g) => g.indices)).toEqual([[0, 1], [2]]);
    expect(groups[0]!.time).toEqual({ start: t('2021-05-20T08:00'), end: t('2021-05-20T14:00') });
  });

  it('凌晨 4 点前的照片还算前一天；过了 4 点就是新的一天', () => {
    const groups = groupIngested([
      { takenAt: t('2021-05-20T22:00') },
      { takenAt: t('2021-05-21T01:30') },
      { takenAt: t('2021-05-21T03:59') },
      { takenAt: t('2021-05-21T04:01') },
    ]);
    expect(groups.map((g) => g.indices)).toEqual([[0, 1, 2], [3]]);
  });

  it('相邻两张有定位的照片相距超过 2 公里就切；中间没定位的照片不打断比较', () => {
    expect(GROUP_SPLIT_DISTANCE_M).toBe(2000);
    const near = north(WEST_LAKE, 1_900);
    const far = north(WEST_LAKE, 4_000);
    const groups = groupIngested([
      { takenAt: t('2021-05-20T10:00'), geo: WEST_LAKE },
      { takenAt: t('2021-05-20T10:10'), geo: near },
      { takenAt: t('2021-05-20T10:20') },
      { takenAt: t('2021-05-20T10:30'), geo: far },
    ]);
    expect(groups.map((g) => g.indices)).toEqual([[0, 1, 2], [3]]);
    expect(groups[0]!.center).toEqual({ lat: (WEST_LAKE.lat + near.lat) / 2, lng: WEST_LAKE.lng });
    expect(groups[1]!.center).toEqual(far);
  });

  it('只到日的照片并进那天唯一的一段；那天有两段时自成一段', () => {
    const single = groupIngested([
      { takenAt: t('2021-05-20T10:00') },
      { takenAt: t('2021-05-20', { approx: true }) },
      { takenAt: t('2021-05-20T11:00') },
    ]);
    expect(single.map((g) => g.indices)).toEqual([[1, 0, 2]]);
    expect(single[0]!.time).toEqual({ start: t('2021-05-20', { approx: true }) });

    const split = groupIngested([
      { takenAt: t('2021-05-20T08:00') },
      { takenAt: t('2021-05-20T20:00') },
      { takenAt: t('2021-05-20') },
    ]);
    expect(split.map((g) => g.indices)).toEqual([[2], [0], [1]]);
  });

  it('只记得月份或年份的按原精度归组；没有时间的放在一起成为最后一组', () => {
    const groups = groupIngested([
      {},
      { takenAt: t('2019-07') },
      { takenAt: t('2019', { season: 'summer' }) },
      { takenAt: t('2019-07') },
      { takenAt: t('2021-05-20T10:00') },
      { takenAt: { value: '2021-13' } },
      { geo: WEST_LAKE },
    ]);
    expect(groups.map((g) => g.indices)).toEqual([[2], [1, 3], [4], [0, 5, 6]]);
    expect(groups[0]!.time).toEqual({ start: t('2019', { season: 'summer' }) });
    expect(groups[1]!.time).toEqual({ start: t('2019-07') });
    expect(groups[3]!.time).toBeUndefined();
    expect(groups[3]!.center).toEqual(WEST_LAKE);
  });

  it('空输入没有分组；可以调阈值', () => {
    expect(groupIngested([])).toEqual([]);
    const loose = groupIngested(
      [{ takenAt: t('2021-05-20T08:00') }, { takenAt: t('2021-05-20T16:00') }],
      { gapHours: 10 },
    );
    expect(loose).toHaveLength(1);
  });
});

describe('suggestPlaces', () => {
  function places() {
    const d = emptyIndex(NOW);
    const city = createPlace(d, { name: '杭州', kind: 'city', geo: geo(WEST_LAKE, 'city') });
    const park = createPlace(d, { name: '湖滨公园', kind: 'district', geo: geo(north(WEST_LAKE, 100), 'street'), parentId: city.id });
    const bench = createPlace(d, { name: '湖边的长椅', geo: geo(north(WEST_LAKE, 120), 'exact'), parentId: park.id });
    const shop = createPlace(d, { name: '第一次一起躲雨的屋檐', officialName: 'Ｌａｗｓｏｎ 便利店', aliases: ['那家便利店'] });
    return { d, city, park, bench, shop };
  }

  it('点落在精度圈里：范围小的优先，exact 也有 150 米余量', () => {
    const { d, city, park, bench } = places();
    expect(placeMatchRadiusM('exact')).toBe(150);
    expect(placeMatchRadiusM('street')).toBe(450);
    const hits = suggestPlaces(d, { point: north(WEST_LAKE, 150) });
    expect(hits.map((h) => [h.place.id, h.reason])).toEqual([
      [bench.id, 'nearby'],
      [park.id, 'nearby'],
      [city.id, 'nearby'],
    ]);
    expect(hits[0]!.distanceM).toBe(30);
    const farther = suggestPlaces(d, { point: north(WEST_LAKE, 400) });
    expect(farther.map((h) => h.place.id)).toEqual([park.id, city.id]);
  });

  it('名字：去掉空格标点、统一全半角、包含关系与字的组合都能认出来', () => {
    const { d, shop } = places();
    expect(suggestPlaces(d, { text: '躲雨的屋檐' })[0]).toEqual({ place: shop, reason: 'name' });
    expect(suggestPlaces(d, { text: 'lawson' })[0]!.place.id).toBe(shop.id);
    expect(suggestPlaces(d, { text: '便利店，那家' })[0]!.place.id).toBe(shop.id);
    expect(nameSimilarity('静安星巴克', '星巴克静安')).toBeCloseTo(0.6);
    expect(nameSimilarity('西湖', '东海')).toBe(0);
    expect(nameSimilarity('湖', '湖边的长椅')).toBeLessThan(0.4);
  });

  it('名字和位置都有时名字在前，不重复；超出 limit 截断', () => {
    const { d, bench, park } = places();
    const hits = suggestPlaces(d, { text: '湖边长椅', point: north(WEST_LAKE, 150), limit: 2 });
    expect(hits.map((h) => [h.place.id, h.reason])).toEqual([
      [bench.id, 'name'],
      [park.id, 'nearby'],
    ]);
  });

  it('没有更好的候选时给最近去过的地方；空库返回空', () => {
    const { d, shop, bench } = places();
    const old = createExperience(d, { time: { start: t('2019-06') } });
    addVisit(d, old.id, { placeId: shop.id });
    const recent = createExperience(d, { time: { start: t('2024-01-01') } });
    addVisit(d, recent.id, { placeId: bench.id });
    expect(suggestPlaces(d, { text: '完全对不上的名字' }).map((h) => [h.place.id, h.reason])).toEqual([
      [bench.id, 'recent'],
      [shop.id, 'recent'],
    ]);
    expect(suggestPlaces(emptyIndex(NOW), { point: WEST_LAKE, text: '湖' })).toEqual([]);
  });
});

describe('guessPlaceFromNeighbors', () => {
  it('只用精确到分钟的时间；参考前后 36 小时内有地点的照片，不给坐标', () => {
    const d = emptyIndex(NOW);
    const shop = createPlace(d, { name: '小店' });
    const bench = createPlace(d, { name: '长椅', geo: geo(WEST_LAKE, 'exact') });
    const exp = createExperience(d, {});
    photo(d, addVisit(d, exp.id, { placeId: shop.id }).id, { takenAt: t('2021-05-20T12:00') });
    const loose = addVisit(d, exp.id);
    photo(d, loose.id, { takenAt: t('2021-05-21T23:00'), originalGeo: north(WEST_LAKE, 20) });
    photo(d, loose.id, { takenAt: t('2021-05-25T12:00') });

    const guesses = guessPlaceFromNeighbors(d, t('2021-05-20T14:30'));
    expect(guesses).toEqual([
      { place: shop, gapMinutes: 150, from: 'library', confidence: 'likely' },
      { place: bench, gapMinutes: 1950, from: 'library', confidence: 'maybe' },
    ]);
    for (const g of guesses) expect(Object.keys(g).sort()).toEqual(['confidence', 'from', 'gapMinutes', 'place']);
    expect(guessPlaceFromNeighbors(d, t('2021-05-20'))).toEqual([]);
    expect(guessPlaceFromNeighbors(d, undefined)).toEqual([]);
    expect(guessPlaceFromNeighbors(d, t('2021-06-10T12:00'))).toEqual([]);
  });

  it('同一批里刚选定的地方优先；时间是「大约」时只说也许', () => {
    const d = emptyIndex(NOW);
    const shop = createPlace(d, { name: '小店' });
    const guesses = guessPlaceFromNeighbors(d, t('2021-05-20T14:30', { approx: true }), [
      { takenAt: t('2021-05-20T14:00'), placeId: shop.id },
      { takenAt: t('2021-05-20T14:10') },
      { takenAt: t('2021-05-20T14:20'), placeId: 'gone' },
    ]);
    expect(guesses).toEqual([{ place: shop, gapMinutes: 30, from: 'batch', confidence: 'maybe' }]);
  });
});

describe('parseFileNameDate', () => {
  it('相机和截屏的命名精确到分钟，标「大约」', () => {
    const camera = (value: string) => ({ date: { value, approx: true }, kind: 'camera' });
    expect(parseFileNameDate('IMG_20210520_183012.jpg')).toEqual(camera('2021-05-20T18:30'));
    expect(parseFileNameDate('DCIM/Camera/VID_20210520_183012.mp4')).toEqual(camera('2021-05-20T18:30'));
    expect(parseFileNameDate('PXL_20210520_183012345.MP.jpg')).toEqual(camera('2021-05-20T18:30'));
    expect(parseFileNameDate('IMG20210520183012.jpg')).toEqual(camera('2021-05-20T18:30'));
    expect(parseFileNameDate('20210520_183012.heic')).toEqual(camera('2021-05-20T18:30'));
    expect(parseFileNameDate('Screenshot_2021-05-20-18-30-12-123_com.tencent.mm.jpg')).toEqual(camera('2021-05-20T18:30'));
    expect(parseFileNameDate('Screenshot_20210520-183012.png')).toEqual(camera('2021-05-20T18:30'));
    expect(parseFileNameDate('2021-05-20 18.30.12.jpg')).toEqual(camera('2021-05-20T18:30'));
    expect(parseFileNameDate('Screen Shot 2021-05-20 at 18.30.12.png')).toEqual(camera('2021-05-20T18:30'));
    expect(parseFileNameDate('屏幕截图 2021-05-20 183012.png')).toEqual(camera('2021-05-20T18:30'));
  });

  it('微信等保存的命名只给到日，而且是 saved：那是保存时间，不是拍摄时间', () => {
    const saved = (value: string) => ({ date: { value, approx: true }, kind: 'saved' });
    expect(parseFileNameDate('微信图片_20261212000959_123_456.jpg')).toEqual(saved('2026-12-12'));
    expect(parseFileNameDate('微信图片_20210520183012.jpg')).toEqual(saved('2021-05-20'));
    expect(parseFileNameDate('QQ图片20210520183012.png')).toEqual(saved('2021-05-20'));
    expect(parseFileNameDate('IMG-20210520-WA0001.jpg')).toEqual(saved('2021-05-20'));
    expect(parseFileNameDate('WhatsApp Image 2021-05-20 at 18.30.12.jpeg')).toEqual(saved('2021-05-20'));
    expect(parseFileNameDate('photo_2021-05-20_18-30-12.jpg')).toEqual(saved('2021-05-20'));
    // 1621506612345 = 2021-05-20T10:30:12Z；1621469000000 = 2021-05-20T00:03:20Z，在西五区还是 19 日晚上。
    expect(parseFileNameDate('mmexport1621506612345.jpg', { utcOffsetMinutes: 480 })).toEqual(saved('2021-05-20'));
    expect(parseFileNameDate('mmexport1621469000000.jpg', { utcOffsetMinutes: 480 })).toEqual(saved('2021-05-20'));
    expect(parseFileNameDate('mmexport1621469000000.jpg', { utcOffsetMinutes: -300 })).toEqual(saved('2021-05-19'));
    expect(parseFileNameDate('wx_camera_1621506612345.jpg', { utcOffsetMinutes: 0 })).toEqual(saved('2021-05-20'));
  });

  it('日期不存在或命名认不出时返回 null', () => {
    expect(parseFileNameDate('IMG_20210230_183012.jpg')).toBeNull();
    expect(parseFileNameDate('IMG_20211320_183012.jpg')).toBeNull();
    expect(parseFileNameDate('IMG_20210520_253012.jpg')).toBeNull();
    expect(parseFileNameDate('IMG_20210520_183099.jpg')).toBeNull();
    expect(parseFileNameDate('微信图片_20210231.jpg')).toBeNull();
    expect(parseFileNameDate('IMG_18500520_183012.jpg')).toBeNull();
    expect(parseFileNameDate('DSC_0001.JPG')).toBeNull();
    expect(parseFileNameDate('我们的合照.jpg')).toBeNull();
    expect(parseFileNameDate('')).toBeNull();
  });
});

describe('titleHint', () => {
  it('时间部件来自星期、时段和跨了几天，地点用称呼或城市', () => {
    const hangzhou = { name: '断桥', area: { city: '杭州' } };
    // 2021-05-22 是周六。
    expect(titleHint({ time: { start: t('2021-05-22T17:40') }, places: [{ name: '', area: { city: '杭州' } }] })).toBe('周六傍晚，杭州');
    expect(titleHint({ time: { start: t('2021-05-22T02:00') }, places: [hangzhou] })).toBe('周五深夜，断桥');
    expect(titleHint({ time: { start: t('2021-05-22') }, places: [hangzhou] })).toBe('周六，断桥');
    expect(
      titleHint({
        time: { start: t('2021-05-20T09:00'), end: t('2021-05-22T20:00') },
        places: [{ name: '鼓浪屿', area: { city: '厦门' } }, { name: '曾厝垵', area: { city: '厦门' } }],
      }),
    ).toBe('三天，厦门');
    expect(titleHint({ time: { start: t('2021-05-22'), end: t('2021-05-23') }, places: [hangzhou] })).toBe('一个周末，断桥');
    expect(
      titleHint({ time: { start: t('2021-05-21T19:00'), end: t('2021-05-23T12:00') }, places: [hangzhou, { name: '外滩', area: { city: '上海' } }] }),
    ).toBe('一个周末，杭州和上海');
  });

  it('只知道时间时写日期，模糊的时间保持原精度；只知道地点时写地点；都不知道时是空串', () => {
    expect(titleHint({ time: { start: t('2021-05-20T18:30') } })).toBe('2021 年 5 月 20 日');
    expect(titleHint({ time: { start: t('2021-05-20'), end: t('2021-05-22') } })).toBe('2021 年 5 月 20 – 22 日');
    expect(titleHint({ time: { start: t('2021-05') }, places: [{ name: '杭州' }] })).toBe('2021 年 5 月，杭州');
    expect(titleHint({ time: { start: t('2021-05-20', { approx: true }) }, places: [{ name: '杭州' }] })).toBe('约 2021 年 5 月 20 日，杭州');
    expect(titleHint({ places: [{ name: '第一次一起躲雨的屋檐' }] })).toBe('第一次一起躲雨的屋檐');
    expect(titleHint({})).toBe('');
    expect(titleHint({ time: {}, places: [{ name: '  ' }] })).toBe('');
  });
});
