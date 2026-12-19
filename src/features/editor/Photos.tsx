/**
 * 放照片的地方：一大块「相角」，点了调起相册（可以多选照片和视频），也可以直接拖进来。
 * 处理中的照片先占一个位，写着进行到哪一步；处理好以后照片「显影」出现。
 */
import { useId } from 'react';
import type { ReactNode } from 'react';
import { ImageOff, ImagePlus, X } from 'lucide-react';
import { ingestStageLabel } from '@/media';
import { formatFuzzyDate } from '@/model/fuzzyDate';
import type { BlobRef, FuzzyDate } from '@/model/types';
import { BlobImage, IconButton, cx } from '@/ui';
import type { PendingPhoto } from './useIngest';
import { mediaFiles } from './useIngest';
import s from './Letter.module.css';

export const ACCEPT = 'image/*,video/*,.heic,.heif,.mov';

/** 读屏用的说明：照片还是视频、什么时候拍的。 */
export function photoAlt(media: { kind: 'image' | 'video'; takenAt?: FuzzyDate; caption?: string }): string {
  const what = media.kind === 'video' ? '视频' : '照片';
  const when = media.takenAt ? `，${formatFuzzyDate(media.takenAt)}` : '';
  return media.caption ? `${what}：${media.caption}${when}` : `${what}${when}`;
}

export interface PickPhotosProps {
  onFiles: (files: File[]) => void;
  /** area：还没有照片时的一大块相角；tile：照片格子里的「再放几张」；inline：一行文字按钮。 */
  variant?: 'area' | 'tile' | 'inline';
  label?: string;
  disabled?: boolean;
  className?: string;
}

/** 调起相册的按钮（一个盖满的透明 file input，键盘和读屏都认得）。不加 capture，方便挑老照片。 */
export function PickPhotos({ onFiles, variant = 'area', label, disabled, className }: PickPhotosProps) {
  const hintId = useId();
  const area = variant === 'area';
  return (
    <label className={cx(s.pick, variant === 'tile' && s.pickTile, variant === 'inline' && s.pickInline, disabled && s.pickDisabled, className)}>
      <ImagePlus size={area ? 26 : 18} aria-hidden="true" />
      <span className={s.pickText}>{label ?? (area ? '放几张照片或视频' : '再放几张')}</span>
      {area && (
        <span id={hintId} className={s.pickHint}>
          点这里从相册挑，也可以直接拖进来
        </span>
      )}
      <input
        type="file"
        accept={ACCEPT}
        multiple
        disabled={disabled}
        aria-describedby={area ? hintId : undefined}
        onChange={(e) => {
          const files = mediaFiles(e.target.files);
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </label>
  );
}

export interface PhotoThumbProps {
  thumb: BlobRef;
  kind: 'image' | 'video';
  alt: string;
  /** 角上的操作：拿掉的 ×，或者修改时的「…」。 */
  action?: ReactNode;
  /** 左下角的小签，例如「封面」。 */
  badge?: string;
}

export function PhotoThumb({ thumb, kind, alt, action, badge }: PhotoThumbProps) {
  return (
    <li className={s.tile}>
      <span className={s.frame}>
        <BlobImage blob={thumb} alt={alt} />
        {kind === 'video' && <span className={s.kind}>视频</span>}
        {badge && <span className={s.badge}>{badge}</span>}
      </span>
      {action && <span className={s.tileAction}>{action}</span>}
    </li>
  );
}

export function PendingTile({ item, onCancel }: { item: PendingPhoto; onCancel: () => void }) {
  const what = item.video ? '视频' : '照片';
  return (
    <li className={s.tile} data-state={item.error ? 'error' : 'pending'}>
      <span className={s.frame}>
        {item.error ? (
          <span className={s.stage}>
            <ImageOff size={18} aria-hidden="true" />
            没能放进来
          </span>
        ) : (
          <>
            <span className={s.stage} aria-live="polite">
              {ingestStageLabel(item.stage)}
            </span>
            <span className={s.progress} style={{ transform: `scaleX(${Math.max(0.04, item.fraction)})` }} aria-hidden="true" />
          </>
        )}
      </span>
      <span className={s.tileAction}>
        <IconButton
          size="sm"
          variant="paper"
          icon={<X size={15} />}
          aria-label={item.error ? `拿掉这张没能放进来的${what}` : `不放这张${what}了`}
          onClick={onCancel}
        />
      </span>
    </li>
  );
}

/** 处理中、没能放进来的那些：一行进度和每张的原因。 */
export function PendingNotes({ pending }: { pending: readonly PendingPhoto[] }) {
  const working = pending.filter((p) => !p.error);
  const failed = pending.filter((p) => p.error);
  const total = working.length;
  const current = working.findIndex((p) => p.stage !== 'queued');
  return (
    <>
      {total > 1 && (
        <p className={s.quiet} aria-live="polite">
          正在处理第 {Math.max(1, current + 1)} 张，共 {total} 张。处理的时候可以接着写字。
        </p>
      )}
      {failed.map((p) => (
        <p key={p.key} className={s.problem} role="alert">
          {p.error}
        </p>
      ))}
    </>
  );
}
