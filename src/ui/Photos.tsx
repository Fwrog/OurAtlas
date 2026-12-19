import type { Media } from '@/model/types';
import type { BlobLike } from './BlobSource';
import { cx } from './cx';
import { MosaicPhoto, PhotoMosaic, mediaTransitionName } from './PhotoMosaic';
import { BlobImage } from './Reveal';
import s from './Photos.module.css';

export interface ThumbnailProps {
  blob: BlobLike;
  alt?: string;
  /** 占位上印的字（例如地名首字）。 */
  placeholder?: string;
  className?: string;
}

/** 方形缩略图：滚到附近才解密，到了以后「显影」。用在列表、表单这类需要整齐方格的地方。 */
export function Thumbnail({ blob, alt = '', placeholder, className }: ThumbnailProps) {
  return (
    <span className={cx(s.thumb, className)}>
      <BlobImage blob={blob} alt={alt} placeholder={placeholder} />
    </span>
  );
}

export interface PhotoTileProps {
  media: Media;
  /** 填满父级的格子（在 PhotoMosaic 里用）；缺省是一个方形小格。 */
  fill?: boolean;
}

/** 一张照片或视频的缩略图，点了进暗房（/m/:id）。 */
export function PhotoTile({ media, fill = false }: PhotoTileProps) {
  const photo = (
    <MosaicPhoto
      photo={media.variants.thumb}
      alt={media.caption ?? ''}
      kind={media.kind}
      href={`#/m/${media.id}`}
      viewTransitionName={mediaTransitionName(media.id)}
    />
  );
  return fill ? photo : <span className={s.tile}>{photo}</span>;
}

export interface PhotoGridProps {
  media: Media[];
  /** 版式种子；缺省用第一张照片所在的到访。 */
  seed?: string;
  /** 封面：单独占满第一行。 */
  coverId?: string;
}

/** 一组照片：留白拼贴，同一组每次打开都是同一个版式。 */
export function PhotoGrid({ media, seed, coverId }: PhotoGridProps) {
  if (!media.length) return null;
  return (
    <PhotoMosaic
      items={media}
      seed={seed ?? media[0]!.visitId}
      coverId={coverId}
      renderItem={(m) => <PhotoTile media={m} fill />}
    />
  );
}
