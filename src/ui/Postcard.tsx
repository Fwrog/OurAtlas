import { useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Button } from './Button';
import type { BlobLike } from './BlobSource';
import { cx } from './cx';
import { hashString, postmarkPlacementTilt } from './Postmark';
import { BlobImage } from './Reveal';
import { useReducedMotion } from './useMediaQuery';
import styles from './Postcard.module.css';

/** 明信片可以有的几个倾斜角度（度）。都在 ±1.5° 以内。 */
export const POSTCARD_TILTS = [-1.4, -0.9, -0.4, 0.3, 0.8, 1.3] as const;

/** 由 id 决定的倾斜角度：同一张明信片永远是同一个角度。 */
export function postcardTilt(id: string): number {
  return POSTCARD_TILTS[hashString(`tilt:${id}`) % POSTCARD_TILTS.length]!;
}

export interface PostcardProps {
  /** 用来决定倾斜角度与邮戳角度（例如 Experience.id）。 */
  id: string;
  /** 正面的照片（通常是 <PostcardImage>）。有照片的明信片才会倾斜。 */
  photo?: ReactNode;
  /** 邮戳（通常是 <Postmark>）：一半压在照片右上角，一半在纸外。没有照片时压在卡片右上角。 */
  postmark?: ReactNode;
  /** 照片下面的文字区。 */
  children?: ReactNode;
  /** 背面。给了就能翻面（正面照片、背面文字）。 */
  back?: ReactNode;
  /** 受控：现在是不是背面朝上。 */
  flipped?: boolean;
  /** 不受控时的初始状态。 */
  defaultFlipped?: boolean;
  onFlippedChange?: (flipped: boolean) => void;
  /** 不显示内置的「翻到背面」按钮（由外面自己放按钮或让整张卡可点）。 */
  hideFlipButton?: boolean;
  /** 是否倾斜（默认：有照片时倾斜，纯文字卡永远不倾斜）。 */
  tilt?: boolean;
  as?: 'article' | 'div' | 'li' | 'section';
  className?: string;
  style?: CSSProperties;
  'aria-label'?: string;
}

/**
 * 明信片：卡纸白、白边、纸的阴影，按 id 确定的轻微倾斜（±1.4° 以内）。
 * 悬停不抬起、不放大；只有键盘焦点会显示焦点环。翻面用 rotateY（420ms），减少动态效果时改为淡入。
 */
export function Postcard({
  id,
  photo,
  postmark,
  children,
  back,
  flipped,
  defaultFlipped = false,
  onFlippedChange,
  hideFlipButton = false,
  tilt,
  as: Tag = 'article',
  className,
  style,
  ...rest
}: PostcardProps) {
  const [own, setOwn] = useState(defaultFlipped);
  const reduced = useReducedMotion();
  const hasPhoto = photo != null && photo !== false;
  const hasBack = back != null && back !== false;
  const isFlipped = hasBack && (flipped ?? own);
  const tilted = tilt ?? hasPhoto;

  const toggle = () => {
    const next = !isFlipped;
    if (flipped === undefined) setOwn(next);
    onFlippedChange?.(next);
  };

  const mark = postmark != null && postmark !== false && (
<span className={styles.postmark}>{postmark}</span>
  );

  return (
    <Tag
      className={cx(styles.postcard, hasPhoto ? styles.withPhoto : styles.textOnly, className)}
      style={{
        ...style,
        ['--tilt' as string]: `${tilted ? postcardTilt(id) : 0}deg`,
        ['--pm-tilt' as string]: `${postmarkPlacementTilt(id)}deg`,
      }}
      data-flipped={isFlipped ? '' : undefined}
      data-motion={reduced ? 'fade' : 'turn'}
      aria-label={rest['aria-label']}
    >
      <div className={styles.inner}>
        <div className={cx(styles.face, styles.front)} inert={isFlipped || undefined} aria-hidden={isFlipped || undefined}>
          {hasPhoto ? (
            <div className={styles.photo}>
              {photo}
              {mark}
            </div>
          ) : (
            mark
          )}
          {children != null && children !== false && <div className={styles.text}>{children}</div>}
        </div>
        {hasBack && (
          <div className={cx(styles.face, styles.back)} inert={!isFlipped || undefined} aria-hidden={!isFlipped || undefined}>
            {back}
          </div>
        )}
      </div>
      {hasBack && !hideFlipButton && (
        <div className={styles.flip}>
          <Button variant="text" size="sm" aria-pressed={isFlipped} onClick={toggle}>
            {isFlipped ? '翻回正面' : '翻到背面'}
          </Button>
        </div>
      )}
    </Tag>
  );
}

export interface PostcardImageProps {
  /** 要显示的图（列表里用 thumb，阅读页用 view）。 */
  photo: BlobLike;
  /** 原图宽高：画框跟照片的比例走，但限制在 4:5 到 3:2 之间，超出的部分裁掉。 */
  width: number;
  height: number;
  alt: string;
  /** 照片的比例下限与上限（默认 4/5 与 3/2）。 */
  minAspect?: number;
  maxAspect?: number;
  viewTransitionName?: string;
  /** 默认 true：滚到附近才解密。 */
  lazy?: boolean;
  className?: string;
}

/** 明信片正面的照片：四周就是卡纸白的白边，不加内阴影，不旋转。 */
export function PostcardImage({
  photo,
  width,
  height,
  alt,
  minAspect = 4 / 5,
  maxAspect = 3 / 2,
  viewTransitionName,
  lazy = true,
  className,
}: PostcardImageProps) {
  const raw = width / height;
  const aspect = Math.min(maxAspect, Math.max(minAspect, Number.isFinite(raw) && raw > 0 ? raw : 4 / 3));
  return (
    <span className={cx(styles.image, className)} style={{ aspectRatio: `${Math.round(aspect * 1000) / 1000}` }}>
      <BlobImage blob={photo} alt={alt} lazy={lazy} viewTransitionName={viewTransitionName} />
    </span>
  );
}
