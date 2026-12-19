import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setClockForTests } from '@/model/clock';
import { addMedia, addVisit, createExperience, createPlace, createWish, fulfilWish } from '@/model/ops';
import { emptyIndex } from '@/model/types';
import type { AtlasIndex, FuzzyTime, GeoPrecision } from '@/model/types';
import { draftMarkers, filterKey, filterTargets, placeStamps, placeTargets, readFilter, stampMarkers, timelineLinkOf } from './markers';

let tick = 0;
beforeEach(() => {
  tick = 0;
  setClockForTests(() => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)).toISOString());
});
afterEach(() => setClockForTests(null));

const day = (value: string): FuzzyTime => ({ start: { value } });

function library(): AtlasIndex {
  return emptyIndex('2026-01-01T00:00:00.000Z', ['小山', '小河']);
}

function place(d: AtlasIndex, name: string, lat = 31.2, lng = 121.4, precision: GeoPrecision = 'exact') {
  return createPlace(d, { name, kind: 'spot', geo: { point: { lat, lng }, precision, source: 'map' } }, 'a').id;
}

let blob = 0;
function photo(d: AtlasIndex, visitId: string) {
  blob += 1;
  const ref = { id: blob.toString(16).padStart(32, '0'), size: 10, mime: 'image/webp' };
  return addMedia(d, { kind: 'image', visitId, takenAtSource: 'unknown', width: 40, height: 30, variants: { thumb: ref, view: ref } }, 'a');
}

function memory(d: AtlasIndex, placeId: string | undefined, time?: FuzzyTime, opts: { title?: string; photos?: number; moment?: { label?: string } } = {}) {
  const experience = createExperience(d, {
    title: opts.title ?? '',
    ...(time ? { time } : {}),
    ...(opts.moment ? { moment: opts.moment } : {}),
  }, 'a');
  const visit = addVisit(d, experience.id, placeId ? { placeId } : {}, 'a');
  const media = Array.from({ length: opts.photos ?? 0 }, () => photo(d, visit.id));
  return { experience, visit, media };
}

describe('placeStamps', () => {
  it('不画没有到访、也不是心愿的地方，也不画没有坐标的地方', () => {
    const d = library();
    place(d, '刚建的地方');
    const noGeo = createPlace(d, { name: '没坐标', kind: 'spot' }, 'a').id;
    memory(d, noGeo, day('2023-05-01'));
    const visited = place(d, '去过');
    memory(d, visited, day('2023-05-01'));

    const stamps = placeStamps(d);
    expect(stamps.map((s) => s.place.name)).toEqual(['去过']);
  });

  it('只有未实现心愿的地方画成心愿；实现了的心愿不再单独成票', () => {
    const d = library();
    const dream = place(d, '想去');
    createWish(d, { title: '看极光', placeId: dream }, 'a');
    const done = place(d, '去成了');
    const wish = createWish(d, { title: '吃面', placeId: done }, 'a');
    const { experience } = memory(d, undefined, day('2024-01-01'));
    fulfilWish(d, wish.id, experience.id, 'a');

    const stamps = placeStamps(d);
    expect(stamps).toHaveLength(1);
    expect(stamps[0]).toMatchObject({ kind: 'wish' });
    expect(stampMarkers(stamps)[0]).toMatchObject({ id: dream, kind: 'wish', count: 0 });
  });

  it('去过的在前，最近去过的排最前，心愿在最后', () => {
    const d = library();
    const wish = place(d, '心愿');
    createWish(d, { title: '去看看', placeId: wish }, 'a');
    const old = place(d, '早');
    memory(d, old, day('2019-03-01'));
    const recent = place(d, '近');
    memory(d, recent, day('2024-03-01'));

    expect(placeStamps(d).map((s) => s.place.name)).toEqual(['近', '早', '心愿']);
  });
});

