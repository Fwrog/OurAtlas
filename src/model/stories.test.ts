import { freeze, produce } from 'immer';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setClockForTests } from './clock';
import {
  addMedia,
  addVisit,
  createExperience,
  createPlace,
  createWish,
  fulfilWish,
  setYearReview,
  updateCouple,
  upsertVoice,
  type MediaInput,
} from './ops';
import { yearsWithMemories } from './queries';
import {
  anniversaries,
  coverOfVisit,
  experienceLinks,
  localToday,
  mediaDate,
  mediaTimeline,
  memoriesOnThisDay,
  moments,
  placeYears,
  recentPlaces,
  reviewOf,
  storyCard,
  thenAndNow,
  tidyBuckets,
  voicesPending,
  wishesAtPlace,
  wishesOfExperience,
  yearMonths,
} from './stories';
import { emptyIndex, type AtlasIndex, type FuzzyDate, type ID, type Media } from './types';

let tick = 0;
beforeEach(() => {
  tick = 0;
  setClockForTests(() => new Date(Date.UTC(2026, 0, 1) + tick++ * 1000).toISOString());
});
afterEach(() => setClockForTests(null));

let blob = 0;
function photo(d: AtlasIndex, visitId: ID, extra: Partial<MediaInput> = {}): Media {
  const ref = () => ({ id: `blob${blob++}`, size: 1, mime: 'image/jpeg' });
  return addMedia(d, {
    visitId,
    kind: 'image',
    width: 4,
    height: 3,
    takenAtSource: extra.takenAt ? 'exif' : 'unknown',
    variants: { thumb: ref(), view: ref() },
    ...extra,
  });
}

const t = (value: string, extra: Partial<FuzzyDate> = {}): FuzzyDate => ({ value, ...extra });

/** 需求说明里的例子：第一次在一家小店躲雨，几年后回到那里过生日。小店没有坐标。 */
function rainShelter() {
  const d = emptyIndex('2026-01-01T00:00:00.000Z');
  const shop = createPlace(d, { name: '第一次一起躲雨的屋檐', kind: 'spot' });
  const rain = createExperience(d, { title: '那天一起躲的雨', time: { start: t('2019', { season: 'summer' }) } });
  const rainVisit = addVisit(d, rain.id, { placeId: shop.id });
  const rainPhoto = photo(d, rainVisit.id);
  upsertVoice(d, { kind: 'experience', id: rain.id }, 'a', '雨下得很突然，\n我们在屋檐下站了很久。');
  const birthday = createExperience(d, { title: '回来过生日', moment: { label: '生日' } });
  const birthdayVisit = addVisit(d, birthday.id, { placeId: shop.id });
  const cake = photo(d, birthdayVisit.id, { takenAt: t('2023-05-20T19:02') });
  upsertVoice(d, { kind: 'visit', id: birthdayVisit.id }, 'b', '还是那个屋檐。');
  return { d, shop, rain, rainVisit, rainPhoto, birthday, birthdayVisit, cake };
}

