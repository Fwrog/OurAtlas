import { useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent, ReactNode } from 'react';
import { daysInMonth, fuzzyDateParts, intervalOf } from '@/model/fuzzyDate';
import type { FuzzyDate, FuzzyTime, Season, TakenAtSource } from '@/model/types';
import { Button } from './Button';
import { Chip, ChipGroup } from './Chips';
import { cx } from './cx';
import { Postmark } from './Postmark';
import { TextInput } from './TextInput';
import styles from './PostcodeDate.module.css';

type Cell = 'year' | 'month' | 'day' | 'hour' | 'minute';
const CELLS: readonly Cell[] = ['year', 'month', 'day', 'hour', 'minute'];
const LENGTH: Record<Cell, number> = { year: 4, month: 2, day: 2, hour: 2, minute: 2 };
const UNIT: Record<Cell, string> = { year: '年', month: '月', day: '日', hour: '时', minute: '分' };
const SEASONS: { value: Season; label: string }[] = [
  { value: 'spring', label: '春' },
  { value: 'summer', label: '夏' },
  { value: 'autumn', label: '秋' },
  { value: 'winter', label: '冬' },
];

/** 时间从哪里来：照片里读到的、文件里记的（视频容器时间或相机文件名）、两个人填的、不知道。 */
export type DateSource = TakenAtSource;

const SOURCE_TEXT: Record<DateSource, string | undefined> = {
  exif: '照片里读到的',
  // file 既可能是视频容器的时间（可能是转码时间），也可能是从相机文件名推出来的，只说「不一定准」。
  file: '文件里记的时间，可能不准',
  manual: '我们填的',
  unknown: undefined,
};

/** 每一格里现在写着的数字（可能还没填完）。 */
export type PostcodeDrafts = Record<'year' | 'month' | 'day' | 'hour' | 'minute', string>;
type Drafts = PostcodeDrafts;
const EMPTY: Drafts = { year: '', month: '', day: '', hour: '', minute: '' };

function pad(n: number | undefined, len: number): string {
  return n === undefined ? '' : String(n).padStart(len, '0');
}

function draftsOf(value: FuzzyDate | undefined): Drafts {
  const p = fuzzyDateParts(value);
  if (!p) return EMPTY;
  return {
    year: pad(p.year, 4),
    month: pad(p.month, 2),
    day: pad(p.day, 2),
    hour: pad(p.hour, 2),
    minute: pad(p.minute, 2),
  };
}

/** 只留数字（全角数字也认）。 */
function digits(text: string, max: number): string {
  return text.normalize('NFKC').replace(/\D/g, '').slice(0, max);
}

/** 格子以外的部分：大约、季节、我们自己的说法。 */
export interface PostcodeExtras {
  approx: boolean;
  season?: Season;
  note: string;
}

/**
 * 把几格数字读成 FuzzyDate：填到哪一格就是哪一级精度，后面的格子不补。
 * incomplete = 正在输入、还读不出来（例如年份只有三位），这时不通知外面。
 */
