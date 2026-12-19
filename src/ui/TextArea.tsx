import { useCallback, useLayoutEffect, useRef } from 'react';
import type { Ref, TextareaHTMLAttributes } from 'react';
import { cx } from './cx';
import { useFieldControl } from './Field';
import styles from './control.module.css';

export interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** 两个人自己写的文字用文楷显示（默认 true —— 多行输入几乎都是在写回忆）。 */
  hand?: boolean;
  /** 最少显示几行（默认 3）。 */
  minRows?: number;
  /** 最多长到几行，超过后出现滚动条（默认 16）。 */
  maxRows?: number;
  /**
   * box（默认）：卡纸底、一圈雾蓝线；letter：写在信纸上，无边无底，
   * 字与插入光标用 CSS 变量 --ink-author 的墨色（缺省为墨）。
   */
  variant?: 'box' | 'letter';
  /** 显示信纸横线（variant 为 letter 时默认 true）。 */
  ruled?: boolean;
  invalid?: boolean;
  ref?: Ref<HTMLTextAreaElement>;
}

function assignRef<T>(ref: Ref<T> | undefined, value: T | null): void {
  if (typeof ref === 'function') ref(value);
  else if (ref) ref.current = value;
}

/** 多行输入框，会随内容自动增高。 */
export function TextArea({
  hand = true,
  minRows = 3,
  maxRows = 16,
  variant = 'box',
  ruled,
  invalid,
  className,
  onInput,
  ref,
  value,
  ...rest
}: TextAreaProps) {
  const field = useFieldControl();
  const inner = useRef<HTMLTextAreaElement | null>(null);

  const resize = useCallback(() => {
    const el = inner.current;
    if (!el) return;
    const cs = getComputedStyle(el);
    const line = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.6 || 24;
    const extra =
      (parseFloat(cs.paddingTop) || 0) +
      (parseFloat(cs.paddingBottom) || 0) +
      (parseFloat(cs.borderTopWidth) || 0) +
      (parseFloat(cs.borderBottomWidth) || 0);
    const min = line * minRows + extra;
    const max = line * maxRows + extra;
    // 先收回去再量，内容变少时才会缩短。
    el.style.height = 'auto';
    const wanted = el.scrollHeight + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    const next = Math.min(Math.max(wanted, min), max);
    el.style.height = `${next}px`;
    el.style.overflowY = wanted > max ? 'auto' : 'hidden';
  }, [minRows, maxRows]);

  // 受控值变化、行数限制变化时重新量高度。
  useLayoutEffect(() => {
    resize();
  }, [resize, value]);

  // 宽度变化（旋转屏幕、信纸展开）会改变折行。
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== width) {
        width = el.clientWidth;
        resize();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [resize]);

  return (
    <textarea
      {...field}
      {...rest}
      value={value}
      rows={minRows}
      ref={(node) => {
        inner.current = node;
        assignRef(ref, node);
      }}
      aria-invalid={invalid ? true : (rest['aria-invalid'] ?? field?.['aria-invalid'])}
      className={cx(
        styles.control,
        styles.textarea,
        hand && styles.hand,
        variant === 'letter' && styles.letter,
        (ruled ?? variant === 'letter') && styles.ruled,
        className,
      )}
      onInput={(e) => {
        resize();
        onInput?.(e);
      }}
    />
  );
}