describe('躲雨的小店', () => {
  it('同一个没有坐标的地方按年份分成两组，时间不被补全', () => {
    const { d, shop, rain, birthday } = rainShelter();
    const years = placeYears(d, shop.id);
    expect(years.map((y) => y.year)).toEqual([2019, 2023]);
    expect(years[0]!.visits[0]!.experience.id).toBe(rain.id);
    expect(years[0]!.visits[0]!.time).toEqual({ start: { value: '2019', season: 'summer' } });
    expect(years[1]!.visits[0]!.experience.id).toBe(birthday.id);
    expect(years[1]!.visits[0]!.media).toHaveLength(1);
    expect(years[0]!.visits[0]!.voices.map((v) => v.author)).toEqual(['a']);
  });

  it('那时和现在选出两次到访各自的照片', () => {
    const { d, shop, rainPhoto, cake } = rainShelter();
    const pair = thenAndNow(d, shop.id);
    expect(pair?.then.media.id).toBe(rainPhoto.id);
    expect(pair?.then.year).toBe(2019);
    expect(pair?.now.media.id).toBe(cake.id);
    expect(pair?.now.year).toBe(2023);
  });

  it('生日那张卡片认出这是第 2 次来，第一次是 2019 年夏天', () => {
    const { d, shop, rain, birthday } = rainShelter();
    const card = storyCard(d, birthday.id)!;
    expect(card.revisit?.place.id).toBe(shop.id);
    expect(card.revisit?.nth).toBe(2);
    expect(card.revisit?.first.experience.id).toBe(rain.id);
    expect(card.revisit?.first.time).toEqual({ start: { value: '2019', season: 'summer' } });
    expect(card.moment).toEqual({ label: '生日' });
    expect(card.voices).toEqual([{ author: 'b', text: '还是那个屋檐。', voice: expect.objectContaining({ author: 'b' }) }]);
    expect(storyCard(d, rain.id)!.revisit).toBeUndefined();
  });

  it('只记得年份的那张照片不进任何月份', () => {
    const { d, rainPhoto, cake } = rainShelter();
    const groups = mediaTimeline(d);
    expect(groups.map((g) => g.label)).toEqual(['2023 年 5 月', '2019 年（月份不详）']);
    expect(groups[1]).toEqual({ year: 2019, label: '2019 年（月份不详）', media: [rainPhoto] });
    expect(groups[0]!.media).toEqual([cake]);
    expect(mediaDate(d, rainPhoto)).toEqual({ value: '2019', season: 'summer' });
  });
});

describe('storyCard', () => {
  it('封面排第一，最多 4 张，地点去重，每个人最多一条摘录', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const lake = createPlace(d, { name: '湖边' });
    const exp = createExperience(d, { title: '散步', time: { start: t('2021-05-20') } });
    const v1 = addVisit(d, exp.id, { placeId: lake.id });
    const v2 = addVisit(d, exp.id, { placeId: lake.id });
    const shots = [1, 2, 3].map(() => photo(d, v1.id));
    const late = [4, 5].map(() => photo(d, v2.id));
    d.experiences[exp.id]!.coverMediaId = late[1]!.id;
    upsertVoice(d, { kind: 'visit', id: v1.id }, 'a', '在到访上写的');
    upsertVoice(d, { kind: 'experience', id: exp.id }, 'a', '在经历上写的' + '很长'.repeat(80));
    const card = storyCard(d, exp.id)!;
    expect(card.media.map((m) => m.id)).toEqual([late[1]!.id, ...shots.map((m) => m.id)]);
    expect(card.mediaCount).toBe(5);
    expect(card.places.map((p) => p.id)).toEqual([lake.id]);
    expect(card.visitCount).toBe(2);
    expect(card.voices).toHaveLength(1);
    expect(card.voices[0]!.text.startsWith('在经历上写的')).toBe(true);
    expect(card.voices[0]!.text.endsWith('…')).toBe(true);
    expect([...card.voices[0]!.text].length).toBe(121);
    expect(card.revisit).toBeUndefined();
  });

  it('没有照片、没有地点的纯文字回忆也能成卡；不存在的经历返回 undefined', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const exp = createExperience(d, {});
    const card = storyCard(d, exp.id)!;
    expect(card).toMatchObject({ media: [], mediaCount: 0, places: [], voices: [], visitCount: 0, fulfilledWishes: [] });
    expect(card.time).toBeUndefined();
    expect(card.cover).toBeUndefined();
    expect(storyCard(d, 'missing')).toBeUndefined();
  });

  it('前后说不清或时间待补时不说「第几次来」', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const park = createPlace(d, { name: '公园' });
    const year = createExperience(d, { time: { start: t('2019') } });
    addVisit(d, year.id, { placeId: park.id });
    const may = createExperience(d, { time: { start: t('2019-05') } });
    addVisit(d, may.id, { placeId: park.id });
    const unknown = createExperience(d, {});
    addVisit(d, unknown.id, { placeId: park.id });
    expect(storyCard(d, may.id)!.revisit).toBeUndefined();
    expect(storyCard(d, unknown.id)!.revisit).toBeUndefined();
    const later = createExperience(d, { time: { start: t('2020-01-02') } });
    addVisit(d, later.id, { placeId: park.id });
    expect(storyCard(d, later.id)!.revisit).toMatchObject({ nth: 3, first: { experience: { id: year.id } } });
  });

  it('同一段经历来两次算一次；有好几个地方来过时挑最具体的那个', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const city = createPlace(d, { name: '杭州', kind: 'city' });
    const bench = createPlace(d, { name: '湖边长椅', kind: 'spot', parentId: city.id });
    const first = createExperience(d, { time: { start: t('2018-10-01') } });
    addVisit(d, first.id, { placeId: city.id });
    addVisit(d, first.id, { placeId: city.id });
    addVisit(d, first.id, { placeId: bench.id });
    const again = createExperience(d, { time: { start: t('2022-10-01') } });
    addVisit(d, again.id, { placeId: city.id });
    addVisit(d, again.id, { placeId: bench.id });
    expect(storyCard(d, again.id)!.revisit).toMatchObject({ place: { id: bench.id }, nth: 2 });
  });
});

