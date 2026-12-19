import type { ReactNode, Ref, SelectHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';
import { cx } from './cx';
import { useFieldControl } from './Field';
import styles from './control.module.css';

export interface SelectOption<V extends string = string> {
  value: V;
  label: string;
  disabled?: boolean;
}

export interface SelectProps<V extends string = string>
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size' | 'value' | 'onChange' | 'multiple'> {
  /** 选项。也可以不传 options，直接写 <option> 子元素。 */
  options?: ReadonlyArray<SelectOption<V>>;
  value?: V;
  /** 选中变化时回调（直接给出值，不是事件）。 */
  onChange?: (value: V) => void;
  /** 没有选中任何一项时显示的提示，例如「选一个地方」。它本身不可选。 */
  placeholder?: string;
  size?: 'sm' | 'md' | 'lg';
  invalid?: boolean;
  children?: ReactNode;
  ref?: Ref<HTMLSelectElement>;
}

/** 下拉选择（原生 select：手机上会用系统自带的选择器）。 */
export function Select<V extends string = string>({
  options,
  value,
  onChange,
  placeholder,
  size = 'md',
  invalid,
  className,
  children,
  ref,
  ...rest
}: SelectProps<V>) {
  const field = useFieldControl();
  return (
    <span className={cx(styles.selectWrap, className)}>
      <select
        {...field}
        {...rest}
        ref={ref}
        value={value ?? (placeholder !== undefined ? '' : undefined)}
        onChange={(e) => onChange?.(e.target.value as V)}
        aria-invalid={invalid ? true : (rest['aria-invalid'] ?? field?.['aria-invalid'])}
        className={cx(styles.control, styles.select, size !== 'md' && styles[size])}
      >
        {placeholder !== undefined && (
          <option value="" disabled hidden>
            {placeholder}
          </option>
        )}
        {options?.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
        {children}
      </select>
      <ChevronDown className={styles.chevron} aria-hidden="true" />
    </span>
  );
}
