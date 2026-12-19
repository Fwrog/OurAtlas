import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import styles from './VisuallyHidden.module.css';

export interface VisuallyHiddenProps extends HTMLAttributes<HTMLSpanElement> {
  children?: ReactNode;
}

/** 只给读屏软件看的文字：视觉上不可见，但仍在无障碍树里。 */
export function VisuallyHidden({ className, children, ...rest }: VisuallyHiddenProps) {
  return (
    <span className={cx(styles.hidden, className)} {...rest}>
      {children}
    </span>
  );
}