describe('心愿', () => {
  it('从经历和地方都能找回心愿；没实现的排在前面', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const sea = createPlace(d, { name: '海边' });
    const done = createWish(d, { title: '一起看日出', placeId: sea.id });
    const open = createWish(d, { title: '坐同一张桌子', placeId: sea.id });
    const exp = createExperience(d, { title: '看日出' });
    fulfilWish(d, done.id, exp.id);
    expect(wishesOfExperience(d, exp.id).map((w) => w.id)).toEqual([done.id]);
    expect(wishesAtPlace(d, sea.id).map((w) => w.id)).toEqual([open.id, done.id]);
    expect(storyCard(d, exp.id)!.fulfilledWishes.map((w) => w.id)).toEqual([done.id]);
  });
});

describe('placeYears', () => {
  it('跨年的到访放在开始的那年，时间待补的一组放最后，可以连同下级地方一起看', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const park = createPlace(d, { name: '公园', kind: 'district' });
    const bench = createPlace(d, { name: '长椅', parentId: park.id });
    const nye = createExperience(d, { time: { start: t('2020-12-31'), end: t('2021-01-01') } });
    addVisit(d, nye.id, { placeId: park.id });
    const someday = createExperience(d, {});
    addVisit(d, someday.id, { placeId: park.id });
    const sit = createExperience(d, { time: { start: t('2022-04') } });
    addVisit(d, sit.id, { placeId: bench.id });
    expect(placeYears(d, park.id).map((y) => y.year)).toEqual([2020, null]);
    const all = placeYears(d, park.id, { includeDescendants: true });
    expect(all.map((y) => y.year)).toEqual([2020, 2022, null]);
    expect(all[1]!.visits[0]!.place.id).toBe(bench.id);
    expect(placeYears(d, 'missing')).toEqual([]);
  });

  it('只有一个年份有照片时，没有「那时和现在」', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const park = createPlace(d, { name: '公园' });
    const a = createExperience(d, { time: { start: t('2020-05') } });
    photo(d, addVisit(d, a.id, { placeId: park.id }).id);
    const b = createExperience(d, { time: { start: t('2023-05') } });
    addVisit(d, b.id, { placeId: park.id });
    expect(thenAndNow(d, park.id)).toBeNull();
  });

  it('到访的代表照片：经历指定的封面在这次到访里就用它，否则先图片后视频', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const exp = createExperience(d, {});
    const v = addVisit(d, exp.id);
    const clip = photo(d, v.id, { kind: 'video' });
    const still = photo(d, v.id);
    expect(coverOfVisit(d, v.id)?.id).toBe(still.id);
    d.experiences[exp.id]!.coverMediaId = clip.id;
    expect(coverOfVisit(d, v.id)?.id).toBe(clip.id);
  });
});

