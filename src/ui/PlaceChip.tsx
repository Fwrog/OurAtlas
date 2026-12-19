import type { MouseEventHandler } from 'react';
import { Link } from 'react-router-dom';
import { cx } from './cx';
import styles from './PlaceChip.module.css';

export interface PlaceChipProps {
  /** 地方。缺省 = 「地点待补」（虚线的空地址签）。 */
  place?: { id: string; name: string } | null;
  /**
   * 点了去哪里：缺省去这个地方的页面（/p/:id）；传 false 只是一张签，不能点。
   * 传 '#/…' 形式的字符串时用路由跳转。
   */
  href?: string | false;
  /** 给了就渲染成按钮（例如「补上地点」的入口）。优先于 href。 */
  onClick?: MouseEventHandler<HTMLButtonElement>;
  /** 地点待补时的说法（默认「地点待补」）。 */
  missingText?: string;
  /** sm：插在一行元信息里；md（默认）：独占一行的地点称呼。 */
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * 地址签：两个人给地方起的称呼（文楷），左边一个小小的穿线孔。
 * 没有地点时是一张虚线的空签，写着「地点待补」—— 平实的说法，不用红色警示。
 */
export function PlaceChip({ place, href, onClick, missingText = '地点待补', size = 'md', className }: PlaceChipProps) {
  const classes = cx(styles.chip, styles[size], !place && styles.missing, className);
  const label = place ? place.name : missingText;
  const inner = (
    <>
      <span className={styles.eyelet} aria-hidden="true" />
      <span className={styles.label}>{label}</span>
    </>
  );
  if (onClick) {
    return (
      <button type="button" className={classes} onClick={onClick}>
        {inner}
      </button>
    );
  }
  if (!place || href === false) return <span className={classes}>{inner}</span>;
  const to = href ?? `#/p/${place.id}`;
  if (to.startsWith('#/')) {
    return (
      <Link className={classes} to={to.slice(1)}>
        {inner}
      </Link>
    );
  }
  return (
    <a className={classes} href={to}>
      {inner}
    </a>
  );
}
