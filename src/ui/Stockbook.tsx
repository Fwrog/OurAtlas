import { Children, useLayoutEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { cx } from './cx';
import { useIsMobile } from './useMediaQuery';
import styles from './Stockbook.module.css';

export interface StockbookProps {
  /** 一枚枚 StockbookSlot（按时间排好）。 */
  children?: ReactNode;
  /** 每条插条放几枚。缺省按集邮册实际的宽度算，刚好放满、不横向溢出（量到之前先按桌面 4、手机 3）。layout 为 scroll 时不用。 */
  perRow?: number;
  /** rows：分成几条插条（重要时刻整页、心愿页）；scroll：只有一条，横向滚动（时间线顶部的入口）。 */
  layout?: 'rows' | 'scroll';
  'aria-label'?: string;
  className?: string;
}

// 与 Stockbook.module.css 一致：每个位置至少 112px 宽，间距 24px，插条两端各留 16px。
const SLOT_MIN = 112;
const SLOT_GAP = 24;
const TRACK_PAD = 16;

/** 这么宽的一页集邮册，一条插条放得下几枚邮票（至少一枚）。 */
export function stockbookPerRow(width: number): number {
  return Math.max(1, Math.floor((width - TRACK_PAD * 2 + SLOT_GAP) / (SLOT_MIN + SLOT_GAP)));
}

/**
 * 集邮册内页：米色深一档的底，邮票的下半截插在半透明的插条里。
 * 只负责摆放；邮票本身用 StampMarker（size="card"）。
 */
export function Stockbook({ children, perRow, layout = 'rows', className, ...rest }: StockbookProps) {
  const mobile = useIsMobile();
  const slots = Children.toArray(children);
  // 没给 perRow 时量自己的宽度：440 的抽屉、375 的手机、年度小册的一张卡，各放得下几枚就放几枚。
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [measured, setMeasured] = useState<number>();
  const measure = perRow === undefined && layout === 'rows';
  useLayoutEffect(() => {
    if (!measure || !root || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      if (root.clientWidth > 0) setMeasured(stockbookPerRow(root.clientWidth));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(root);
    return () => observer.disconnect();
  }, [measure, root]);
  const per = Math.max(1, Math.floor(perRow ?? measured ?? (mobile ? 3 : 4)));
  const rows: ReactNode[][] = [];
  if (layout === 'scroll') rows.push(slots);
  else for (let i = 0; i < slots.length; i += per) rows.push(slots.slice(i, i + per));

  return (
    <div ref={setRoot} className={cx(styles.book, className)} aria-label={rest['aria-label']} role={rest['aria-label'] ? 'region' : undefined}>
      {rows.map((row, i) => (
        <StockbookRow key={i} scroll={layout === 'scroll'}>
          {row}
        </StockbookRow>
      ))}
    </div>
  );
}

export interface StockbookRowProps {
  children?: ReactNode;
  /** 只有这一条、横向滚动（手机上即使 rows 也会在放不下时横向滚动）。 */
  scroll?: boolean;
  className?: string;
}

/** 一条插条。需要自己分组（例如按年份）时直接用它。 */
export function StockbookRow({ children, scroll = false, className }: StockbookRowProps) {
  return (
    <div className={cx(styles.row, scroll && styles.scroll, className)}>
      <ul className={styles.track}>{children}</ul>
    </div>
  );
}

export interface StockbookSlotProps {
  /** 一枚 StampMarker（size="card"）。 */
  stamp: ReactNode;
  /** 邮票下的名字（文楷），例如「在一起」。 */
  caption?: ReactNode;
  /** 日期文字（无衬线小字），例如 <FuzzyTimeText />。 */
  date?: ReactNode;
  className?: string;
}

/** 插条里的一个位置：邮票，下面是名字和日期，左对齐。 */
export function StockbookSlot({ stamp, caption, date, className }: StockbookSlotProps) {
  return (
    <li className={cx(styles.slot, className)}>
      <div className={styles.stamp}>{stamp}</div>
      {(caption || date) && (
        <div className={styles.label}>
          {caption && <span className={styles.caption}>{caption}</span>}
          {date && <span className={styles.date}>{date}</span>}
        </div>
      )}
    </li>
  );
}