describe('mediaTimeline', () => {
  it('从新到旧，月份不详放在那年最后，没有时间的在最后；照片没有时间时用到访的时间', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const exp = createExperience(d, {});
    const v = addVisit(d, exp.id);
    const may = photo(d, v.id, { takenAt: t('2021-05-20T10:00') });
    const mayLate = photo(d, v.id, { takenAt: t('2021-05-21') });
    const dec = photo(d, v.id, { takenAt: t('2021-12') });
    const yearOnly = photo(d, v.id, { takenAt: t('2021') });
    const unknown = photo(d, addVisit(d, createExperience(d, {}).id).id);
    const other = createExperience(d, { time: { start: t('2020-03-08') } });
    const fromVisit = photo(d, addVisit(d, other.id).id);
    const groups = mediaTimeline(d);
    expect(groups.map((g) => g.label)).toEqual([
      '2021 年 12 月',
      '2021 年 5 月',
      '2021 年（月份不详）',
      '2020 年 3 月',
      '时间待补',
    ]);
    expect(groups[0]!.media).toEqual([dec]);
    expect(groups[1]!.media).toEqual([mayLate, may]);
    expect(groups[2]).toEqual({ year: 2021, label: '2021 年（月份不详）', media: [yearOnly] });
    expect(groups[3]).toMatchObject({ year: 2020, month: 3, media: [fromVisit] });
    expect(groups[4]).toEqual({ label: '时间待补', media: [unknown] });
  });

  it('空库没有分组', () => {
    expect(mediaTimeline(emptyIndex('2026-01-01T00:00:00.000Z'))).toEqual([]);
  });
});

describe('memoriesOnThisDay', () => {
  function sample() {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const y2019 = createExperience(d, { title: '2019', time: { start: t('2019-12-18T20:00') } });
    const y2024 = createExperience(d, { title: '2024', time: { start: t('2024-12-17') } });
    const thisYear = createExperience(d, { title: '今年', time: { start: t('2026-12-18') } });
    const monthOnly = createExperience(d, { title: '只记得月份', time: { start: t('2022-12') } });
    const trip = createExperience(d, { title: '跨年旅行', time: { start: t('2022-12-30'), end: t('2023-01-02') } });
    return { d, y2019, y2024, thisYear, monthOnly, trip };
  }

  it('排除今年，按几年前分组，只认精确到日的时间', () => {
    const { d, y2019 } = sample();
    const groups = memoriesOnThisDay(d, { year: 2026, month: 12, day: 18 });
    expect(groups).toEqual([
      { yearsAgo: 7, year: 2019, items: [expect.objectContaining({ experience: y2019, year: 2019, daysFromToday: 0 })] },
    ]);
  });

  it('前后几天的窗口；跨年的旅行算在那一天所在的年份；同一段经历只出现一次', () => {
    const { d, y2019, y2024, trip } = sample();
    const groups = memoriesOnThisDay(d, { year: 2026, month: 12, day: 18 }, 1);
    expect(groups.map((g) => [g.yearsAgo, g.items.map((i) => i.experience.id)])).toEqual([
      [2, [y2024.id]],
      [7, [y2019.id]],
    ]);
    expect(groups[0]!.items[0]!.daysFromToday).toBe(-1);
    const newYear = memoriesOnThisDay(d, { year: 2027, month: 1, day: 1 }, 2);
    expect(newYear).toEqual([
      { yearsAgo: 4, year: 2023, items: [expect.objectContaining({ experience: trip, year: 2023, daysFromToday: 0 })] },
    ]);
  });

  it('平年的 2 月 28 日带上闰年 2 月 29 日；日期无效时返回空', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const leap = createExperience(d, { time: { start: t('2024-02-29') } });
    expect(memoriesOnThisDay(d, { year: 2025, month: 2, day: 28 })[0]!.items[0]!.experience.id).toBe(leap.id);
    expect(memoriesOnThisDay(d, { year: 2025, month: 2, day: 29 })).toEqual([]);
  });
});

