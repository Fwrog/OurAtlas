import type { ButtonHTMLAttributes, MouseEvent, ReactNode, Ref } from 'react';
import { cx } from './cx';
import { Spinner } from './Spinner';
import styles from './IconButton.module.css';

export type IconButtonVariant = 'ghost' | 'secondary' | 'primary' | 'danger' | 'onDark' | 'paper';
export type IconButtonSize = 'sm' | 'md' | 'lg';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'children'> {
  /** 必填：这个按钮是做什么的。同时作为鼠标悬停时的提示。 */
  'aria-label': string;
  /** 图标（lucide-react，建议 size={18}）。 */
  icon: ReactNode;
  /**
   * ghost（默认，圆形的淡底悬停）、secondary（有边线）、primary（酒红）、danger、
   * onDark（暗房里）、paper（压在地图上的卡纸圆钮，带纸阴影）。
   */
  variant?: IconButtonVariant;
  /** sm 32px（可点区域 40px）、md 40px（默认，触屏上可点区域 44px）、lg 48px。地图上的圆钮用 lg 或 paper 的 44px。 */
  size?: IconButtonSize;
  loading?: boolean;
  /** 按下状态（开关型按钮），会写入 aria-pressed。 */
  pressed?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/** 只有图标的按钮。必须给 aria-label。 */
export function IconButton({
  icon,
  variant = 'ghost',
  size = 'md',
  loading = false,
  pressed,
  className,
  type = 'button',
  title,
  onClick,
  ref,
  ...rest
}: IconButtonProps) {
  return (
    <button
      {...rest}
      ref={ref}
      type={type}
      title={title ?? rest['aria-label']}
      className={cx(styles.button, styles[variant], styles[size], pressed && styles.pressed, className)}
      aria-pressed={pressed}
      aria-disabled={loading || undefined}
      aria-busy={loading || undefined}
      onClick={(e: MouseEvent<HTMLButtonElement>) => {
        if (loading) {
          e.preventDefault();
          return;
        }
        onClick?.(e);
      }}
    >
      {loading ? <Spinner size={16} label="" /> : icon}
    </button>
  );
}
