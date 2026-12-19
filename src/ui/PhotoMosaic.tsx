import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Play } from 'lucide-react';
import type { BlobLike } from './BlobSource';
import { cx } from './cx';
import { hashString } from './Postmark';
import { BlobImage } from './Reveal';
import styles from './PhotoMosaic.module.css';

/** 排版只需要宽高，不读图片本身。 */
export interface MosaicItem {
  id: string;
  width: number;
  height: number;
}

export type MosaicCellKind = 'cover' | 'tall' | 'stack' | 'row';

export interface MosaicCell {
  id: string;
  /** 在 items 里的位置。 */
  index: number;
  /** 格子的宽高比（已限制在合理范围内，超出的部分由 object-fit: cover 裁掉）。 */
  aspect: number;
  kind: MosaicCellKind;
}

export type MosaicRow =
  /** 一行照片，等高、按宽高比分宽。fill 为 false 的是最后一行没排满：按目标行高摆放，不拉伸。 */
  | { type: 'row'; cells: MosaicCell[]; fill: boolean }
  /** 竖图占两行高，旁边叠两张。 */
  | { type: 'tall'; tall: MosaicCell; stack: [MosaicCell, MosaicCell]; tallFirst: boolean };

export interface MosaicOptions {
  /** 容器宽度（像素）。 */
  width: number;
  /** 种子：同一个种子永远排出同一个版式（例如 Experience.id）。 */
  seed: string;
  /** 封面：单独占满第一行。 */
  coverId?: string;
  /** 目标行高（默认：窄于 480px 时 150，否则 200）。 */
  targetRowHeight?: number;
  /** 照片之间的留白（默认 8）。 */
  gap?: number;
  /** 一行最多几张（默认：窄于 480px 时 3，否则 4）。 */
  maxPerRow?: number;
  /**
   * 只有一张照片时铺满一行（默认 true，适合只有一张照片的故事）。
   * 照片墙这样一组组排下来的地方传 false：一张也按目标行高摆，不变成整行宽的大图。
   */
  fillSingle?: boolean;
}