export function readPostcode(d: Drafts, extras: PostcodeExtras): { date?: FuzzyDate; incomplete?: boolean; problem?: string } {
  if (!d.year) {
    if (d.month || d.day || d.hour || d.minute) return { problem: '先填年份；只记得月份的话，写在下面「我们自己的说法」里。' };
    return {};
  }
  if (d.year.length < 4) return { incomplete: true };
  const year = Number(d.year);
  if (year < 1) return { problem: '年份不对，检查一下。' };

  let value = d.year;
  let problem: string | undefined;
  let month: number | undefined;
  if (d.month) {
    if (d.month === '0') return { incomplete: true };
    month = Number(d.month);
    if (month < 1 || month > 12) return { problem: `没有 ${month} 月，月份写 1 到 12。` };
    value += `-${pad(month, 2)}`;
    if (d.day) {
      if (d.day === '0') return { incomplete: true };
      const day = Number(d.day);
      const max = daysInMonth(year, month);
      if (day < 1 || day > max) return { problem: `${year} 年 ${month} 月只有 ${max} 天，检查一下日。` };
      value += `-${pad(day, 2)}`;
      if (d.hour || d.minute) {
        const hour = Number(d.hour);
        const minute = Number(d.minute);
        if (!d.hour || !d.minute) problem = '几点几分要一起填，现在只记到这一天。';
        else if (hour > 23 || minute > 59) problem = '时间不对：小时写 0 到 23，分钟写 0 到 59。';
        else value += `T${pad(hour, 2)}:${pad(minute, 2)}`;
      }
    } else if (d.hour || d.minute) problem = '先填日，再填几点。';
  } else if (d.day) problem = '日要和月一起填，现在只记到这一年。';

  const date: FuzzyDate = { value };
  if (extras.approx) date.approx = true;
  if (!month && extras.season) date.season = extras.season;
  const note = extras.note.trim();
  if (note) date.note = note;
  return { date, problem };
}

function same(a: FuzzyDate | undefined, b: FuzzyDate | undefined): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export interface PostcodeDateProps {
  /** 当前的时间；缺省 = 时间待补。绝不会用今天作默认值。 */
  value?: FuzzyDate;
  /** 读得出来的每一次变化都会通知；清空时传 undefined。 */
  onChange: (next?: FuzzyDate) => void;
  /** 这个时间从哪里来；显示成一行小字。两个人改过以后，由调用方改成 'manual'。 */
  source?: DateSource;
  /** 显示几点几分的格子（默认 false；原来就记到分钟时总是显示）。 */
  withTime?: boolean;
  /** 这一组格子的名称（默认「时间」），会显示在格子上方。传 false 只给读屏软件。 */
  label?: ReactNode | false;
  /** 左边的实时邮戳预览（默认显示）。 */
  preview?: boolean;
  /** 「我们自己的说法」一行（默认显示，填了年份才出现）。 */
  allowNote?: boolean;
  /** 「清空」按钮（默认显示）。 */
  clearable?: boolean;
  disabled?: boolean;
  /** 打开时把焦点放在年份格。 */
  autoFocus?: boolean;
  className?: string;
}

/**
 * 邮编格日期：年 4 格、月 2 格、日 2 格（可选时分）。填到哪一格，就是哪一级精度。
 * 月份为空时可以选春夏秋冬；任何精度都可以标「大约」；「我们自己的说法」写进 FuzzyDate.note。
 * 左边一枚邮戳实时预览：从断续环、单环到双环。
 */
