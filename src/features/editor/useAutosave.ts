/**
 * 草稿自动保存：内容变了约半秒后加密存进这台设备；切到别的 App、关掉页面、离开这一页时立刻存一次。
 * 内容清空了就删掉草稿。收好（写进库）以后调用 stop()，之后不再保存，免得把刚清掉的草稿又存回来。
 */
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

export const DRAFT_DEBOUNCE_MS = 500;

export interface AutosaveOptions<T> {
  draftKey: string;
  value: T;
  /** false 时不保存（例如还没决定要不要接着写上次的草稿）。 */
  enabled: boolean;
  /** 没有内容：删掉草稿而不是保存。 */
  empty: boolean;
  save: (key: string, value: T) => Promise<void>;
  clear: (key: string) => Promise<void>;
  onError?: (error: Error) => void;
}

export function useAutosave<T>(opts: AutosaveOptions<T>) {
  const latest = useRef(opts);
  useLayoutEffect(() => {
    latest.current = opts;
  });
  const state = useRef({ last: '', stored: false, stopped: false, timer: undefined as ReturnType<typeof setTimeout> | undefined });

  const flush = useCallback(async (): Promise<void> => {
    const s = state.current;
    if (s.timer) clearTimeout(s.timer);
    s.timer = undefined;
    const { draftKey, value, enabled, empty, save, clear, onError } = latest.current;
    if (!enabled || s.stopped) return;
    const json = empty ? '' : JSON.stringify(value);
    if (json === s.last) return;
    s.last = json;
    try {
      if (empty) {
        if (s.stored) await clear(draftKey);
        s.stored = false;
      } else {
        await save(draftKey, value);
        s.stored = true;
      }
    } catch (error) {
      // 下次内容变化时再试。
      s.last = '\u0000';
      onError?.(error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }, []);

  const quietFlush = useCallback(() => {
    flush().catch(() => undefined);
  }, [flush]);

  // 内容变化后去抖保存。
  const json = opts.enabled ? (opts.empty ? '' : JSON.stringify(opts.value)) : null;
  useEffect(() => {
    const s = state.current;
    if (json === null || s.stopped || json === s.last) return;
    s.timer = setTimeout(quietFlush, DRAFT_DEBOUNCE_MS);
    return () => {
      if (s.timer) clearTimeout(s.timer);
      s.timer = undefined;
    };
  }, [json, quietFlush]);

  // 页面被收到后台（手机切去相册）或关掉时立刻存；离开这一页时也存。
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') quietFlush();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', quietFlush);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', quietFlush);
      quietFlush();
    };
  }, [quietFlush]);

  /** 已经和设备上的草稿一致（刚读出来接着写的那份），不用再存。 */
  const markStored = useCallback((value: T) => {
    state.current.last = JSON.stringify(value);
    state.current.stored = true;
  }, []);

  /** 写进库以后：不再保存。 */
  const stop = useCallback(() => {
    const s = state.current;
    s.stopped = true;
    if (s.timer) clearTimeout(s.timer);
    s.timer = undefined;
  }, []);

  return { flush, markStored, stop };
}
