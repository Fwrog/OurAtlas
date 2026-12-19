import type { MouseEventHandler, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { formatFuzzyDate } from '@/model/fuzzyDate';
import type { FuzzyDate } from '@/model/types';
import type { BlobLike } from './BlobSource';
import { cx } from './cx';
import { Postmark } from './Postmark';
import { BlobImage } from './Reveal';
import styles from './StampMarker.module.css';

export type StampVariant = 'visit' | 'wish' | 'moment';

export interface StampMarkerProps {
  /** 封面照片（缩略图）。经 useBlobUrl 解密；没有时是低饱和蓝底上印地名首字。 */
  photo?: BlobLike | null;
  /** 地名（两个人的称呼）：首字占位、选中时的标签、读屏说明。 */
  label: string;
  /** 邮戳上的时间（最近一次或当前筛选下的到访）。 */
  date?: FuzzyDate;
  /** 压不压邮戳（默认压；没有时间时是一枚淡淡的「时间待补」戳）。还没去过的地方传 false，免得像盖过章。 */
  postmark?: boolean;
  /** 这里有几段回忆；大于 1 时叠出后面的邮票（最多 3 层）并在左上角标出数量。 */
  count?: number;
  /** 叠在后面的较早到访的封面（最多用 2 张）。缺省时后面是空白的邮票纸。 */
  behind?: (BlobLike | null | undefined)[];
  /** visit：照片邮票加酒红邮戳；wish：心愿的虚线空邮票位，中间一个「愿」；moment：邮戳换成纪念戳。 */
  variant?: StampVariant;
  /** 纪念戳上的名称（如「在一起」），variant 为 moment 时用。 */
  momentLabel?: string;
  /** 日期轮选了别的年份：缩成一个小齿孔方块，仍然可以点。 */
  dimmed?: boolean;
  /** 选中：外圈一道墨线，下方出现地名标签。 */
  selected?: boolean;
  /** map：地图上 44×54（选中时 60×74）；card：插票条、年轮里 96×118（手机 84×104）。 */
  size?: 'map' | 'card';
  onClick?: MouseEventHandler<HTMLElement>;
  /** 给了就渲染成链接（'#/…' 用路由跳转）。onClick 优先。 */
  href?: string;
  /** 自定义读屏说明；缺省按地名、时间、回忆数生成。 */
  'aria-label'?: string;
  className?: string;
}

function firstChar(label: string): string {
  return Array.from(label.trim())[0] ?? '';
}

export function describeStamp({
  label,
  date,
  count = 1,
  variant = 'visit',
  momentLabel,
  dimmed,
}: Pick<StampMarkerProps, 'label' | 'date' | 'count' | 'variant' | 'momentLabel' | 'dimmed'>): string {
  let text: string;
  if (variant === 'wish') text = `心愿：${label}`;
  else if (variant === 'moment') {
    const name = momentLabel?.trim();
    text = `重要时刻：${name ? `${name}，` : ''}${label}，${formatFuzzyDate(date)}`;
  } else text = `${label}，${formatFuzzyDate(date)}${count > 1 ? `，${count} 段回忆` : ''}`;
  return dimmed ? `${text}（其他年份）` : text;
}

/**
 * 照片邮票：白边、齿孔、照片，右上角压一枚酒红邮戳（一半落在纸外）。地图标记、地方页的年轮、
 * 重要时刻、已实现的心愿都用它。纯展示组件，不读全局状态。
 */
export function StampMarker({
  photo,
  label,
  date,
  postmark = true,
  count = 1,
  behind,
  variant = 'visit',
  momentLabel,
  dimmed = false,
  selected = false,
  size = 'map',
  onClick,
  href,
  className,
  ...rest
}: StampMarkerProps) {
  const total = Number.isFinite(count) && count > 1 ? Math.floor(count) : 1;
  const initial = firstChar(label);
  const wish = variant === 'wish';
  const layers = wish ? 0 : Math.min(total - 1, 2);
  const ariaLabel = rest['aria-label'] ?? describeStamp({ label, date, count: total, variant, momentLabel, dimmed });
  const map = size === 'map';

  const face = wish ? (
    <span className={styles.wishSlot}>
      <svg className={styles.wishOutline} viewBox="0 0 44 54" preserveAspectRatio="none" aria-hidden="true">
        <rect x="1" y="1" width="42" height="52" />
      </svg>
      <span className={styles.wishMark}>愿</span>
    </span>
  ) : (
    <span className={styles.paper}>
      <span className={cx(styles.frame, !photo && styles.blank)}>
        <span className={styles.pic}>
          {photo ? (
            <BlobImage blob={photo} alt="" placeholder={initial} />
          ) : (
            <span className={styles.initial}>{initial}</span>
          )}
        </span>
      </span>
    </span>
  );

  const content: ReactNode = (
    <>
      {Array.from({ length: layers }, (_, i) => {
        const cover = behind?.[i];
        return (
          <span key={i} className={cx(styles.paper, styles.layer)} data-layer={i + 1} aria-hidden="true">
            <span className={cx(styles.frame, !cover && styles.spare)}>
              <span className={styles.pic}>{cover && <BlobImage blob={cover} alt="" placeholder={initial} />}</span>
            </span>
          </span>
        );
      })}
      {face}
      {!wish && postmark && (
        <span className={styles.postmark}>
          {variant === 'moment' ? (
            <Postmark variant="commemorative" date={date} label={momentLabel} size={map ? 38 : 60} decorative />
          ) : (
            <Postmark date={date} label={label} size={map ? 30 : 48} decorative />
          )}
        </span>
      )}
      {total > 1 && !wish && (
        <span className={styles.badge} aria-hidden="true">
          {total > 99 ? '99+' : total}
        </span>
      )}
      {selected && (
        <span className={styles.tag} aria-hidden="true">
          {label}
        </span>
      )}
    </>
  );

  const classes = cx(styles.stamp, styles[size], className);
  const data = {
    'data-variant': variant,
    'data-size': size,
    'data-selected': selected ? '' : undefined,
    'data-dimmed': dimmed ? '' : undefined,
    'data-count': total > 1 ? total : undefined,
  };

  if (onClick) {
    return (
      <button type="button" className={classes} aria-label={ariaLabel} aria-current={selected || undefined} onClick={onClick} {...data}>
        {content}
      </button>
    );
  }
  if (href?.startsWith('#/')) {
    return (
      <Link className={classes} to={href.slice(1)} aria-label={ariaLabel} {...data}>
        {content}
      </Link>
    );
  }
  if (href) {
    return (
      <a className={classes} href={href} aria-label={ariaLabel} {...data}>
        {content}
      </a>
    );
  }
  return (
    <span className={classes} role="img" aria-label={ariaLabel} {...data}>
      {content}
    </span>
  );
}
