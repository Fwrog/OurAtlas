// @vitest-environment happy-dom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { YearDial } from './YearDial';
import type { YearDialMonth, YearDialValue } from './YearDial';
import { cleanup, click, press, render } from './testRender';

afterEach(cleanup);

const radios = (root: ParentNode, group = '按年份翻看') =>
  Array.from(root.querySelectorAll(`[role="radiogroup"][aria-label="${group}"] [role="radio"]`)) as HTMLButtonElement[];
const checked = (root: ParentNode, group?: string) => radios(root, group).find((r) => r.getAttribute('aria-checked') === 'true');

function Controlled({ spy, initial = 2020 }: { spy: (v: YearDialValue) => void; initial?: YearDialValue }) {
  const [value, setValue] = useState<YearDialValue>(initial);
  return (
    <YearDial
      years={[2021, 2019, 2020, 2019]}
      value={value}
      showUnknown
      onChange={(next) => {
        spy(next);
        setValue(next);
      }}
    />
  );
}

describe('YearDial', () => {
  it('全部在前，年份从早到晚去重，待补在后；只有选中的一项能 Tab 到', () => {
    const { container } = render(<Controlled spy={() => {}} />);
    const items = radios(container);
    expect(items.map((r) => r.textContent)).toEqual(['全部', '2019', '2020', '2021', '待补']);
    expect(items.map((r) => r.getAttribute('aria-label'))).toEqual(['全部年份', '2019 年', '2020 年', '2021 年', '时间待补']);
    expect(checked(container)?.textContent).toBe('2020');
    expect(items.filter((r) => r.tabIndex === 0)).toEqual([checked(container)]);
  });

  it('←/→ 逐个切换，Home/End 到两端，焦点跟着走', () => {
    const spy = vi.fn();
    const { container } = render(<Controlled spy={spy} />);
    const group = container.querySelector('[role="radiogroup"]')!;

    press(checked(container), 'ArrowRight');
    expect(spy).toHaveBeenLastCalledWith(2021);
    expect(document.activeElement?.textContent).toBe('2021');
    expect(checked(container)?.textContent).toBe('2021');

    press(document.activeElement, 'ArrowLeft');
    press(document.activeElement, 'ArrowLeft');
    expect(spy).toHaveBeenLastCalledWith(2019);

    press(group, 'Home');
    expect(spy).toHaveBeenLastCalledWith('all');
    expect(document.activeElement?.textContent).toBe('全部');

    press(group, 'End');
    expect(spy).toHaveBeenLastCalledWith('unknown');
    expect(checked(container)?.textContent).toBe('待补');
  });

  it('到头了再按不会变', () => {
    const spy = vi.fn();
    const { container } = render(<Controlled spy={spy} initial="all" />);
    press(checked(container), 'ArrowLeft');
    press(checked(container), 'Home');
    expect(spy).not.toHaveBeenCalled();
  });

  it('点别的年份就选它', () => {
    const spy = vi.fn();
    const { container } = render(<Controlled spy={spy} />);
    click(radios(container).find((r) => r.textContent === '2019'));
    expect(spy).toHaveBeenLastCalledWith(2019);
  });

  it('不显示全部时只有年份', () => {
    const { container } = render(<YearDial years={[2020]} value={2020} showAll={false} onChange={() => {}} />);
    expect(radios(container).map((r) => r.textContent)).toEqual(['2020']);
  });

  it('再点一次居中的年份展开月份尺：有回忆的月份标出来，可以用键盘挑月份', () => {
    const onMonth = vi.fn();
    function WithMonths() {
      const [month, setMonth] = useState<YearDialMonth>(null);
      return (
        <YearDial
          years={[2019, 2020]}
          value={2020}
          onChange={() => {}}
          months={{ 2020: [3, 7, 'unknown'] }}
          month={month}
          onMonthChange={(m) => {
            onMonth(m);
            setMonth(m);
          }}
        />
      );
    }
    const { container } = render(<WithMonths />);
    expect(container.querySelector('[aria-label="2020 年的月份"]')).toBeNull();

    click(checked(container));
    const months = radios(container, '2020 年的月份');
    expect(months).toHaveLength(14);
    expect(months[0]?.textContent).toBe('整年');
    expect(months[0]?.getAttribute('aria-checked')).toBe('true');
    expect(months.filter((m) => m.getAttribute('aria-label')?.endsWith('有回忆')).map((m) => m.textContent)).toEqual(['3', '7']);
    expect(months[13]?.getAttribute('aria-label')).toBe('月份不详');

    click(months[7]);
    expect(onMonth).toHaveBeenLastCalledWith(7);

    press(months[7], 'ArrowRight');
    expect(onMonth).toHaveBeenLastCalledWith(8);
    press(document.activeElement, 'End');
    expect(onMonth).toHaveBeenLastCalledWith('unknown');

    // Esc 收起月份尺，焦点回到年份
    press(document.activeElement, 'Escape');
    expect(container.querySelector('[aria-label="2020 年的月份"]')).toBeNull();
    expect(document.activeElement?.textContent).toBe('2020');
  });

  it('没有月份数据时再点一次不会展开', () => {
    const spy = vi.fn();
    const { container } = render(<YearDial years={[2020]} value={2020} onChange={spy} />);
    click(checked(container));
    expect(container.querySelectorAll('[role="radiogroup"]')).toHaveLength(1);
    expect(spy).not.toHaveBeenCalled();
  });

  it('再点一下已选中的一项：不算换年份，只通知 onReselect', () => {
    const spy = vi.fn();
    const reselect = vi.fn();
    const { container } = render(<YearDial years={[2020, 2021]} value="all" onChange={spy} onReselect={reselect} />);
    click(checked(container));
    expect(reselect).toHaveBeenCalledWith('all');
    expect(spy).not.toHaveBeenCalled();
    click(radios(container).find((r) => r.textContent === '2021'));
    expect(reselect).toHaveBeenCalledTimes(1);
  });
});
