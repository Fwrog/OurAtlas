import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { ImageOff } from 'lucide-react';
import { useBlobUrl } from './BlobSource';
import type { BlobLike } from './BlobSource';
import { cx } from './cx';
import styles from './Reveal.module.css';

export interface RevealProps {
  /** 图片地址。没有时显示占位（集邮册内页色的方块）。 */
  src?: string;
  alt: string;
  /** 占位上印的东西，例如地名首字。 */
  placeholder?: ReactNode;
  /** 图片怎样填满容器（默认 cover）。 */
  fit?: 'cover' | 'contain';
  /** object-position（默认 50% 40%：人像多在画面上半部分）。 */
  position?: string;
  /** 加载失败时的说明；传了就显示「打不开」的样子。 */
  error?: string;
  /** <img> 加载失败（例如 object URL 已被回收）。 */
  onError?: () => void;
  /** 共享元素过渡用的 view-transition-name（见 mediaTransitionName）。 */
  viewTransitionName?: string;
  className?: string;
  imgClassName?: string;
  style?: CSSProperties;
}

/**
 * 照片「显影」：解密之前是一块集邮册内页色的方块；图片到了以后，从模糊、低饱和过渡到清晰（400ms）。
 * 显影本身就是进度反馈，不另加转圈。减少动态效果时只淡入，不模糊。容器默认填满父级。
 */
export function Reveal({
  src,
  alt,
  placeholder,
  fit = 'cover',
  position = '50% 40%',
  error,
  onError,
  viewTransitionName,
  className,
  imgClassName,
  style,
}: RevealProps) {
  const [loaded, setLoaded] = useState<string>();
  const img = useRef<HTMLImageElement | null>(null);
  const done = !!src && loaded === src;

  // 浏览器缓存里已经有这张图时，onLoad 可能在 React 挂上监听之前就触发了。
  useEffect(() => {
    const el = img.current;
    if (src && el?.complete && el.naturalWidth > 0) setLoaded(src);
  }, [src]);

  return (
    <span
      className={cx(styles.reveal, className)}
      data-state={error ? 'error' : done ? 'done' : 'pending'}
      style={style}
    >
      {!done && (
        <span className={styles.placeholder} aria-hidden="true">
          {error ? <ImageOff size={20} /> : placeholder}
        </span>
      )}
      {src && !error && (
        <img
          ref={img}
          className={cx(styles.img, imgClassName)}
          src={src}
          alt={alt}
          draggable={false}
          decoding="async"
          style={{ objectFit: fit, objectPosition: position, viewTransitionName }}
          onLoad={() => setLoaded(src)}
          onError={onError}
        />
      )}
      {error && <span className="visually-hidden">{alt ? `${alt}：${error}` : error}</span>}
    </span>
  );
}

export interface BlobImageProps extends Omit<RevealProps, 'src' | 'error' | 'onError'> {
  /** 要解密的文件；缺省只显示占位。 */
  blob?: BlobLike | null;
  /** 滚到附近才解密（默认 true）。 */
  lazy?: boolean;
}

/** 解密一张图并「显影」。放在任何有宽高的容器里，它会填满容器。 */
export function BlobImage({ blob, lazy = true, ...rest }: BlobImageProps) {
  const root = useRef<HTMLSpanElement | null>(null);
  const [visible, setVisible] = useState(!lazy);
  const { url, error, retry } = useBlobUrl(visible ? blob : undefined);

  useEffect(() => {
    if (visible) return;
    const el = root.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '240px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);

  return (
    <span ref={root} className={styles.host}>
      <Reveal {...rest} src={url} error={error} onError={retry} />
    </span>
  );
}
