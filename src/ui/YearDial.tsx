import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { cx } from './cx';
import { useReducedMotion } from './useMediaQuery';
import styles from './YearDial.module.css';

export type YearDialValue = number | 'all' | 'unknown';
/** 月份：1–12；'unknown' = 月份不详；null = 整年。 */
export type YearDialMonth = number | 'unknown' | null;

export interface YearDialProps {
  /** 有回忆的年份（顺序、重复都不要紧，会从早到晚排好）。 */
  years: readonly number[];
  value: YearDialValue;
  /** 滚动停稳、点选或用键盘切换后才调用；拨动途中不调用。 */
  onChange: (next: YearDialValue) => void;
  /** 再点一下已经选中的那一项。地图用它把这一年（或全部）的邮票重新框进视野。 */
  onReselect?: (value: YearDialValue) => void;
  /** 最前面的「全部」（默认显示）。 */
  showAll?: boolean;
  /** 最后面的「待补」：时间待补的回忆（默认不显示）。 */
  showUnknown?: boolean;
  /**
   * 每一年里有回忆的月份（1–12，'unknown' 表示有只记得年份的回忆）。
   * 传了以后，再点一次居中的年份会在上方展开月份尺，有回忆的月份下面有一个酒红小点。
   */
  months?: Readonly<Record<number, readonly (number | 'unknown')[]>>;
  /** 当前月份（null = 整年）。 */
  month?: YearDialMonth;
  onMonthChange?: (month: YearDialMonth) => void;
  /** 紧凑版：44px 高（时间线抽屉顶部）。 */
  compact?: boolean;
  /** 默认「按年份翻看」。 */
  'aria-label'?: string;
  className?: string;
}

type Option = YearDialValue;

function labelOf(option: Option): string {
  return option === 'all' ? '全部' : option === 'unknown' ? '待补' : String(option);
}

function spokenOf(option: Option): string {
  return option === 'all' ? '全部年份' : option === 'unknown' ? '时间待补' : `${option} 年`;
}

/** 滚动停下来多久才算停稳（不支持 scrollend 的浏览器用它）。 */
const SETTLE_MS = 120;

/**
 * 邮戳日期轮：一排年份在一个酒红圆窗下拨动，停稳的那一年就是选中的年份。
 * 「全部」在最前，年份从早到晚，「待补」在最后。键盘：←/→ 切换，Home/End 到两端。
 */
