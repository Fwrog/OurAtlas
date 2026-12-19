import { formatFuzzyTime } from '@/model/fuzzyDate';
import type { FuzzyTime } from '@/model/types';
import { cx } from './cx';
import styles from './FuzzyDateText.module.css';

export interface FuzzyTimeTextProps {
  /** 一段时间；起止都没有时显示「时间待补」。 */
  time?: FuzzyTime | null;
  /** 紧凑写法：「2021.5.20–22」。 */
  short?: boolean;
  /** 是否把自己的说法（note）跟在后面（默认 true）。起止的说法相同只写一次。 */
  showNote?: boolean;
  /** 时间待补时显示的文字（默认「时间待补」）。 */
  emptyText?: string;
  className?: string;
}

function notesOf(time: FuzzyTime): string[] {
  const out: string[] = [];
  for (const n of [time.start?.note, time.end?.note]) {
    const text = n?.trim();
    if (text && !out.includes(text)) out.push(text);
  }
  return out;
}

/** 展示一段时间，各自保持原有精度：「2021 年 5 月 20 – 22 日」「约 2021 年夏天」。 */
export function FuzzyTimeText({ time, short, showNote = true, emptyText, className }: FuzzyTimeTextProps) {
  const text = formatFuzzyTime(time ?? undefined, { short });
  const known = !!time && text !== formatFuzzyTime(undefined);
  if (!known) {
    return <span className={cx(styles.time, styles.unknown, className)}>{emptyText ?? text}</span>;
  }
  const notes = showNote ? notesOf(time) : [];
  return (
    <span className={cx(styles.time, className)}>
      {text}
      {notes.length > 0 && <span className={styles.note}>（{notes.join('，')}）</span>}
    </span>
  );
}