describe('重要时刻与纪念日', () => {
  it('重要时刻按时间排序，时间待补的在最后，没起名字的没有 label', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const later = createExperience(d, { title: '第一次旅行', time: { start: t('2020-07') }, moment: { label: ' 第一次旅行 ' } });
    const first = createExperience(d, { title: '在一起', time: { start: t('2019-05-20') }, moment: {} });
    const unknown = createExperience(d, { moment: { label: '表白' } });
    createExperience(d, { title: '普通的一天', time: { start: t('2018-01-01') } });
    const list = moments(d);
    expect(list.map((m) => m.experience.id)).toEqual([first.id, later.id, unknown.id]);
    expect(list[0]!.label).toBeUndefined();
    expect(list[1]!.label).toBe('第一次旅行');
  });

  it('在一起的日子精确到日时给出第几周年还有几天，以及在一起的第几天', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    updateCouple(d, { since: t('2019-05-20') });
    const [soon] = anniversaries(d, { year: 2026, month: 5, day: 8 });
    expect(soon).toMatchObject({ kind: 'together', next: { nth: 7, inDays: 12, date: { year: 2026, month: 5, day: 20 } } });
    expect(soon!.text).toBe('在一起 7 周年还有 12 天');
    const [today] = anniversaries(d, { year: 2026, month: 5, day: 20 });
    expect(today!.text).toBe('今天是在一起 7 周年');
    expect(today!.next?.inDays).toBe(0);
    const [after] = anniversaries(d, { year: 2026, month: 12, day: 18 });
    expect(after!.next).toEqual({ nth: 8, date: { year: 2027, month: 5, day: 20 }, inDays: 153 });
    expect(after!.dayNumber).toBe(2770);
    const [first] = anniversaries(d, { year: 2019, month: 5, day: 20 });
    expect(first).toMatchObject({ dayNumber: 1, text: '今天是在一起的第 1 天' });
  });

  it('只到月、只到年或「大约」时不虚构日期', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const today = { year: 2026, month: 12, day: 18 };
    updateCouple(d, { since: t('2019-05') });
    let [a] = anniversaries(d, today);
    expect(a!.next).toBeUndefined();
    expect(a!.dayNumber).toBeUndefined();
    expect(a!.text).toBe('2019 年 5 月在一起，已经 7 年多了');
    expect(anniversaries(d, { year: 2026, month: 5, day: 1 })[0]!.text).toBe('2019 年 5 月在一起，这个月满 7 年');
    updateCouple(d, { since: t('2019', { season: 'summer' }) });
    [a] = anniversaries(d, today);
    expect(a!.text).toBe('2019 年夏天在一起，今年是第 8 个年头');
    updateCouple(d, { since: t('2019-05-20', { approx: true }) });
    [a] = anniversaries(d, today);
    expect(a!.next).toBeUndefined();
    expect(a!.text).toBe('约 2019 年 5 月 20 日在一起，已经 7 年多了');
  });

  it('2 月 29 日在平年按 2 月 28 日过；没设日子时只有重要时刻的周年', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    updateCouple(d, { since: t('2024-02-29') });
    expect(anniversaries(d, { year: 2025, month: 2, day: 28 })[0]!.text).toBe('今天是在一起 1 周年');
    const e = emptyIndex('2026-01-01T00:00:00.000Z');
    const trip = createExperience(e, { title: '第一次旅行', time: { start: t('2020-12-20') }, moment: {} });
    createExperience(e, { time: { start: t('2020-12-20', { approx: true }) }, moment: { label: '大约' } });
    createExperience(e, { time: { start: t('2020-06-01') }, moment: { label: '太远' } });
    const list = anniversaries(e, { year: 2026, month: 12, day: 18 });
    expect(list).toEqual([
      expect.objectContaining({ kind: 'moment', experience: trip, label: '第一次旅行', text: '「第一次旅行」6 周年还有 2 天' }),
    ]);
  });
});

