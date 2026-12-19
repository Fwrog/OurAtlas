import type { ReactNode } from 'react';
import { cx } from './cx';
import styles from './EmptyState.module.css';

export type EmptyIllustration = 'envelope' | 'stamp' | 'postcards' | 'none';

export interface EmptyStateProps {
  /** 一句邀请（文楷），例如「第一封信，写在哪里？」。不写「暂无数据」。 */
  title?: ReactNode;
  /** 邀请下面的一句说明；也兼容旧用法：只传 children，原样居中显示。 */
  children?: ReactNode;
  /** 一个操作（一个 Button）。空状态只给一个下一步。 */
  action?: ReactNode;
  /** 单线插图：信封、空邮票位、几张空白明信片；也可以传自己的 SVG。默认不画。 */
  illustration?: EmptyIllustration | ReactNode;
  /** page：页面中央的大空状态；inline（默认）：段落里的小空状态。 */
  size?: 'page' | 'inline';
  className?: string;
}

function Envelope() {
  return (
    <svg viewBox="0 0 120 80" className={styles.art} aria-hidden="true">
      <rect x="4" y="10" width="112" height="64" rx="1.5" />
      <path d="M4 11.5 60 46l56-34.5" />
      <rect className={styles.slot} x="91" y="16" width="18" height="22" />
    </svg>
  );
}

function Stamp() {
  return (
    <svg viewBox="0 0 60 72" className={cx(styles.art, styles.small)} aria-hidden="true">
      {/* 圆点虚线就是齿孔 */}
      <rect className={styles.perforated} x="5" y="5" width="50" height="62" />
      <rect className={styles.inner} x="12" y="12" width="36" height="48" />
    </svg>
  );
}

function Postcards() {
  return (
    <svg viewBox="0 0 150 80" className={styles.art} aria-hidden="true">
      <rect className={styles.slot} x="8" y="18" width="58" height="40" transform="rotate(-6 37 38)" />
      <rect className={styles.slot} x="46" y="12" width="58" height="40" />
      <rect className={styles.slot} x="84" y="18" width="58" height="40" transform="rotate(5 113 38)" />
    </svg>
  );
}

/**
 * 空状态：一句邀请加一个操作。插图只用雾蓝单线，不用插画库，也不用 emoji。
 */
export function EmptyState({ title, children, action, illustration, size = 'inline', className }: EmptyStateProps) {
  const art =
    illustration === 'envelope' ? (
      <Envelope />
    ) : illustration === 'stamp' ? (
      <Stamp />
    ) : illustration === 'postcards' ? (
      <Postcards />
    ) : illustration === 'none' || illustration == null ? null : (
      illustration
    );
  const hasTitle = title != null && title !== false;
  return (
    <div className={cx(styles.empty, styles[size], className)}>
      {art}
      {hasTitle && <p className={styles.title}>{title}</p>}
      {children != null && children !== false && (
        <div className={cx(styles.body, !hasTitle && styles.legacy)}>{children}</div>
      )}
      {action != null && action !== false && <div className={styles.action}>{action}</div>}
    </div>
  );
}
