import { describe, expect, it } from 'vitest';
import { coversMonth, countEntries, groupLabel, monthIn, parseTimelineFilter, takeEntries, timelineVolumes } from './timelineGroups';
import { day, library, story } from './fixtures';

const titles = (v: ReturnType<typeof timelineVolumes>[number]) => v.groups.map((g) => [g.month, g.entries.map((e) => e.experience.title)]);

describe('时间线分组', () => {
  it('全部：从最近一年往前，册里从一月读起；只到年的放在「这一年里」，时间待补是最后一册', () => {
    const d = library();
    story(d, { title: '五月的雨', time: day('2023-05-20') });
    story(d, { title: '一月的雪', time: day('2023-01-03') });
    story(d, { title: '那年夏天', time: { start: { value: '2023', season: 'summer' } } });
    story(d, { title: '只记得是 2023 年', time: day('2023') });
    story(d, { title: '去年的海', time: day('2022-08') });
    story(d, { title: '想不起来了' });

    const volumes = timelineVolumes(d);
    expect(volumes.map((v) => v.year)).toEqual([2023, 2022, null]);
    expect(titles(volumes[0]!)).toEqual([
      [1, ['一月的雪']],
      [5, ['五月的雨']],
      [null, ['只记得是 2023 年', '那年夏天']],
    ]);
    expect(titles(volumes[1]!)).toEqual([[8, ['去年的海']]]);
    expect(titles(volumes[2]!)).toEqual([[null, ['想不起来了']]]);
    expect(countEntries(volumes)).toBe(6);
    expect(groupLabel(5)).toBe('五月');
    expect(groupLabel(null)).toBe('这一年里');
  });

  it('只到年的回忆不会被塞进一月', () => {
    expect(monthIn(day('2021'), 2021)).toBeNull();
    expect(monthIn(day('2021-03'), 2021)).toBe(3);
    // 从前一年延续过来的、起止都知道月份的，从一月接着写
    expect(monthIn({ start: { value: '2020-12-30' }, end: { value: '2021-01-02' } }, 2021)).toBe(1);
    expect(monthIn({ start: { value: '2020' }, end: { value: '2021-02' } }, 2021)).toBeNull();
  });

  it('选了年份：跨年的回忆两年都列出；选了月份时跨月的也算', () => {
    const d = library();
    story(d, { title: '跨年', time: { start: { value: '2022-12-30' }, end: { value: '2023-01-02' } } });
    story(d, { title: '四月到六月', time: { start: { value: '2023-04' }, end: { value: '2023-06' } } });
    story(d, { title: '只记得 2023', time: day('2023') });

    const y2023 = timelineVolumes(d, { year: 2023 });
    expect(y2023).toHaveLength(1);
    expect(titles(y2023[0]!)).toEqual([
      [1, ['跨年']],
      [4, ['四月到六月']],
      [null, ['只记得 2023']],
    ]);
    expect(titles(timelineVolumes(d, { year: 2022 })[0]!)).toEqual([[12, ['跨年']]]);
    expect(titles(timelineVolumes(d, { year: 2023, month: 5 })[0]!)).toEqual([[5, ['四月到六月']]]);
    expect(titles(timelineVolumes(d, { year: 2023, month: 'unknown' })[0]!)).toEqual([[null, ['只记得 2023']]]);
    expect(timelineVolumes(d, { year: 2023, month: 9 })).toEqual([]);
    expect(timelineVolumes(d, { year: 1999 })).toEqual([]);
    expect(coversMonth({ start: { value: '2023-04' }, end: { value: '2023-06' } }, 2023, 7)).toBe(false);
  });

  it('时间待补：只看那一册；没有时为空', () => {
    const d = library();
    story(d, { title: '有时间', time: day('2024-02-01') });
    expect(timelineVolumes(d, { year: 'unknown' })).toEqual([]);
    story(d, { title: '没时间' });
    const unknown = timelineVolumes(d, { year: 'unknown' });
    expect(unknown.map((v) => v.year)).toEqual([null]);
    expect(titles(unknown[0]!)).toEqual([[null, ['没时间']]]);
  });

  it('到访或照片有时间时，经历跟着到访的时间走', () => {
    const d = library();
    story(d, { title: '照片里读到的', visitTime: day('2020-10-01') });
    expect(timelineVolumes(d).map((v) => v.year)).toEqual([2020]);
  });

  it('分段渲染只保留前几段，空的组和册一起去掉', () => {
    const d = library();
    story(d, { title: 'a', time: day('2023-05-01') });
    story(d, { title: 'b', time: day('2023-05-02') });
    story(d, { title: 'c', time: day('2023-06-01') });
    story(d, { title: 'd', time: day('2021-01-01') });
    const all = timelineVolumes(d);
    const first = takeEntries(all, 2);
    expect(first.map((v) => v.year)).toEqual([2023]);
    expect(titles(first[0]!)).toEqual([[5, ['a', 'b']]]);
    expect(countEntries(takeEntries(all, 3))).toBe(3);
    expect(countEntries(takeEntries(all, 99))).toBe(4);
  });

  it('读地址栏：年份四位数字或 unknown，月份 1–12 或 unknown', () => {
    expect(parseTimelineFilter(undefined, null)).toEqual({});
    expect(parseTimelineFilter('2023', '5')).toEqual({ year: 2023, month: 5 });
    expect(parseTimelineFilter('2023', 'unknown')).toEqual({ year: 2023, month: 'unknown' });
    expect(parseTimelineFilter('2023', '13')).toEqual({ year: 2023 });
    expect(parseTimelineFilter('unknown', '5')).toEqual({ year: 'unknown' });
    expect(parseTimelineFilter('abc', null)).toBeNull();
  });
});