export function YearDial({
  years,
  value,
  onChange,
  onReselect,
  showAll = true,
  showUnknown = false,
  months,
  month = null,
  onMonthChange,
  compact = false,
  className,
  ...rest
}: YearDialProps) {
  const auto = useId();
  const hintId = `${auto}-hint`;
  const reduced = useReducedMotion();
  const track = useRef<HTMLDivElement | null>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // 程序滚动（点选、键盘、外面改了值）途中不提交。
  const steering = useRef<number | null>(null);
  const mounted = useRef(false);
  const [expanded, setExpanded] = useState(false);

  const sorted = [...new Set(years.filter((y) => Number.isInteger(y)))].sort((a, b) => a - b);
  const options: Option[] = [...(showAll ? (['all'] as const) : []), ...sorted, ...(showUnknown ? (['unknown'] as const) : [])];
  const current = options.indexOf(value);
  const monthList = typeof value === 'number' ? months?.[value] : undefined;
  const canExpand = typeof value === 'number' && !!months && !!onMonthChange;

  const scrollToIndex = useCallback(
    (index: number, smooth: boolean) => {
      const el = track.current;
      const item = buttons.current[index];
      if (!el || !item || typeof el.scrollTo !== 'function') return;
      steering.current = index;
      const left = item.offsetLeft - (el.clientWidth - item.offsetWidth) / 2;
      el.scrollTo({ left, behavior: smooth && !reduced ? 'smooth' : 'auto' });
    },
    [reduced],
  );

  // 值变了（包括第一次显示）：把它转到窗口下面。
  useLayoutEffect(() => {
    if (current < 0) return;
    scrollToIndex(current, mounted.current);
    mounted.current = true;
  }, [current, scrollToIndex]);

  // 换了年份就收起月份尺。
  useEffect(() => {
    setExpanded(false);
  }, [value]);

  useEffect(() => () => clearTimeout(settleTimer.current), []);

  const centered = (): number => {
    const el = track.current;
    if (!el) return -1;
    const middle = el.scrollLeft + el.clientWidth / 2;
    let best = -1;
    let distance = Infinity;
    buttons.current.forEach((b, i) => {
      if (!b) return;
      const d = Math.abs(b.offsetLeft + b.offsetWidth / 2 - middle);
      if (d < distance) {
        distance = d;
        best = i;
      }
    });
    return best;
  };

  const settle = () => {
    clearTimeout(settleTimer.current);
    const index = centered();
    if (index < 0) return;
    if (steering.current !== null) {
      // 程序滚动到位了才放手；没到位说明还在动。
      if (index === steering.current) steering.current = null;
      return;
    }
    const option = options[index];
    if (option !== undefined && option !== value) onChange(option);
  };

  const choose = (index: number, focus: boolean) => {
    const option = options[index];
    if (option === undefined) return;
    if (focus) buttons.current[index]?.focus({ preventScroll: true });
    if (option !== value) onChange(option);
    scrollToIndex(index, true);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!options.length) return;
    const from = current < 0 ? 0 : current;
    let next: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = Math.min(options.length - 1, from + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = Math.max(0, from - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = options.length - 1;
    if (next === null) return;
    e.preventDefault();
    choose(next, true);
  };

  const monthOptions: YearDialMonth[] = [null, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 'unknown'];
  const monthIndex = monthOptions.indexOf(month);
  const monthButtons = useRef<(HTMLButtonElement | null)[]>([]);

  const onMonthKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const from = monthIndex < 0 ? 0 : monthIndex;
    let next: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = Math.min(monthOptions.length - 1, from + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = Math.max(0, from - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = monthOptions.length - 1;
    else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setExpanded(false);
      buttons.current[current]?.focus();
      return;
    }
    if (next === null) return;
    e.preventDefault();
    monthButtons.current[next]?.focus();
    onMonthChange?.(monthOptions[next] ?? null);
  };

  return (
    <div className={cx(styles.dial, compact && styles.compact, className)}>
      {expanded && canExpand && typeof value === 'number' && (
        <div
          className={styles.ruler}
          role="radiogroup"
          aria-label={`${value} 年的月份`}
          onKeyDown={onMonthKeyDown}
        >
          {monthOptions.map((m, i) => {
            const checked = m === month;
            const has = m !== null && !!monthList?.includes(m);
            return (
              <button
                key={String(m)}
                ref={(el) => {
                  monthButtons.current[i] = el;
                }}
                type="button"
                role="radio"
                aria-checked={checked}
                tabIndex={checked || (monthIndex < 0 && i === 0) ? 0 : -1}
                className={cx(styles.month, checked && styles.checked, has && styles.has)}
                aria-label={m === null ? '整年' : m === 'unknown' ? '月份不详' : `${m} 月${has ? '，有回忆' : ''}`}
                onClick={() => onMonthChange?.(m)}
              >
                {m === null ? '整年' : m === 'unknown' ? '不详' : m}
              </button>
            );
          })}
        </div>
      )}
      <div className={styles.frame}>
        <div
          ref={track}
          className={styles.track}
          role="radiogroup"
          aria-label={rest['aria-label'] ?? '按年份翻看'}
          onKeyDown={onKeyDown}
          onScroll={() => {
            clearTimeout(settleTimer.current);
            settleTimer.current = setTimeout(settle, SETTLE_MS);
          }}
          // scrollend 到了就不用等计时；老浏览器没有这个事件，靠上面的计时。
          onScrollEnd={settle}
          onPointerDown={() => (steering.current = null)}
          onWheel={() => (steering.current = null)}
          onTouchStart={() => (steering.current = null)}
        >
          {options.map((option, i) => {
            const checked = i === current;
            return (
              <button
                key={String(option)}
                ref={(el) => {
                  buttons.current[i] = el;
                }}
                type="button"
                role="radio"
                aria-checked={checked}
                aria-label={spokenOf(option)}
                aria-describedby={checked && canExpand ? hintId : undefined}
                tabIndex={checked || (current < 0 && i === 0) ? 0 : -1}
                className={cx(styles.item, checked && styles.checked)}
                data-option={String(option)}
                onClick={() => {
                  if (checked) onReselect?.(option);
                  if (checked && canExpand) setExpanded((v) => !v);
                  else choose(i, false);
                }}
              >
                {labelOf(option)}
              </button>
            );
          })}
        </div>
        <span className={styles.window} aria-hidden="true" />
      </div>
      {canExpand && (
        <span id={hintId} className="visually-hidden">
          再点一次，按月份翻看
        </span>
      )}
    </div>
  );
}
