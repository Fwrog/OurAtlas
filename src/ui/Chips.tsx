import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Check } from 'lucide-react';
import { cx } from './cx';
import styles from './Chips.module.css';

export interface ChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange' | 'children'> {
  /** 选中（写入 aria-pressed）。 */
  selected: boolean;
  /** 点一下：传出切换后的状态。 */
  onChange?: (selected: boolean) => void;
  children: ReactNode;
  /** 前面的小图标；选中时换成勾。 */
  icon?: ReactNode;
  /** hand（默认）：文楷，用于季节、地名这类两个人的说法；ui：系统字。 */
  font?: 'hand' | 'ui';
}

/**
 * 选择用的签：季节、「大约」、最近用过的地方。
 * 选中时酒红浅底、加粗的酒红边，前面换成一个勾：不只靠颜色，阳光下和色弱也分得清。
 */
export function Chip({ selected, onChange, children, icon, font = 'hand', className, onClick, type = 'button', ...rest }: ChipProps) {
  const mark = selected ? <Check size={15} strokeWidth={2.4} /> : icon;
  return (
    <button
      {...rest}
      type={type}
      aria-pressed={selected}
      className={cx(styles.chip, font === 'hand' && styles.hand, selected && styles.selected, className)}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) onChange?.(!selected);
      }}
    >
      {mark != null && mark !== false && (
        <span className={styles.icon} aria-hidden="true">
          {mark}
        </span>
      )}
      <span className={styles.label}>{children}</span>
    </button>
  );
}

export interface SuggestionChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onToggle' | 'children'> {
  /** 识别出的建议，例如地名或「2019 年 5 月 20 日」。 */
  label: ReactNode;
  /** 小字说明，例如「照片定位附近 80 米」「照片里读到的」。 */
  detail?: ReactNode;
  icon?: ReactNode;
  /** 是否已经采纳。 */
  accepted: boolean;
  /** 一点采纳，再点撤销：传出切换后的状态。 */
  onToggle: (accepted: boolean) => void;
}

/**
 * 识别结果的建议标签。两态：建议（虚线雾蓝边，等人确认）、已采纳（酒红浅底，带一个勾）。
 * 照片里读到的定位、时间都只是建议，必须由人点一下才会采用。
 */
export function SuggestionChip({ label, detail, icon, accepted, onToggle, className, onClick, ...rest }: SuggestionChipProps) {
  return (
    <button
      {...rest}
      type="button"
      aria-pressed={accepted}
      className={cx(styles.chip, styles.suggestion, accepted && styles.selected, className)}
      data-state={accepted ? 'accepted' : 'suggested'}
      onClick={(e) => {
        onClick?.(e);
        if (!e.defaultPrevented) onToggle(!accepted);
      }}
    >
      <span className={styles.icon} aria-hidden="true">
        {accepted ? <Check size={15} strokeWidth={2.4} /> : icon}
      </span>
      <span className={styles.stack}>
        <span className={cx(styles.label, styles.hand)}>{label}</span>
        {detail != null && detail !== false && <span className={styles.detail}>{detail}</span>}
      </span>
    </button>
  );
}

export interface ChipGroupProps {
  children: ReactNode;
  /** 这一组是在选什么（读屏软件会念）。 */
  'aria-label'?: string;
  'aria-labelledby'?: string;
  /** wrap（默认）：放不下就换行；scroll：一行横向滚动（手机上的快捷签）。 */
  layout?: 'wrap' | 'scroll';
  className?: string;
}

/** 一组签。 */
export function ChipGroup({ children, layout = 'wrap', className, ...rest }: ChipGroupProps) {
  return (
    <div
      role="group"
      aria-label={rest['aria-label']}
      aria-labelledby={rest['aria-labelledby']}
      className={cx(styles.group, layout === 'scroll' && styles.scroll, className)}
    >
      {children}
    </div>
  );
}
