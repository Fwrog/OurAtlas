import type { InputHTMLAttributes, ReactNode, Ref } from 'react';
import { cx } from './cx';
import { useFieldControl } from './Field';
import styles from './control.module.css';

export interface TextInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'prefix'> {
  /** 两个人自己写的内容（称呼、标题）用文楷显示。 */
  hand?: boolean;
  /** sm 32px、md 40px（默认）、lg 48px。 */
  size?: 'sm' | 'md' | 'lg';
  /** box（默认）：卡纸底、一圈雾蓝线；line：只有一道下划线，写在信纸里的单行字段用它。 */
  variant?: 'box' | 'line';
  /** 输入框里靠左的图标（例如搜索）。 */
  prefix?: ReactNode;
  /** 输入框里靠右的内容（例如清除按钮、显示口令的开关）。 */
  suffix?: ReactNode;
  /** 标为出错（放在 Field 里并传了 error 时会自动标上）。 */
  invalid?: boolean;
  ref?: Ref<HTMLInputElement>;
}

/** 单行输入框。放在 Field 里会自动关联标签、说明与报错。 */
export function TextInput({
  hand,
  size = 'md',
  variant = 'box',
  prefix,
  suffix,
  invalid,
  className,
  type = 'text',
  ref,
  ...rest
}: TextInputProps) {
  const field = useFieldControl();
  const hasPrefix = prefix != null && prefix !== false;
  const hasSuffix = suffix != null && suffix !== false;
  const input = (
    <input
      {...field}
      {...rest}
      ref={ref}
      type={type}
      aria-invalid={invalid ? true : (rest['aria-invalid'] ?? field?.['aria-invalid'])}
      className={cx(
        styles.control,
        hand && styles.hand,
        size !== 'md' && styles[size],
        variant === 'line' && styles.line,
        hasPrefix && styles.hasPrefix,
        hasSuffix && styles.hasSuffix,
        !hasPrefix && !hasSuffix && className,
      )}
    />
  );
  if (!hasPrefix && !hasSuffix) return input;
  return (
    <span className={cx(styles.wrap, className)}>
      {hasPrefix && <span className={cx(styles.affix, styles.prefix)}>{prefix}</span>}
      {input}
      {hasSuffix && <span className={cx(styles.affix, styles.suffix)}>{suffix}</span>}
    </span>
  );
}