describe('stampMarkers', () => {
  it('封面取最近一次有照片的回忆，后面叠较早的；数量按经历算', () => {
    const d = library();
    const id = place(d, '外滩');
    const a = memory(d, id, day('2019-05-01'), { photos: 1 });
    const b = memory(d, id, day('2021-05-01'), { photos: 1 });
    memory(d, id, day('2023-05-01'));
    // 同一段经历里第二次到访不多算一段
    addVisit(d, b.experience.id, { placeId: id }, 'a');

    const [marker] = stampMarkers(placeStamps(d));
    expect(marker).toMatchObject({ kind: 'place', count: 3, date: { value: '2023-05-01' } });
    expect(marker!.photo).toEqual(b.media[0]!.variants.thumb);
    expect(marker!.behind).toEqual([a.media[0]!.variants.thumb]);
  });

  it('重要时刻用纪念戳，带上名字', () => {
    const d = library();
    const id = place(d, '海边');
    memory(d, id, day('2020-02-14'), { moment: { label: '求婚' } });
    memory(d, id, day('2024-08-01'));

    const [marker] = stampMarkers(placeStamps(d));
    expect(marker!.moment).toEqual({ label: '求婚' });
    expect(marker!.date).toEqual({ value: '2020-02-14' });
  });

  it('没有照片时不给封面（界面画地名首字）', () => {
    const d = library();
    memory(d, place(d, '公园'), day('2022-01-01'));
    const [marker] = stampMarkers(placeStamps(d));
    expect(marker!.photo).toBeUndefined();
    expect(marker!.behind).toBeUndefined();
  });

  it('选了年份：别的年份和心愿变淡而不是消失，日期换成这一年的', () => {
    const d = library();
    const both = place(d, '两年都去');
    memory(d, both, day('2022-06-01'));
    memory(d, both, day('2023-05-20'));
    const only22 = place(d, '只去过一次');
    memory(d, only22, day('2022-07-01'));
    const wish = place(d, '心愿');
    createWish(d, { title: '去', placeId: wish }, 'a');

    const markers = stampMarkers(placeStamps(d), { filter: { year: 2022, month: null } });
    const by = Object.fromEntries(markers.map((m) => [m.id, m]));
    expect(markers).toHaveLength(3);
    expect(by[both]).toMatchObject({ dimmed: false, count: 1, date: { value: '2022-06-01' } });
    expect(by[only22]!.dimmed).toBe(false);
    expect(by[wish]!.dimmed).toBe(true);

    const in2023 = stampMarkers(placeStamps(d), { filter: { year: 2023, month: null } });
    expect(in2023.find((m) => m.id === only22)!.dimmed).toBe(true);
  });

  it('选了月份：只记得年份的回忆变淡，不被归进那个月；「待补」只亮时间待补的', () => {
    const d = library();
    const may = place(d, '五月');
    memory(d, may, day('2023-05-03'));
    const yearOnly = place(d, '只记得年份');
    memory(d, yearOnly, { start: { value: '2023' } });
    const undated = place(d, '不记得');
    memory(d, undated);

    const inMay = stampMarkers(placeStamps(d), { filter: { year: 2023, month: 5 } });
    const dim = Object.fromEntries(inMay.map((m) => [m.id, m.dimmed]));
    expect(dim).toEqual({ [may]: false, [yearOnly]: true, [undated]: true });

    const unknownMonth = stampMarkers(placeStamps(d), { filter: { year: 2023, month: 'unknown' } });
    expect(unknownMonth.find((m) => m.id === yearOnly)!.dimmed).toBe(false);

    const unknownYear = stampMarkers(placeStamps(d), { filter: { year: 'unknown', month: null } });
    expect(Object.fromEntries(unknownYear.map((m) => [m.id, m.dimmed]))).toEqual({ [may]: true, [yearOnly]: true, [undated]: false });
  });

  it('页面聚焦时，其余邮票变淡；选中的放大', () => {
    const d = library();
    const a = place(d, '甲');
    const b = place(d, '乙');
    memory(d, a, day('2023-01-01'));
    memory(d, b, day('2023-02-01'));
    const markers = stampMarkers(placeStamps(d), { highlight: new Set([a]), selected: b });
    const by = Object.fromEntries(markers.map((m) => [m.id, m]));
    expect(by[a]).toMatchObject({ dimmed: false, selected: false });
    expect(by[b]).toMatchObject({ dimmed: true, selected: true });
  });
});

describe('draftMarkers', () => {
  it('页面讲到的、还没去过的地方画成草稿戳；已经有邮票或没有坐标的跳过', () => {
    const d = library();
    const fresh = place(d, '新地方');
    const stamped = place(d, '去过');
    const noGeo = createPlace(d, { name: '没坐标', kind: 'spot' }, 'a').id;
    const drafts = draftMarkers(d, [fresh, stamped, noGeo, fresh], new Set([stamped]), fresh);
    expect(drafts).toEqual([expect.objectContaining({ id: fresh, kind: 'mentioned', selected: true, label: '新地方' })]);
  });
});

describe('框选与网址', () => {
  it('filterTargets 只框这一年有回忆的地方，placeTargets 跳过没有坐标的', () => {
    const d = library();
    const a = place(d, '甲', 30, 120, 'city');
    const b = place(d, '乙', 40, 116);
    memory(d, a, day('2022-01-01'));
    memory(d, b, day('2023-01-01'));
    const noGeo = createPlace(d, { name: '没坐标', kind: 'spot' }, 'a').id;

    expect(filterTargets(placeStamps(d), { year: 2022, month: null })).toEqual([{ point: { lat: 30, lng: 120 }, precision: 'city' }]);
    expect(placeTargets(d, [b, noGeo, b])).toEqual([{ point: { lat: 40, lng: 116 }, precision: 'exact' }]);
  });

  it('readFilter 读懂 ?year=&month=，读不懂的当没选', () => {
    const read = (q: string) => readFilter(new URLSearchParams(q));
    expect(read('')).toEqual({ year: 'all', month: null });
    expect(read('year=2023&month=5')).toEqual({ year: 2023, month: 5 });
    expect(read('year=2023&month=13')).toEqual({ year: 2023, month: null });
    expect(read('year=2023&month=unknown')).toEqual({ year: 2023, month: 'unknown' });
    expect(read('year=unknown&month=5')).toEqual({ year: 'unknown', month: null });
    expect(read('year=abc')).toEqual({ year: 'all', month: null });
    expect(filterKey({ year: 2023, month: 5 })).not.toBe(filterKey({ year: 2023, month: null }));
  });
});

describe('timelineLinkOf', () => {
  it('日期轮选了哪一格，「翻开…」就链到时间线的哪一页，待补和没记月份的也带过去', () => {
    expect(timelineLinkOf({ year: 'all', month: null })).toBeNull();
    expect(timelineLinkOf({ year: 2023, month: null })).toEqual({ to: '/time/2023', label: '翻开 2023 年' });
    expect(timelineLinkOf({ year: 2023, month: 5 })).toEqual({ to: '/time/2023?month=5', label: '翻开 2023 年 5 月' });
    expect(timelineLinkOf({ year: 2023, month: 'unknown' })).toEqual({ to: '/time/2023?month=unknown', label: '翻开 2023 年没记月份的回忆' });
    expect(timelineLinkOf({ year: 'unknown', month: null })).toEqual({ to: '/time/unknown', label: '翻开时间待补的回忆' });
  });
});
