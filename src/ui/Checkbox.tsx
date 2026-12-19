import { useId } from 'react';
import type { InputHTMLAttributes, ReactNode, Ref } from 'react';
import { Check } from 'lucide-react';
import { cx } from './cx';
import styles from './Checkbox.module.css';

export interface CheckboxProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange' | 'checked' | 'children'> {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** 勾选框旁边的文字。不传时必须给 aria-label。 */
  label?: ReactNode;
  /** 文字下面的说明。 */
  description?: ReactNode;
  ref?: Ref<HTMLInputElement>;
}

/** 勾选框。 */
export function Checkbox({ checked, onChange, label, description, className, disabled, ref, ...rest }: CheckboxProps) {
  const auto = useId();
  const descId = description != null && description !== false ? `${auto}-desc` : undefined;
  return (
    <label className={cx(styles.checkbox, disabled && styles.disabled, className)}>
      <span className={styles.boxWrap}>
        <input
          {...rest}
          ref={ref}
          type="checkbox"
          className={styles.input}
          checked={checked}
          disabled={disabled}
          aria-describedby={descId ?? rest['aria-describedby']}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className={styles.box} aria-hidden="true">
          <Check size={14} strokeWidth={3} />
        </span>
      </span>
      {(label != null || descId) && (
        <span className={styles.text}>
          {label != null && label !== false && <span className={styles.label}>{label}</span>}
          {descId && (
            <span className={styles.description} id={descId}>
              {description}
            </span>
          )}
        </span>
      )}
    </label>
  );
}
