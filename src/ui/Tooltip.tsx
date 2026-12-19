import { cloneElement, useId, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { cx } from './cx';
import styles from './Tooltip.module.css';

export interface TooltipProps {
  /** 提示文字：一句短话。 */
  content: ReactNode;
  /** 被说明的元素（必须能获得焦点，例如按钮或链接）。 */
  children: ReactElement<{ 'aria-describedby'?: string }>;
  /** 出现在上方还是下方（默认 top）。 */
  side?: 'top' | 'bottom';
  /** 与元素的哪一边对齐（默认 center）。靠近屏幕边缘时用 start / end 避免被裁掉。 */
  align?: 'start' | 'center' | 'end';
  className?: string;
}

/**
 * 悬停或聚焦时出现的一句说明。按 Esc 可以先收起。
 * 只用来补充说明；必须看到的信息不要放在这里（触屏上看不到）。
 */
export function Tooltip({ content, children, side = 'top', align = 'center', className }: TooltipProps) {
  const id = useId();
  const [dismissed, setDismissed] = useState(false);
  const describedBy = [children.props['aria-describedby'], id].filter(Boolean).join(' ');
  return (
    <span
      className={cx(styles.wrap, dismissed && styles.dismissed, className)}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !dismissed) setDismissed(true);
      }}
      onMouseLeave={() => setDismissed(false)}
      onBlur={() => setDismissed(false)}
    >
      {cloneElement(children, { 'aria-describedby': describedBy })}
      <span id={id} role="tooltip" className={cx(styles.bubble, styles[side], styles[align])}>
        {content}
      </span>
    </span>
  );
}
