import { useId } from 'react';
import type { ReactNode, Ref } from 'react';
import { cx } from './cx';
import styles from './Switch.module.css';

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** 开关旁边的文字。不传时必须给 aria-label。 */
  label?: ReactNode;
  /** 文字下面的说明：打开之后会怎样。 */
  description?: ReactNode;
  disabled?: boolean;
  /** 开关放在文字的哪一侧（默认 end：文字在左、开关在右，适合设置列表）。 */
  side?: 'start' | 'end';
  'aria-label'?: string;
  id?: string;
  className?: string;
  ref?: Ref<HTMLButtonElement>;
}

/** 开关：立即生效的二选一设置。需要点「保存」才生效的选项请用 Checkbox。 */
export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled,
  side = 'end',
  id,
  className,
  ref,
  ...rest
}: SwitchProps) {
  const auto = useId();
  const labelId = `${auto}-label`;
  const descId = `${auto}-desc`;
  const hasLabel = label != null && label !== false;
  const hasDesc = description != null && description !== false;

  const control = (
    <button
      ref={ref}
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={rest['aria-label']}
      aria-labelledby={hasLabel && !rest['aria-label'] ? labelId : undefined}
      aria-describedby={hasDesc ? descId : undefined}
      disabled={disabled}
      className={cx(styles.switch, checked && styles.on)}
      onClick={() => onChange(!checked)}
    >
      <span className={styles.thumb} aria-hidden="true" />
    </button>
  );

  if (!hasLabel && !hasDesc) {
    return <span className={cx(styles.bare, className)}>{control}</span>;
  }

  return (
    <div className={cx(styles.row, side === 'start' && styles.start, disabled && styles.disabled, className)}>
      <div className={styles.text}>
        {hasLabel && (
          // 点文字也能切换；按钮自己已经能用键盘操作，所以这里不需要额外的键盘处理。
          <span id={labelId} className={styles.label} onClick={() => !disabled && onChange(!checked)}>
            {label}
          </span>
        )}
        {hasDesc && (
          <span id={descId} className={styles.description}>
            {description}
          </span>
        )}
      </div>
      {control}
    </div>
  );
}
