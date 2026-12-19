// @vitest-environment happy-dom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FuzzyDate } from '@/model/types';
import { PostcodeDate, fuzzyTimeProblem, readPostcode } from './PostcodeDate';
import type { PostcodeDrafts, PostcodeExtras } from './PostcodeDate';
import { buttonByText, cleanup, click, render, typeInto } from './testRender';

afterEach(cleanup);

const drafts = (p: Partial<PostcodeDrafts>): PostcodeDrafts => ({ year: '', month: '', day: '', hour: '', minute: '', ...p });
const plain: PostcodeExtras = { approx: false, note: '' };

describe('readPostcode', () => {
  it('只填年份就是年份精度，不补成某一天', () => {
    expect(readPostcode(drafts({ year: '2019' }), plain)).toEqual({ date: { value: '2019' } });
  });

  it('年份没写完时不通知', () => {
    expect(readPostcode(drafts({ year: '201' }), plain)).toEqual({ incomplete: true });
  });

  it('填到哪一格就是哪一级精度', () => {
    expect(readPostcode(drafts({ year: '2019', month: '5' }), plain).date).toEqual({ value: '2019-05' });
    expect(readPostcode(drafts({ year: '2019', month: '05', day: '20' }), plain).date).toEqual({ value: '2019-05-20' });
    expect(readPostcode(drafts({ year: '2019', month: '05', day: '20', hour: '9', minute: '30' }), plain).date).toEqual({
      value: '2019-05-20T09:30',
    });
  });

  it('跳过月份填了日：只记到年，并说明原因', () => {
    const r = readPostcode(drafts({ year: '2019', day: '12' }), plain);
    expect(r.date).toEqual({ value: '2019' });
    expect(r.problem).toMatch(/日要和月一起填/);
  });

  it('不存在的月份和日子不保存', () => {
    expect(readPostcode(drafts({ year: '2019', month: '13' }), plain)).toEqual({ problem: '没有 13 月，月份写 1 到 12。' });
    const feb = readPostcode(drafts({ year: '2019', month: '02', day: '29' }), plain);
    expect(feb.date).toBeUndefined();
    expect(feb.problem).toMatch(/只有 28 天/);
  });

  it('只填几点没填分：只记到这一天', () => {
    const r = readPostcode(drafts({ year: '2019', month: '05', day: '20', hour: '9' }), plain);
    expect(r.date).toEqual({ value: '2019-05-20' });
    expect(r.problem).toMatch(/几点几分要一起填/);
  });

  it('季节只跟年份精度走；大约和自己的说法任何精度都保留', () => {
    const extras: PostcodeExtras = { approx: true, season: 'summer', note: ' 期末考完那周 ' };
    expect(readPostcode(drafts({ year: '2019' }), extras).date).toEqual({
      value: '2019',
      approx: true,
      season: 'summer',
      note: '期末考完那周',
    });
    expect(readPostcode(drafts({ year: '2019', month: '07' }), extras).date).toEqual({
      value: '2019-07',
      approx: true,
      note: '期末考完那周',
    });
  });

  it('只填月份没有年份：不保存，提示先填年份', () => {
    const r = readPostcode(drafts({ month: '05' }), plain);
    expect(r.date).toBeUndefined();
    expect(r.problem).toMatch(/先填年份/);
  });
});

describe('fuzzyTimeProblem', () => {
  it('结束早于开始时提示', () => {
    expect(fuzzyTimeProblem({ start: { value: '2020-05' }, end: { value: '2019' } })).toMatch(/结束早于开始/);
    expect(fuzzyTimeProblem({ start: { value: '2019-05' }, end: { value: '2019-06' } })).toBeUndefined();
    expect(fuzzyTimeProblem({ start: { value: '2019' } })).toBeUndefined();
  });
});

function Controlled({ initial, spy }: { initial?: FuzzyDate; spy: (next?: FuzzyDate) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <PostcodeDate
      value={value}
      onChange={(next) => {
        spy(next);
        setValue(next);
      }}
    />
  );
}

const cell = (root: ParentNode, name: string) => root.querySelector<HTMLInputElement>(`input[data-cell="${name}"]`)!;
const chip = (root: ParentNode, text: string) => buttonByText(root, text);