export function PostcodeDate({
  value,
  onChange,
  source,
  withTime = false,
  label = '时间',
  preview = true,
  allowNote = true,
  clearable = true,
  disabled = false,
  autoFocus = false,
  className,
}: PostcodeDateProps) {
  const auto = useId();
  const labelId = `${auto}-label`;
  const problemId = `${auto}-problem`;
  const [drafts, setDrafts] = useState<Drafts>(() => draftsOf(value));
  const [approx, setApprox] = useState(!!value?.approx);
  const [season, setSeason] = useState<Season | undefined>(value?.season);
  const [note, setNote] = useState(value?.note ?? '');
  const lastSent = useRef<FuzzyDate | undefined>(value);
  const inputs = useRef<Partial<Record<Cell, HTMLInputElement | null>>>({});

  // 外面换了值（另一张照片、撤销）：重新填格子。自己刚发出去的值不算。
  useEffect(() => {
    if (same(value, lastSent.current)) return;
    lastSent.current = value;
    setDrafts(draftsOf(value));
    setApprox(!!value?.approx);
    setSeason(value?.season);
    setNote(value?.note ?? '');
  }, [value]);

  const read = readPostcode(drafts, { approx, season, note });
  const shown = read.incomplete ? value : read.date;
  const shownParts = fuzzyDateParts(shown);
  const precision = !shownParts ? 'unknown' : shownParts.day !== undefined ? 'day' : shownParts.month !== undefined ? 'month' : 'year';
  const hasTimeCells = withTime || !!drafts.hour || !!drafts.minute;
  const cells = hasTimeCells ? CELLS : CELLS.slice(0, 3);

  const commit = (nextDrafts: Drafts, nextExtras: PostcodeExtras) => {
    const result = readPostcode(nextDrafts, nextExtras);
    if (result.incomplete) return;
    if (!result.date && result.problem) return;
    if (same(result.date, lastSent.current)) return;
    lastSent.current = result.date;
    onChange(result.date);
  };

  const update = (cell: Cell, text: string) => {
    const next = { ...drafts, [cell]: digits(text, LENGTH[cell]) };
    setDrafts(next);
    commit(next, { approx, season, note });
    // 填满一格就跳到下一格；月、日、时的第一位已经不可能是两位数时也直接跳。
    const filled = next[cell];
    const early =
      (cell === 'month' && /^[2-9]$/.test(filled)) ||
      (cell === 'day' && /^[4-9]$/.test(filled)) ||
      (cell === 'hour' && /^[3-9]$/.test(filled));
    if (filled.length === LENGTH[cell] || early) {
      const following = cells[cells.indexOf(cell) + 1];
      if (following) inputs.current[following]?.focus();
    }
  };

  const onKeyDown = (cell: Cell) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !drafts[cell]) {
      const previous = cells[cells.indexOf(cell) - 1];
      if (previous) {
        e.preventDefault();
        inputs.current[previous]?.focus();
      }
    }
  };

  const setExtras = (next: Partial<PostcodeExtras>) => {
    const merged: PostcodeExtras = { approx, season, note, ...next };
    if ('approx' in next) setApprox(merged.approx);
    if ('season' in next) setSeason(merged.season);
    if ('note' in next) setNote(merged.note);
    commit(drafts, merged);
  };

  const clear = () => {
    setDrafts(EMPTY);
    setApprox(false);
    setSeason(undefined);
    setNote('');
    lastSent.current = undefined;
    onChange(undefined);
    inputs.current.year?.focus();
  };

  const sourceText = source ? SOURCE_TEXT[source] : undefined;
  const yearKnown = drafts.year.length === 4 && Number(drafts.year) >= 1;
  const empty = !drafts.year && !drafts.month && !drafts.day && !drafts.hour && !drafts.minute && !approx && !season && !note;

  return (
    <div
      role="group"
      aria-labelledby={labelId}
      className={cx(styles.postcode, !preview && styles.noPreview, className)}
      data-precision={precision}
    >
      <span id={labelId} className={cx(styles.label, label === false && 'visually-hidden')}>
        {label === false ? '时间' : label}
      </span>
      {preview && (
        <span className={styles.preview} aria-hidden="true">
          <Postmark date={shown} size={64} decorative />
        </span>
      )}
      <div className={styles.cells}>
        {cells.map((cell) => (
          <span key={cell} className={styles.segment}>
            <input
              ref={(el) => {
                inputs.current[cell] = el;
              }}
              className={styles.cell}
              data-cell={cell}
              style={{ ['--cells' as string]: LENGTH[cell] }}
              value={drafts[cell]}
              onChange={(e: ChangeEvent<HTMLInputElement>) => update(cell, e.target.value)}
              onKeyDown={onKeyDown(cell)}
              onFocus={(e) => e.currentTarget.select()}
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={LENGTH[cell]}
              autoComplete="off"
              enterKeyHint={cell === cells[cells.length - 1] ? 'done' : 'next'}
              aria-label={UNIT[cell]}
              aria-describedby={read.problem ? problemId : undefined}
              aria-invalid={read.problem && !read.date ? true : undefined}
              disabled={disabled}
              autoFocus={autoFocus && cell === 'year'}
            />
            <span className={styles.unit} aria-hidden="true">
              {UNIT[cell]}
            </span>
          </span>
        ))}
      </div>

      <div className={styles.extras}>
        {yearKnown && (
          <ChipGroup aria-label="说得更准一点">
            {!drafts.month &&
              SEASONS.map((s) => (
                <Chip
                  key={s.value}
                  selected={season === s.value}
                  disabled={disabled}
                  onChange={(on) => setExtras({ season: on ? s.value : undefined })}
                >
                  {s.label}
                </Chip>
              ))}
            <Chip selected={approx} disabled={disabled} onChange={(on) => setExtras({ approx: on })}>
              大约
            </Chip>
          </ChipGroup>
        )}
        {allowNote && yearKnown && (
          <TextInput
            variant="line"
            hand
            className={styles.note}
            value={note}
            disabled={disabled}
            maxLength={40}
            placeholder="我们自己的说法，比如「期末考完那周」"
            aria-label="我们自己的说法"
            onChange={(e) => setExtras({ note: e.target.value })}
          />
        )}
        {read.problem && (
          <p id={problemId} className={styles.problem} role="status">
            {read.problem}
          </p>
        )}
        {(sourceText || (clearable && !empty)) && (
          <div className={styles.footer}>
            {sourceText && <span className={styles.source}>{sourceText}</span>}
            {clearable && !empty && (
              <Button variant="text" size="sm" onClick={clear} disabled={disabled} className={styles.clear}>
                清空
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** 一段时间的问题（结束早于开始）；没有问题时返回 undefined。 */
export function fuzzyTimeProblem(time: FuzzyTime | undefined): string | undefined {
  if (!time?.start || !time.end) return undefined;
  const [start] = intervalOf(time.start);
  const [, end] = intervalOf(time.end);
  if (Number.isNaN(start) || Number.isNaN(end)) return undefined;
  return start >= end ? '结束早于开始，检查一下年月日。' : undefined;
}

export interface FuzzyTimeFieldProps {
  value?: FuzzyTime;
  onChange: (next: FuzzyTime) => void;
  /** 开始时间的来源。 */
  source?: DateSource;
  endSource?: DateSource;
  withTime?: boolean;
  /** 整组的名称（默认「什么时候」）。 */
  label?: ReactNode;
  disabled?: boolean;
  className?: string;
}

/** 一段时间：默认只有一个邮编格；需要时再加上结束时间。 */
export function FuzzyTimeField({
  value,
  onChange,
  source,
  endSource,
  withTime,
  label = '什么时候',
  disabled,
  className,
}: FuzzyTimeFieldProps) {
  const [range, setRange] = useState(!!value?.end);
  useEffect(() => {
    if (value?.end) setRange(true);
  }, [value?.end]);
  const problem = fuzzyTimeProblem(value);
  const start = value?.start;
  const end = value?.end;

  return (
    <div className={cx(styles.range, className)}>
      <PostcodeDate
        value={start}
        source={source}
        withTime={withTime}
        disabled={disabled}
        label={range ? '开始' : label}
        onChange={(next) => onChange({ ...(next ? { start: next } : {}), ...(range && end ? { end } : {}) })}
      />
      {range && (
        <PostcodeDate
          value={end}
          source={endSource}
          withTime={withTime}
          disabled={disabled}
          label="结束"
          onChange={(next) => onChange({ ...(start ? { start } : {}), ...(next ? { end: next } : {}) })}
        />
      )}
      {problem && (
        <p className={styles.problem} role="status">
          {problem}
        </p>
      )}
      <div>
        <Button
          variant="text"
          size="sm"
          disabled={disabled}
          onClick={() => {
            if (range) onChange(start ? { start } : {});
            setRange(!range);
          }}
        >
          {range ? '去掉结束时间' : '加上结束时间'}
        </Button>
      </div>
    </div>
  );
}
