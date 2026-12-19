import { Children, Fragment } from 'react';
import type { ReactNode } from 'react';
import { VisuallyHidden, cx } from '@/ui';
import s from './MetaLine.module.css';

/**
 * 一行元信息：几项之间只留空白，不用「·」串；读屏时在项与项之间念出逗号停顿。
 * 空的项（false、null、''）会被跳过。
 */
export function MetaLine({ children, className, as: Tag = 'p' }: { children: ReactNode; className?: string; as?: 'p' | 'span' }) {
  // toArray 已经去掉了 null、undefined 和布尔值，剩下的只有空字符串要跳过。
  const items = Children.toArray(children).filter((c) => c !== '');
  if (!items.length) return null;
  return (
    <Tag className={cx(s.line, className)}>
      {items.map((item, i) => (
        <Fragment key={i}>
          {i > 0 && <VisuallyHidden>，</VisuallyHidden>}
          <span className={s.item}>{item}</span>
        </Fragment>
      ))}
    </Tag>
  );
}
