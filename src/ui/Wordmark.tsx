import type { CSSProperties } from 'react';
import { cx } from './cx';
import styles from './Wordmark.module.css';

export interface WordmarkProps {
  /** 字标高度（像素，默认 28：桌面顶栏）。 */
  size?: number;
  /** 在下面写一行文楷「时空情书」（信封上的寄件人）。 */
  withTagline?: boolean;
  /** 旁边已有文字写着名字时设为 true，读屏跳过它。 */
  decorative?: boolean;
  className?: string;
}

/*
 * 「OurAtlas」画成一笔写成的单线路径（不依赖字体），整体右斜 7°，像钢笔写在信封上。
 * 基线 y=26，大写高 6→26，小写高 14→26。颜色跟随 currentColor。
 */
const LETTERS = [
  // O
  'M9 6C4.6 6 2 10.5 2 16s2.6 10 7 10 7-4.5 7-10S13.4 6 9 6Z',
  // u
  'M20 14v8c0 2.8 1.6 4 3.8 4S28 24.4 28 21.5M28 14v12',
  // r
  'M32 14v12M32 19.5c0-3.6 2.2-5.5 5.6-5.5',
  // A
  'M41 26 48 6l7 20M43.9 19h8.2',
  // t
  'M60 8v15c0 2.2 1.2 3 3 3h1M57.4 14h6.2',
  // l
  'M67.5 6v17.5c0 1.7.8 2.5 2.3 2.5',
  // a
  'M82 14v12M82 20c0-3.6-2-6-4.6-6S73 16.6 73 20s1.8 6 4.4 6 4.6-2.4 4.6-6',
  // s
  'M92.5 15.2c-.9-.8-2.1-1.2-3.3-1.2-2 0-3.2 1.1-3.2 2.6 0 1.7 1.6 2.4 3.4 3 2 .6 3.6 1.4 3.6 3.4 0 1.8-1.5 3-3.7 3-1.5 0-2.7-.5-3.6-1.4',
];

const VIEW_W = 98;
const VIEW_H = 24;

/** OurAtlas 的字标（SVG 路径）。 */
export function Wordmark({ size = 28, withTagline = false, decorative = false, className }: WordmarkProps) {
  const width = Math.round((size * VIEW_W) / VIEW_H);
  // 笔画在小尺寸时略粗一点，免得发虚。
  const stroke = size < 24 ? 2.4 : 2.1;
  return (
    <span
      className={cx(styles.wordmark, className)}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : withTagline ? 'OurAtlas 时空情书' : 'OurAtlas'}
      aria-hidden={decorative ? true : undefined}
      style={{ '--wordmark-h': `${size}px` } as CSSProperties}
    >
      <svg
        className={styles.svg}
        viewBox={`0 4 ${VIEW_W} ${VIEW_H}`}
        width={width}
        height={size}
        aria-hidden="true"
        focusable="false"
      >
        <g transform="translate(3.6 0) skewX(-7)" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
          {LETTERS.map((d, i) => (
            <path key={i} d={d} />
          ))}
        </g>
      </svg>
      {withTagline && (
        <span className={styles.tagline} aria-hidden="true">
          时空情书
        </span>
      )}
    </span>
  );
}