describe('reviewOf', () => {
  it('解析已挑的内容并跳过已不在的；候选里有这一年第一次去的地方', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const old = createPlace(d, { name: '老地方' });
    const fresh = createPlace(d, { name: '新地方' });
    const yearOnly = createPlace(d, { name: '只记得年份' });
    const a = createExperience(d, { time: { start: t('2020-05-01') } });
    addVisit(d, a.id, { placeId: old.id });
    const b = createExperience(d, { time: { start: t('2021-06-01') } });
    addVisit(d, b.id, { placeId: old.id });
    addVisit(d, b.id, { placeId: fresh.id });
    const c = createExperience(d, { time: { start: t('2021') } });
    addVisit(d, c.id, { placeId: yearOnly.id });
    setYearReview(d, 2021, [{ kind: 'experience', id: b.id, note: ' 最难忘 ' }, { kind: 'place', id: fresh.id }]);
    upsertVoice(d, { kind: 'review', id: '2021' }, 'a', '这一年很好');
    d.reviews['2021']!.picks.push({ kind: 'place', id: 'gone' });
    const view = reviewOf(d, 2021);
    expect(view.reviewId).toBe('2021');
    expect(view.picks).toEqual([
      { kind: 'experience', experience: d.experiences[b.id], note: '最难忘' },
      { kind: 'place', place: fresh },
    ]);
    expect(view.voices.map((v) => v.text)).toEqual(['这一年很好']);
    expect(view.candidates.experiences.map((e) => e.id)).toEqual([c.id, b.id]);
    expect(view.candidates.firstTimePlaces.map((p) => p.id)).toEqual([yearOnly.id, fresh.id]);
    expect(view.candidates.places.map((p) => p.place.id)).toEqual(expect.arrayContaining([old.id, fresh.id, yearOnly.id]));
    const empty = reviewOf(d, 2030);
    expect(empty.review).toBeUndefined();
    expect(empty.picks).toEqual([]);
    expect(empty.candidates).toEqual({ experiences: [], places: [], firstTimePlaces: [] });
  });
});

describe('experienceLinks', () => {
  it('只连有坐标的地方；没确认过顺序时是 recorded', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const geo = (lat: number) => ({ point: { lat, lng: 120 }, precision: 'exact' as const, source: 'manual' as const });
    const a = createPlace(d, { name: 'A', geo: geo(30) });
    const b = createPlace(d, { name: 'B', geo: geo(31) });
    const nowhere = createPlace(d, { name: '没坐标' });
    const exp = createExperience(d, {});
    addVisit(d, exp.id, { placeId: a.id });
    addVisit(d, exp.id, { placeId: nowhere.id });
    addVisit(d, exp.id);
    addVisit(d, exp.id, { placeId: b.id });
    addVisit(d, exp.id, { placeId: b.id });
    expect(experienceLinks(d, exp.id)).toEqual([
      { from: { lat: 30, lng: 120 }, to: { lat: 31, lng: 120 }, style: 'recorded' },
    ]);
    d.experiences[exp.id]!.orderConfirmed = true;
    expect(experienceLinks(d, exp.id)[0]!.style).toBe('confirmed');
    expect(experienceLinks(d, 'missing')).toEqual([]);
  });
});

