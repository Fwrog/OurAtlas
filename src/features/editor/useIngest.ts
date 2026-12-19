/**
 * 放进来的照片一张一张处理（ingestFile 在模块里排队），处理好就加密暂存（prepareMedia），交给页面放进草稿。
 * 处理中的只在内存里：草稿里只放处理好的照片的 BlobRef。
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ingestFile, type IngestStage } from '@/media';
import { newId } from '@/model/ops';
import type { AppState } from '@/state/types';
import { prepareMedia } from '@/vault/media';
import type { DraftPhoto } from './draft';

export interface PendingPhoto {
  key: string;
  video: boolean;
  stage: IngestStage;
  /** 0–1 的粗略进度。 */
  fraction: number;
  /** 没能放进来的原因（已经是给人看的话）。 */
  error?: string;
  /** 放进哪里（修改时是哪一站），原样交回给 onReady。 */
  tag?: string;
}

export interface IngestOptions {
  keepOriginal: boolean;
  putBlob: AppState['putBlob'];
  discardBlobs: AppState['discardBlobs'];
  onReady: (photo: DraftPhoto, tag?: string) => void;
  onWarnings?: (warnings: string[]) => void;
}

/** 照片还是视频：只用来选占位的说法，真正的判断在 ingestFile 里。 */
export function looksLikeVideo(file: Pick<File, 'type' | 'name'>): boolean {
  return file.type.startsWith('video/') || /\.(mp4|mov|m4v)$/i.test(file.name);
}

/** 拖进来或粘贴的东西里只留照片和视频。 */
export function mediaFiles(list: FileList | readonly File[] | null | undefined): File[] {
  return Array.from(list ?? []).filter(
    (f) => f.type.startsWith('image/') || looksLikeVideo(f) || /\.(heic|heif|jpe?g|png|webp|gif|avif)$/i.test(f.name),
  );
}

export function useIngest(opts: IngestOptions) {
  const [pending, setPending] = useState<PendingPhoto[]>([]);
  const latest = useRef(opts);
  useLayoutEffect(() => {
    latest.current = opts;
  });
  const controllers = useRef(new Map<string, AbortController>());

  // 离开页面时停下排队中的：还没处理的照片不会被暂存。
  useEffect(() => {
    const all = controllers.current;
    return () => {
      for (const c of all.values()) c.abort();
      all.clear();
    };
  }, []);

  const patch = useCallback((key: string, p: Partial<PendingPhoto>) => {
    setPending((list) => list.map((x) => (x.key === key ? { ...x, ...p } : x)));
  }, []);
  const drop = useCallback((key: string) => setPending((list) => list.filter((x) => x.key !== key)), []);

  const add = useCallback(
    (files: readonly File[], tag?: string) => {
      for (const file of files) {
        const key = newId();
        const controller = new AbortController();
        controllers.current.set(key, controller);
        const item: PendingPhoto = { key, video: looksLikeVideo(file), stage: 'queued', fraction: 0 };
        if (tag !== undefined) item.tag = tag;
        setPending((list) => [...list, item]);
        void (async () => {
          try {
            const ingested = await ingestFile(file, {
              keepOriginal: latest.current.keepOriginal,
              signal: controller.signal,
              onProgress: (p) => patch(key, { stage: p.stage, fraction: p.fraction }),
            });
            const media = await prepareMedia(ingested, latest.current.putBlob);
            if (controller.signal.aborted) {
              void latest.current.discardBlobs(Object.values(media.variants)).catch(() => undefined);
              return;
            }
            const photo: DraftPhoto = { key, media };
            if (ingested.fileNameHint) photo.hint = ingested.fileNameHint;
            if (ingested.warnings.length) {
              photo.warnings = ingested.warnings;
              latest.current.onWarnings?.(ingested.warnings);
            }
            latest.current.onReady(photo, tag);
            drop(key);
          } catch (error) {
            if (controller.signal.aborted || (error as Error)?.name === 'AbortError') {
              drop(key);
              return;
            }
            const message = error instanceof Error && error.message ? error.message : '这一张没能放进来。换一张试试。';
            patch(key, { error: message });
          } finally {
            controllers.current.delete(key);
          }
        })();
      }
    },
    [drop, patch],
  );

  /** 取消排队或处理中的一张；对没能放进来的那张，就是把它拿掉。 */
  const cancel = useCallback(
    (key: string) => {
      controllers.current.get(key)?.abort();
      controllers.current.delete(key);
      drop(key);
    },
    [drop],
  );

  return { pending, add, cancel };
}
