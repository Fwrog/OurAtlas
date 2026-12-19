import { createContext, useContext } from 'react';
import type { ComponentPropsWithoutRef, ReactNode, Ref } from 'react';
import { cx } from './cx';
import styles from './LetterSheet.module.css';

const LetterContext = createContext<{ writing: boolean } | null>(null);

/** 是否在一张信纸里、是不是书写状态（VoiceEditor 据此决定画不画横线）。 */
export function useLetterSheet(): { writing: boolean } | null {
  return useContext(LetterContext);
}

type LetterTag = 'article' | 'div' | 'section' | 'form';

export type LetterSheetProps = Omit<ComponentPropsWithoutRef<'form'>, 'children'> & {
  children?: ReactNode;
  /** 书写状态：里面的书写区显示信纸横线，信纸占满宽度。阅读时不画横线，最宽 640px。 */
  writing?: boolean;
  /** 上沿 4px 的航空条纹。只有信纸本身是页面主体时才加（口令页、随手记），故事阅读页不加。 */
  airmail?: boolean;
  /** 渲染成什么元素（默认 article；随手记用 form）。 */
  as?: LetterTag;
  ref?: Ref<HTMLElement>;
};

/**
 * 信纸：卡纸白，左边一道红格信笺的酒红竖线，文楷正文 18/1.85（手机 17）。
 * 横线只在书写时出现。不旋转、不加纸纹。
 */
export function LetterSheet({ children, writing = false, airmail = false, as = 'article', className, ref, ...rest }: LetterSheetProps) {
  const Tag = as as 'form';
  return (
    <LetterContext.Provider value={{ writing }}>
      <Tag
        {...rest}
        ref={ref as Ref<HTMLFormElement>}
        className={cx(styles.sheet, writing && styles.writing, airmail && styles.airmail, className)}
        data-writing={writing ? '' : undefined}
      >
        {children}
      </Tag>
    </LetterContext.Provider>
  );
}
