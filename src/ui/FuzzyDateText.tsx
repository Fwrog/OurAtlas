import { formatFuzzyDate } from '@/model/fuzzyDate';
import type { FuzzyDate } from '@/model/types';
import { cx } from './cx';
import styles from './FuzzyDateText.module.css';

export interface FuzzyDateTextProps {
  /** 缺省或无效时显示「时间待补」（次要墨色）。 */
  date?: FuzzyDate | null;
  /** 紧凑写法：「2021.5.20」。 */
  short?: boolean;
  /** 是否把两个人自己的说法（note）跟在后面（默认 true）。 */
  showNote?: boolean;
  /** 时间待补时显示的文字（默认「时间待补」）。 */
  emptyText?: string;
  className?: string;
}

/**
 * 按原有精度展示一个时间：只到年就只写年，「大约」会写成「约 …」，季节与自己的说法也会带上。
 * 不会把模糊时间补全。
 */
export function FuzzyDateText({ date, short, showNote = true, emptyText, className }: FuzzyDateTextProps) {
  const text = formatFuzzyDate(date ?? undefined, { short });
  const known = !!date && text !== formatFuzzyDate(undefined);
  if (!known) {
    return <span className={cx(styles.time, styles.unknown, className)}>{emptyText ?? text}</span>;
  }
  const note = showNote ? date.note?.trim() : undefined;
  return (
    <span className={cx(styles.time, className)}>
      <time dateTime={date.value}>{text}</time>
      {note && <span className={styles.note}>（{note}）</span>}
    </span>
  );
}
