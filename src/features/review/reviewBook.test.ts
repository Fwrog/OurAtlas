import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setClockForTests } from '@/model/clock';
import { addMedia, addVisit, createExperience, createPlace, setYearReview, type MediaInput } from '@/model/ops';
import { reviewOf } from '@/model/stories';
import { emptyIndex, type AtlasIndex, type FuzzyDate, type ID } from '@/model/types';
import {
  AUTO_PICK_LIMIT,
  autoPicks,
  bookPicks,
  coverPhoto,
  firstLine,
  latestReviewYear,
  neighbourYears,
  parseReviewYear,
  reviewCards,
} from './reviewBook';

let tick = 0;
beforeEach(() => {
  tick = 0;
  setClockForTests(() => new Date(Date.UTC(2026, 0, 1) + tick++ * 1000).toISOString());
});
afterEach(() => setClockForTests(null));

let blob = 0;
function photos(d: AtlasIndex, visitId: ID, n: number, extra: Partial<MediaInput> = {}) {
  for (let i = 0; i < n; i++) {
    const ref = () => ({ id: `blob${blob++}`, size: 1, mime: 'image/jpeg' });
    addMedia(d, { visitId, kind: 'image', width: 4, height: 3, takenAtSource: 'unknown', variants: { thumb: ref(), view: ref() }, ...extra });
  }
}

const day = (value: string): { start: FuzzyDate } => ({ start: { value } });

/** 一年里的几段：照片多少不一，有一个重要时刻，有一段去了今年第一次去的地方。 */
function year2023() {
  const d = emptyIndex('2026-01-01T00:00:00.000Z');
  const home = createPlace(d, { name: '家门口的面馆', kind: 'spot' });
  const sea = createPlace(d, { name: '海边', kind: 'spot' });
  // 面馆以前就去过：不是「今年第一次」。
  const old = createExperience(d, { title: '第一次吃面', time: day('2021-03-01') });
  addVisit(d, old.id, { placeId: home.id });

  const noodles = createExperience(d, { title: '又去吃面', time: day('2023-01-10') });
  photos(d, addVisit(d, noodles.id, { placeId: home.id }).id, 30);
  const together = createExperience(d, { title: '三周年', time: day('2023-06-01'), moment: { label: '三周年' } });
  addVisit(d, together.id, { placeId: home.id });
  const trip = createExperience(d, { title: '第一次看海', time: day('2023-08-15') });
  photos(d, addVisit(d, trip.id, { placeId: sea.id }).id, 2);
  const walk = createExperience(d, { title: '散步', time: day('2023-03-02') });
  photos(d, addVisit(d, walk.id).id, 5);
  return { d, home, sea, old, noodles, together, trip, walk };
}

describe('自动挑选', () => {
  it('重要时刻最先，其次是今年第一次去的地方，再按照片多少；选出来按时间先后排', () => {
    const { d, noodles, together, trip, walk } = year2023();
    const view = reviewOf(d, 2023);
    expect(view.candidates.firstTimePlaces.map((p) => p.name)).toEqual(['海边']);

    const two = autoPicks(d, view, 2).map((p) => p.id);
    expect(two).toEqual([together.id, trip.id]);

    const three = autoPicks(d, view, 3).map((p) => p.id);
    // 第三名是照片最多的面馆；三张按时间排：1 月、6 月、8 月。
    expect(three).toEqual([noodles.id, together.id, trip.id]);

    const all = autoPicks(d, view).map((p) => p.id);
    expect(all).toEqual([noodles.id, walk.id, together.id, trip.id]);
    expect(autoPicks(d, view).every((p) => p.kind === 'experience' && p.note === undefined)).toBe(true);
  });

  it('最多挑 AUTO_PICK_LIMIT 段', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    for (let i = 1; i <= 12; i++) createExperience(d, { title: `第 ${i} 段`, time: day(`2024-${String(i).padStart(2, '0')}-01`) });
    expect(autoPicks(d, reviewOf(d, 2024))).toHaveLength(AUTO_PICK_LIMIT);
  });

  it('亲手挑过就用挑的；挑的都被删了才回到推荐', () => {
    const { d, trip, sea } = year2023();
    setYearReview(d, 2023, [{ kind: 'place', id: sea.id, note: '第一次看见海' }, { kind: 'experience', id: trip.id }]);
    const picked = bookPicks(d, reviewOf(d, 2023));
    expect(picked.auto).toBe(false);
    expect(picked.picks).toEqual([
      { kind: 'place', id: sea.id, note: '第一次看见海' },
      { kind: 'experience', id: trip.id },
    ]);

    const fresh = year2023();
    setYearReview(fresh.d, 2023, []);
    expect(bookPicks(fresh.d, reviewOf(fresh.d, 2023)).auto).toBe(true);
  });

  it('明信片上：挑选时写的话优先；地方卡带上这一年的照片与时间；封面取第一张有照片的', () => {
    const { d, sea, trip, together } = year2023();
    const view = reviewOf(d, 2023);
    const cards = reviewCards(d, view, [
      { kind: 'experience', id: together.id },
      { kind: 'place', id: sea.id, note: '第一次看见海' },
      { kind: 'experience', id: trip.id },
    ]);
    expect(cards.map((c) => c.to)).toEqual([`/e/${together.id}`, `/p/${sea.id}`, `/e/${trip.id}`]);
    expect(cards[0]!.photo).toBeUndefined();
    expect(cards[0]!.moment).toEqual({ label: '三周年' });
    expect(cards[1]!.note).toBe('第一次看见海');
    expect(cards[1]!.time?.start?.value).toBe('2023-08-15');
    expect(cards[1]!.photo).toBeDefined();
    expect(coverPhoto(d, view, cards)?.id).toBe(cards[1]!.photo!.id);
  });

  it('一张照片都没挑进来时，封面取推荐分最高、有照片的那段', () => {
    const { d, trip, together } = year2023();
    const view = reviewOf(d, 2023);
    // 重要时刻没有照片，跳过；下一名是去了海边（今年第一次）的那段，虽然照片比吃面少。
    const cover = coverPhoto(d, view, reviewCards(d, view, [{ kind: 'experience', id: together.id }]));
    expect(d.visits[cover!.visitId]!.experienceId).toBe(trip.id);
  });
});

describe('年份', () => {
  it('没给年份时去最近一个有回忆的年份；只在有回忆的年份之间翻', () => {
    const { d } = year2023();
    expect(latestReviewYear(d)).toBe(2023);
    expect(latestReviewYear(emptyIndex('2026-01-01T00:00:00.000Z'))).toBeUndefined();
    expect(neighbourYears([2019, 2021, 2023], 2021)).toEqual({ prev: 2019, next: 2023 });
    expect(neighbourYears([2019, 2021, 2023], 2023)).toEqual({ prev: 2021 });
    expect(neighbourYears([2019, 2021], 2020)).toEqual({ prev: 2019, next: 2021 });
  });

  it('路由里的年份只认四位数', () => {
    expect(parseReviewYear('2023')).toBe(2023);
    expect(parseReviewYear(undefined)).toBeUndefined();
    expect(parseReviewYear('23')).toBeUndefined();
    expect(parseReviewYear('2023abc')).toBeUndefined();
  });

  it('一句话取第一句，太长就截断', () => {
    expect(firstLine('雨下得很突然。我们在屋檐下站了很久。')).toBe('雨下得很突然。');
    expect(firstLine('第一行\n第二行')).toBe('第一行');
    expect(firstLine('长'.repeat(80), 10)).toBe(`${'长'.repeat(10)}…`);
  });
});