describe('轮到你写几句', () => {
  it('对方写了、我还没写的经历；我在到访上写过也算写过', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const one = createExperience(d, {});
    upsertVoice(d, { kind: 'experience', id: one.id }, 'b', '你还记得吗');
    const two = createExperience(d, {});
    const v = addVisit(d, two.id);
    upsertVoice(d, { kind: 'visit', id: v.id }, 'b', '那家店');
    upsertVoice(d, { kind: 'visit', id: v.id }, 'a', '记得');
    const three = createExperience(d, {});
    upsertVoice(d, { kind: 'experience', id: three.id }, 'b', '后来写的');
    expect(voicesPending(d, 'a').map((p) => [p.experience.id, p.from])).toEqual([
      [three.id, 'b'],
      [one.id, 'b'],
    ]);
    expect(voicesPending(d, 'b')).toEqual([]);
  });
});

describe('tidyBuckets', () => {
  it('各个抽屉的内容与边界', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const undated = createExperience(d, { title: '不知道哪天' });
    const textOnly = createExperience(d, { title: '只写了字' });
    addVisit(d, textOnly.id); // 旧版编辑器给纯文字回忆建的空到访
    const noVisits = createExperience(d, { title: '没有到访', time: { start: t('2020') } });
    const dated = createExperience(d, { title: '有时间', time: { start: t('2021-03') } });
    const lost = addVisit(d, dated.id);
    photo(d, lost.id, { originalGeo: { lat: 30, lng: 120 } });
    photo(d, lost.id, { originalGeo: { lat: 30.002, lng: 120.002 } });
    photo(d, lost.id, { originalGeo: { lat: 30.004, lng: 120.004 } });
    const used = createPlace(d, { name: '常去的小店' });
    createPlace(d, { name: '从没用过' });
    const wished = createPlace(d, { name: '想去的海边' });
    createWish(d, { title: '看海', placeId: wished.id });
    addVisit(d, dated.id, { placeId: used.id });
    const fromFile = photo(d, lost.id, { takenAt: t('2021-03-02', { approx: true }), takenAtSource: 'file' });
    photo(d, lost.id, { takenAt: t('2021', { approx: true }), takenAtSource: 'manual' });
    const roughExif = photo(d, lost.id, { takenAt: t('2021-03-01', { approx: true }), takenAtSource: 'exif' });
    upsertVoice(d, { kind: 'experience', id: dated.id }, 'b', '补一句');

    const buckets = tidyBuckets(d, 'a');
    expect(buckets.undated.map((x) => x.experience.id)).toEqual(expect.arrayContaining([undated.id, textOnly.id]));
    expect(buckets.undated.map((x) => x.experience.id)).not.toContain(noVisits.id);
    expect(buckets.placeless.map((x) => x.visit.id)).toEqual([lost.id]);
    expect(buckets.placeless[0]!.photoPoint).toEqual({ lat: 30.002, lng: 120.002 });
    expect(buckets.placeless[0]!.mediaCount).toBe(6);
    expect(buckets.placeless[0]!.media).toHaveLength(4);
    expect(buckets.unmapped.map((x) => [x.place.id, x.visitCount, x.wishes.length])).toEqual([
      [used.id, 1, 0],
      [wished.id, 0, 1],
    ]);
    expect(buckets.roughTimes.map((x) => [x.media.id, x.reason])).toEqual([
      [roughExif.id, 'approx'],
      [fromFile.id, 'file'],
    ]);
    expect(buckets.pendingVoices.map((x) => x.experience.id)).toEqual([dated.id]);
    expect(buckets.total).toBe(
      buckets.undated.length + buckets.placeless.length + buckets.unmapped.length + buckets.roughTimes.length + 1,
    );
    expect(tidyBuckets(d).pendingVoices).toEqual([]);
  });

  it('空库什么都不用整理', () => {
    expect(tidyBuckets(emptyIndex('2026-01-01T00:00:00.000Z'), 'a')).toEqual({
      undated: [],
      placeless: [],
      unmapped: [],
      roughTimes: [],
      pendingVoices: [],
      total: 0,
    });
  });
});

