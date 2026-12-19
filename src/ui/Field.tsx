import { createContext, useContext, useId } from 'react';
import type { ReactNode } from 'react';
import { cx } from './cx';
import styles from './Field.module.css';

export interface FieldControlProps {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
  'aria-required'?: true;
}

const FieldContext = createContext<FieldControlProps | null>(null);

/**
 * 给自定义控件用：取得所在 Field 分配的 id 与 aria 属性。
 * TextInput / TextArea / Select 已经内置了它，放进 Field 里就会自动关联标签、说明与报错。
 */
export function useFieldControl(): FieldControlProps | null {
  return useContext(FieldContext);
}

export interface FieldProps {
  /** 标签文字。 */
  label: ReactNode;
  /** 标签下面的一句说明：这一项是什么、怎么填。 */
  hint?: ReactNode;
  /** 报错：说明发生了什么、怎么办。有值时控件会标为 aria-invalid。 */
  error?: ReactNode;
  /** 必填。标签后会注明「必填」。 */
  required?: boolean;
  /** 标签右侧的补充，例如「可不填」或字数。 */
  aside?: ReactNode;
  /** 视觉上隐藏标签（仍然会被读屏软件念出）。 */
  hideLabel?: boolean;
  /** 自己指定控件 id；缺省自动生成。 */
  id?: string;
  className?: string;
  children: ReactNode;
}

/** 一个表单项：标签、说明、控件、报错。 */
export function Field({ label, hint, error, required, aside, hideLabel, id, className, children }: FieldProps) {
  const auto = useId();
  const controlId = id ?? `${auto}-control`;
  const hintId = hint != null && hint !== false ? `${auto}-hint` : undefined;
  const hasError = error != null && error !== false && error !== '';
  const errorId = hasError ? `${auto}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  const control: FieldControlProps = { id: controlId };
  if (describedBy) control['aria-describedby'] = describedBy;
  if (hasError) control['aria-invalid'] = true;
  if (required) control['aria-required'] = true;

  return (
    <div className={cx(styles.field, hasError && styles.invalid, className)}>
      <div className={cx(styles.head, hideLabel && styles.headHidden)}>
        <label className={styles.label} htmlFor={controlId}>
          {label}
          {required && <span className={styles.required}>必填</span>}
        </label>
        {aside != null && aside !== false && <span className={styles.aside}>{aside}</span>}
      </div>
      {hintId && (
        <p className={styles.hint} id={hintId}>
          {hint}
        </p>
      )}
      <FieldContext.Provider value={control}>{children}</FieldContext.Provider>
      {errorId && (
        <p className={styles.error} id={errorId} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