describe('PostcodeDate', () => {
  it('没有时间时格子都是空的，不拿今天填', () => {
    const spy = vi.fn();
    const { container } = render(<Controlled spy={spy} />);
    expect(cell(container, 'year').value).toBe('');
    expect(cell(container, 'month').value).toBe('');
    expect(cell(container, 'day').value).toBe('');
    expect(container.querySelector('[data-precision]')?.getAttribute('data-precision')).toBe('unknown');
    expect(spy).not.toHaveBeenCalled();
    // 年份没填时不出现季节、大约和清空
    expect(chip(container, '大约')).toBeUndefined();
    expect(chip(container, '清空')).toBeUndefined();
  });

  it('只填年份：保存为年份精度，月日保持空白，焦点跳到月', () => {
    const spy = vi.fn();
    const { container } = render(<Controlled spy={spy} />);
    typeInto(cell(container, 'year'), '2019');
    expect(spy).toHaveBeenLastCalledWith({ value: '2019' });
    expect(cell(container, 'month').value).toBe('');
    expect(cell(container, 'day').value).toBe('');
    expect(document.activeElement).toBe(cell(container, 'month'));
    expect(container.querySelector('[data-precision]')?.getAttribute('data-precision')).toBe('year');
  });

  it('季节和大约：只填年时可以选季节，填了月份季节就去掉', () => {
    const spy = vi.fn();
    const { container } = render(<Controlled spy={spy} />);
    typeInto(cell(container, 'year'), '2019');

    click(chip(container, '夏'));
    expect(spy).toHaveBeenLastCalledWith({ value: '2019', season: 'summer' });
    expect(chip(container, '夏')?.getAttribute('aria-pressed')).toBe('true');

    click(chip(container, '大约'));
    expect(spy).toHaveBeenLastCalledWith({ value: '2019', season: 'summer', approx: true });

    // 月份第一位写 7 就不可能是两位数，直接记成 7 月
    typeInto(cell(container, 'month'), '7');
    expect(spy).toHaveBeenLastCalledWith({ value: '2019-07', approx: true });
    expect(chip(container, '夏')).toBeUndefined();
    expect(chip(container, '大约')?.getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(cell(container, 'day'));
  });

  it('清空：改回时间待补', () => {
    const spy = vi.fn();
    const { container } = render(<Controlled spy={spy} initial={{ value: '2019-05', approx: true, note: '毕业那年' }} />);
    expect(cell(container, 'year').value).toBe('2019');
    expect(cell(container, 'month').value).toBe('05');
    expect(cell(container, 'day').value).toBe('');
    expect(chip(container, '大约')?.getAttribute('aria-pressed')).toBe('true');

    click(chip(container, '清空'));
    expect(spy).toHaveBeenLastCalledWith(undefined);
    expect(cell(container, 'year').value).toBe('');
    expect(cell(container, 'month').value).toBe('');
    expect(chip(container, '大约')).toBeUndefined();
    expect(container.querySelector('[data-precision]')?.getAttribute('data-precision')).toBe('unknown');
  });

  it('外面换了值（例如换到另一张照片）时重新填格子', () => {
    const spy = vi.fn();
    const { container, rerender } = render(<PostcodeDate value={{ value: '2019' }} onChange={spy} />);
    rerender(<PostcodeDate value={{ value: '2021-10-01' }} onChange={spy} />);
    expect(cell(container, 'year').value).toBe('2021');
    expect(cell(container, 'month').value).toBe('10');
    expect(cell(container, 'day').value).toBe('01');
    expect(spy).not.toHaveBeenCalled();
  });

  it('写错了只提示，不把错的值存出去', () => {
    const spy = vi.fn();
    const { container } = render(<Controlled spy={spy} initial={{ value: '2019' }} />);
    typeInto(cell(container, 'month'), '13');
    expect(spy).not.toHaveBeenCalled();
    expect(container.querySelector('[role="status"]')?.textContent).toBe('没有 13 月，月份写 1 到 12。');
  });

  it('来源写成一行小字', () => {
    const { container } = render(<PostcodeDate value={{ value: '2019-05-20' }} onChange={() => {}} source="file" />);
    expect(container.textContent).toContain('文件里记的时间，可能不准');
  });
});