describe('recentPlaces', () => {
  it('按最近一次到访排序，时间待补的排后面', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const a = createPlace(d, { name: 'A' });
    const b = createPlace(d, { name: 'B' });
    const c = createPlace(d, { name: 'C' });
    const e1 = createExperience(d, { time: { start: t('2019-01-01'), end: t('2024-02-01') } });
    addVisit(d, e1.id, { placeId: a.id });
    const e2 = createExperience(d, { time: { start: t('2023-05-01') } });
    addVisit(d, e2.id, { placeId: b.id });
    addVisit(d, e2.id, { placeId: a.id, time: { start: t('2018') } });
    const e3 = createExperience(d, {});
    addVisit(d, e3.id, { placeId: c.id });
    const rows = recentPlaces(d, 5);
    expect(rows.map((r) => r.place.id)).toEqual([a.id, b.id, c.id]);
    expect(rows[0]).toMatchObject({ visitCount: 2, lastTime: { start: t('2019-01-01'), end: t('2024-02-01') } });
    expect(rows[2]!.lastTime).toBeUndefined();
    expect(recentPlaces(d, 1)).toHaveLength(1);
  });
});

describe('yearMonths', () => {
  it('跨月的到访每个月都算，只记得年份的不归进月份，年份与 yearsWithMemories 一致', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    createExperience(d, { time: { start: t('2021-05-30'), end: t('2021-06-02') } });
    createExperience(d, { time: { start: t('2021', { season: 'winter' }) } });
    const trip = createExperience(d, { time: { start: t('2022') } });
    addVisit(d, trip.id, { time: { start: t('2022-08-01') } });
    createExperience(d, { time: { start: t('2023-11'), end: t('2024-01') } });
    createExperience(d, { time: { start: t('2018'), end: t('2020') } });
    createExperience(d, {});
    const rows = yearMonths(d);
    expect(rows).toEqual([
      { year: 2018, months: [], monthUnknown: true },
      { year: 2019, months: [], monthUnknown: true },
      { year: 2020, months: [], monthUnknown: true },
      { year: 2021, months: [5, 6], monthUnknown: true },
      { year: 2022, months: [8], monthUnknown: false },
      { year: 2023, months: [11, 12], monthUnknown: false },
      { year: 2024, months: [1], monthUnknown: false },
    ]);
    expect(rows.map((r) => r.year)).toEqual(yearsWithMemories(d));
  });
});

describe('不可变快照', () => {
  it('immer 冻结的索引可以反复查询；改了文字之后拿到的是新结果', () => {
    const { d, birthday } = rainShelter();
    const frozen = freeze(d, true);
    expect(storyCard(frozen, birthday.id)!.voices.map((v) => v.author)).toEqual(['b']);
    expect(storyCard(frozen, birthday.id)!.voices.map((v) => v.author)).toEqual(['b']);
    const next = produce(frozen, (draft) => {
      upsertVoice(draft, { kind: 'experience', id: birthday.id }, 'a', '许了一个愿');
    });
    expect(storyCard(next, birthday.id)!.voices.map((v) => [v.author, v.text])).toEqual([
      ['b', '还是那个屋檐。'],
      ['a', '许了一个愿'],
    ]);
    expect(storyCard(frozen, birthday.id)!.voices).toHaveLength(1);
  });
});

describe('localToday', () => {
  it('取 nowIso 的时刻，按本机日历给出年月日', () => {
    const iso = '2026-12-18T16:30:00.000Z';
    const local = new Date(iso);
    expect(localToday(iso)).toEqual({ year: local.getFullYear(), month: local.getMonth() + 1, day: local.getDate() });
    // 缺省时跟着 nowIso 走，测试换了时钟也一样。
    setClockForTests(() => iso);
    expect(localToday()).toEqual(localToday(iso));
  });
});
