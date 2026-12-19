import { cx } from './cx';
import styles from './Spinner.module.css';

export interface SpinnerProps {
  /** 直径（像素），默认 18。 */
  size?: number;
  /** 读屏软件念出的说明；缺省为「正在加载」。传空串表示纯装饰（旁边已有文字说明）。 */
  label?: string;
  className?: string;
}

/** 转圈的等待指示。颜色跟随文字颜色。 */
export function Spinner({ size = 18, label = '正在加载', className }: SpinnerProps) {
  const decorative = label === '';
  return (
    <span
      className={cx(styles.spinner, className)}
      style={{ width: size, height: size }}
      role={decorative ? undefined : 'status'}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative ? true : undefined}
    >
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false">
        <circle className={styles.track} cx="12" cy="12" r="9" />
        <path className={styles.arc} d="M12 3a9 9 0 0 1 9 9" />
      </svg>
    </span>
  );
}