/** mulberry32：由种子决定的伪随机数，同一个种子每次都一样。 */
function seeded(seed: string): () => number {
  let a = hashString(seed) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function aspectOf(item: MosaicItem): number {
  const a = item.width / item.height;
  return Number.isFinite(a) && a > 0 ? a : 1;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 1000) / 1000;

/**
 * 照片拼贴的版式（纯函数）：封面可以占整行；竖图优先放进跨两行的纵向格；
 * 其余按目标行高排成等高的行。只依赖宽高与种子，所以同一段故事每次打开都是同一个版式。
 */
export function mosaicLayout(items: readonly MosaicItem[], options: MosaicOptions): MosaicRow[] {
  const width = options.width > 0 ? options.width : 560;
  const narrow = width < 480;
  const target = options.targetRowHeight ?? (narrow ? 150 : 200);
  const gap = options.gap ?? 8;
  const maxPerRow = Math.max(1, options.maxPerRow ?? (narrow ? 3 : 4));
  const random = seeded(options.seed);
  const rows: MosaicRow[] = [];

  const indexed = items.map((item, index) => ({ item, index, aspect: aspectOf(item) }));
  let rest = indexed;
  const coverAt = options.coverId === undefined ? -1 : indexed.findIndex((x) => x.item.id === options.coverId);
  if (coverAt >= 0 || (indexed.length === 1 && options.fillSingle !== false)) {
    const cover = indexed[Math.max(coverAt, 0)]!;
    rows.push({
      type: 'row',
      fill: true,
      cells: [{ id: cover.item.id, index: cover.index, aspect: round(clamp(cover.aspect, 0.8, 2)), kind: 'cover' }],
    });
    rest = indexed.filter((x) => x !== cover);
  }

  const cellOf = (x: (typeof indexed)[number], kind: MosaicCellKind, lo = 0.5, hi = 2.5): MosaicCell => ({
    id: x.item.id,
    index: x.index,
    aspect: round(clamp(x.aspect, lo, hi)),
    kind,
  });

  let i = 0;
  let lastTall = false;
  while (i < rest.length) {
    const here = rest[i]!;
    const left = rest.length - i;
    // 竖图：后面还有两张、上一块不是纵向格时，有一半机会排成「一竖两叠」。
    if (here.aspect < 0.85 && left >= 3 && !lastTall && random() < 0.5) {
      const tall = cellOf(here, 'tall', 0.5, 0.85);
      const s1 = cellOf(rest[i + 1]!, 'stack', 0.6, 2.2);
      const s2 = cellOf(rest[i + 2]!, 'stack', 0.6, 2.2);
      const column = 1 / (1 / s1.aspect + 1 / s2.aspect);
      const height = (width - gap) / (tall.aspect + column);
      if (height <= target * 3) {
        rows.push({ type: 'tall', tall, stack: [s1, s2], tallFirst: random() < 0.5 });
        i += 3;
        lastTall = true;
        continue;
      }
    }
    lastTall = false;
    const cells: MosaicCell[] = [];
    let sum = 0;
    while (i < rest.length && cells.length < maxPerRow) {
      const cell = cellOf(rest[i]!, 'row');
      cells.push(cell);
      sum += cell.aspect;
      i += 1;
      const height = (width - gap * (cells.length - 1)) / sum;
      if (height <= target) break;
    }
    const height = (width - gap * (cells.length - 1)) / sum;
    // 最后一行没排满：不拉伸成一张巨幅，按目标行高摆着。
    const fill = !(i >= rest.length && height > target * 1.35);
    rows.push({ type: 'row', cells, fill });
  }
  return rows;
}

/** 照片进暗房的共享元素名：缩略图与大图用同一个，浏览器会把它们连起来过渡。 */
export function mediaTransitionName(id: string): string {
  return `m-${id.replace(/[^A-Za-z0-9_-]/g, '_')}`;
}

export interface PhotoMosaicProps<T extends MosaicItem> {
  items: readonly T[];
  /** 版式种子（例如 Experience.id 或 Visit.id）。 */
  seed: string;
  /** 封面：单独占满第一行。 */
  coverId?: string;
  /** 每一格里放什么（通常是 <MosaicPhoto>）。它会被放进一个有宽高的格子，应当填满格子。 */
  renderItem: (item: T, cell: MosaicCell) => ReactNode;
  targetRowHeight?: number;
  /** 照片之间的卡纸白留白（默认 8）。 */
  gap?: number;
  maxPerRow?: number;
  /** 只有一张照片时铺满一行（默认 true）；照片墙传 false。 */
  fillSingle?: boolean;
  'aria-label'?: string;
  className?: string;
}

/** 照片拼贴：等高的行，照片之间是卡纸白的留白。宽度变化时按 40px 一档重新排版。 */
export function PhotoMosaic<T extends MosaicItem>({
  items,
  seed,
  coverId,
  renderItem,
  targetRowHeight,
  gap = 8,
  maxPerRow,
  fillSingle,
  className,
  ...rest
}: PhotoMosaicProps<T>) {
  const root = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      // 按 40px 一档：拖动窗口时不会每个像素都重新排版。
      if (w > 0) setWidth(Math.round(w / 40) * 40);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const layoutWidth = width || 560;
  const target = targetRowHeight ?? (layoutWidth < 480 ? 150 : 200);
  const rows = useMemo(
    () => mosaicLayout(items, { width: layoutWidth, seed, coverId, targetRowHeight: target, gap, maxPerRow, fillSingle }),
    [items, layoutWidth, seed, coverId, target, gap, maxPerRow, fillSingle],
  );

  const cellStyle = (cell: MosaicCell, fill: boolean): CSSProperties =>
    fill
      ? { flex: `${cell.aspect} 1 0%`, aspectRatio: `${cell.aspect}` }
      : { flex: `0 1 ${Math.min(100, ((cell.aspect * target) / layoutWidth) * 100)}%`, aspectRatio: `${cell.aspect}` };

  return (
    <div
      ref={root}
      role="list"
      aria-label={rest['aria-label']}
      className={cx(styles.mosaic, className)}
      style={{ ['--mosaic-gap' as string]: `${gap}px` }}
    >
      {rows.map((row) => {
        if (row.type === 'row') {
          return (
            <div key={row.cells[0]!.id} className={styles.row} data-fill={row.fill ? undefined : 'false'}>
              {row.cells.map((cell) => (
                <div key={cell.id} role="listitem" className={styles.cell} data-kind={cell.kind} style={cellStyle(cell, row.fill)}>
                  {renderItem(items[cell.index]!, cell)}
                </div>
              ))}
            </div>
          );
        }
        const column = 1 / (1 / row.stack[0].aspect + 1 / row.stack[1].aspect);
        const tall = (
          <div key={row.tall.id} role="listitem" className={styles.cell} data-kind="tall" style={cellStyle(row.tall, true)}>
            {renderItem(items[row.tall.index]!, row.tall)}
          </div>
        );
        const stack = (
          <div key="stack" className={styles.stack} style={{ flex: `${column} 1 0%` }}>
            {row.stack.map((cell) => (
              <div
                key={cell.id}
                role="listitem"
                className={styles.cell}
                data-kind="stack"
                style={{ flex: `${1 / cell.aspect} 1 0%` }}
              >
                {renderItem(items[cell.index]!, cell)}
              </div>
            ))}
          </div>
        );
        return (
          <div key={row.tall.id} className={styles.row} data-tall="">
            {row.tallFirst ? [tall, stack] : [stack, tall]}
          </div>
        );
      })}
    </div>
  );
}

export interface MosaicPhotoProps {
  /** 要显示的图（通常是缩略图 variants.thumb；视频用 poster 或 thumb）。 */
  photo: BlobLike;
  /** 照片说明；没有说明时写清楚是什么，例如「照片」。 */
  alt: string;
  kind?: 'image' | 'video';
  /** 点了去哪里（'#/m/…' 用路由跳转）。 */
  href?: string;
  onClick?: () => void;
  /** 共享元素过渡名（通常 mediaTransitionName(media.id)）。 */
  viewTransitionName?: string;
  className?: string;
}

/** 拼贴里的一张照片：填满格子，可以是链接或按钮；视频压一个播放记号。 */
export function MosaicPhoto({ photo, alt, kind = 'image', href, onClick, viewTransitionName, className }: MosaicPhotoProps) {
  const label = alt || (kind === 'video' ? '查看视频' : '查看照片');
  const body = (
    <>
      <BlobImage blob={photo} alt={alt} viewTransitionName={viewTransitionName} />
      {kind === 'video' && (
        <span className={styles.play} aria-hidden="true">
          <Play size={18} fill="currentColor" />
        </span>
      )}
    </>
  );
  const classes = cx(styles.photo, className);
  if (onClick) {
    return (
      <button type="button" className={classes} onClick={onClick} aria-label={label}>
        {body}
      </button>
    );
  }
  if (href?.startsWith('#/')) {
    // 有共享元素过渡名时，让路由用 View Transitions 换页，缩略图才会连到大图上。
    return (
      <Link className={classes} to={href.slice(1)} aria-label={label} viewTransition={!!viewTransitionName}>
        {body}
      </Link>
    );
  }
  if (href) {
    return (
      <a className={classes} href={href} aria-label={label}>
        {body}
      </a>
    );
  }
  return <span className={classes}>{body}</span>;
}
