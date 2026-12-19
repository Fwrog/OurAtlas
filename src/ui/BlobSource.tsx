import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { BlobRef } from '@/model/types';

/** 照片组件只需要知道「是哪个文件、什么类型」。库里的 BlobRef 与分享包里的媒体都满足它。 */
export interface BlobLike {
  id: string;
  mime: string;
}

export interface BlobSource {
  /** 解密并返回 object URL。调用方不要 revoke：缓存与回收由提供方负责。 */
  getUrl(ref: BlobLike): Promise<string>;
}

/**
 * 缺省的来源：已解锁的加密库（state store 的 getBlobUrl）。
 * 按需加载 store，照片组件本身不依赖全局状态；分享页用 BlobSourceProvider 换成自己的来源。
 */
const vaultSource: BlobSource = {
  getUrl: (ref) =>
    import('@/state/store').then(({ useAppStore }) =>
      // 解密只按 id 取文件、按 mime 生成 URL，size 不参与。
      useAppStore.getState().getBlobUrl({ size: 0, ...ref } satisfies BlobRef),
    ),
};

const BlobSourceContext = createContext<BlobSource>(vaultSource);

export interface BlobSourceProviderProps {
  /** 例如分享页：`{ getUrl: ref => opened.getUrl(ref.id, ref.mime) }`。请用 useMemo 保持引用稳定。 */
  value: BlobSource;
  children?: ReactNode;
}

/** 给里面的照片组件换一个解密来源。 */
export function BlobSourceProvider({ value, children }: BlobSourceProviderProps) {
  return <BlobSourceContext.Provider value={value}>{children}</BlobSourceContext.Provider>;
}

/** 当前的解密来源（预取相邻照片时用）。 */
export function useBlobSource(): BlobSource {
  return useContext(BlobSourceContext);
}

export interface BlobUrlState {
  url?: string;
  /** 解不开或读不到时的说明（来自提供方，已经是给人看的话）。 */
  error?: string;
  /**
   * 再取一次 URL。给 <img onError> 用：提供方可能已经回收了旧的 object URL。
   * 同一个 URL 只重取一次，避免坏文件反复请求。
   */
  retry: () => void;
}

/**
 * 解密一个文件，得到可以放进 <img>/<video> 的 URL。ref 缺省时什么也不做（用来实现懒加载）。
 */
export function useBlobUrl(ref?: BlobLike | null): BlobUrlState {
  const source = useBlobSource();
  const id = ref?.id;
  const mime = ref?.mime;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; url?: string; error?: string }>();
  const retried = useRef(new Set<string>());

  useEffect(() => {
    if (!id || !mime) return;
    let live = true;
    const key = `${id}|${attempt}`;
    source.getUrl({ id, mime }).then(
      (url) => {
        if (live) setResult({ key, url });
      },
      (error: unknown) => {
        if (live) setResult({ key, error: error instanceof Error ? error.message : '这张照片暂时打不开，稍后再试。' });
      },
    );
    return () => {
      live = false;
    };
  }, [id, mime, attempt, source]);

  const retry = useCallback(() => {
    const url = result?.url;
    if (!url || retried.current.has(url)) return;
    retried.current.add(url);
    setAttempt((n) => n + 1);
  }, [result?.url]);

  return useMemo(() => {
    // 换了文件以后，旧结果作废；重取期间继续显示旧 URL，不闪一下占位。
    const current = result && id && result.key.startsWith(`${id}|`) ? result : undefined;
    return { url: current?.url, error: current?.error, retry };
  }, [result, id, retry]);
}
