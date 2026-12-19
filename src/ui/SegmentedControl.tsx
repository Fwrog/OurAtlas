import { useId } from 'react';
import type { ReactNode } from 'react';
import { cx } from './cx';
import styles from './SegmentedControl.module.css';

export interface SegmentedOption<V extends string = string> {
  value: V;
  label: ReactNode;
  /** label 不是纯文字（例如只有图标）时，给读屏软件的说明。 */
  ariaLabel?: string;
  disabled?: boolean;
}

export interface SegmentedControlProps<V extends string = string> {
  options: ReadonlyArray<SegmentedOption<V>>;
  value: V | undefined;
  onChange: (value: V) => void;
  /** 这一组选项是在选什么（读屏软件会念）。 */
  'aria-label': string;
  size?: 'sm' | 'md';
  /** 占满一行，各段等宽。 */
  block?: boolean;
  disabled?: boolean;
  /** 同一页上有多组时用来区分表单字段名；缺省自动生成。 */
  name?: string;
  className?: string;
}

/** 分段选择：几个互斥的选项排成一排（视图切换、季节、披露级别）。键盘用方向键切换。 */
export function SegmentedControl<V extends string = string>({
  options,
  value,
  onChange,
  size = 'md',
  block,
  disabled,
  name,
  className,
  ...rest
}: SegmentedControlProps<V>) {
  const auto = useId();
  const group = name ?? auto;
  return (
    <div
      role="radiogroup"
      aria-label={rest['aria-label']}
      className={cx(styles.group, styles[size], block && styles.block, className)}
    >
      {options.map((o) => {
        const checked = o.value === value;
        return (
          <label key={o.value} className={cx(styles.option, checked && styles.checked)}>
            <input
              type="radio"
              className={styles.input}
              name={group}
              value={o.value}
              checked={checked}
              disabled={disabled || o.disabled}
              aria-label={o.ariaLabel}
              onChange={() => onChange(o.value)}
            />
            <span className={styles.face}>{o.label}</span>
          </label>
        );
      })}
    </div>
  );
}
