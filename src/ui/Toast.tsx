import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { cx } from './cx';
import { Portal } from './Portal';
import styles from './Toast.module.css';

export type ToastTone = 'info' | 'success' | 'error';

export interface ToastAction {
  /** 按钮文字，例如「撤销」「再试一次」。 */
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  /** info（默认）、success、error。error 会立即被读屏软件念出，并停留更久。 */
  tone?: ToastTone;
  /** 停留多久（毫秒）。缺省：普通 4 秒，报错或带操作 8 秒。0 = 一直留着，直到被关掉。 */
  duration?: number;
  /** 提示里的一个操作。点了之后提示消失。 */
  action?: ToastAction;
  /** 指定 id：同一个 id 再次出现时替换旧的，而不是叠一条新的（例如「正在保存」→「已保存」）。 */
  id?: string;
}

export interface ToastApi {
  /** 显示一条提示，返回它的 id。 */
  show(message: ReactNode, options?: ToastOptions): string;
  success(message: ReactNode, options?: Omit<ToastOptions, 'tone'>): string;
  /** 报错：写清楚发生了什么、怎么办。 */
  error(message: ReactNode, options?: Omit<ToastOptions, 'tone'>): string;
  dismiss(id: string): void;
  clear(): void;
}

interface ToastItem {
  id: string;
  message: ReactNode;
  tone: ToastTone;
  duration: number;
  action?: ToastAction;
  /** 每次替换 +1，用来重新计时。 */
  version: number;
}

const ToastContext = createContext<ToastApi | null>(null);

/** 取得提示条的接口。必须在 ToastProvider 里面使用。 */
export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast 需要在 <ToastProvider> 里面使用');
  return api;
}

export interface ToastProps {
  tone?: ToastTone;
  children: ReactNode;
  action?: ToastAction;
  /** 传了就显示关闭按钮。 */
  onDismiss?: () => void;
  className?: string;
}

/** 单条提示的外观。通常不直接用它，而是用 useToast()。 */
export function Toast({ tone = 'info', children, action, onDismiss, className }: ToastProps) {
  return (
    <div
      className={cx(styles.toast, styles[tone], className)}
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
      aria-atomic="true"
    >
      {tone === 'success' && <CircleCheck size={18} className={styles.icon} aria-hidden="true" />}
      {tone === 'error' && <CircleAlert size={18} className={styles.icon} aria-hidden="true" />}
      <div className={styles.message}>{children}</div>
      {action && (
        <button type="button" className={styles.action} onClick={action.onClick}>
          {action.label}
        </button>
      )}
      {onDismiss && (
        <button type="button" className={styles.dismiss} aria-label="关掉这条提示" onClick={onDismiss}>
          <X size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function TimedToast({ item, onDismiss }: { item: ToastItem; onDismiss: (id: string) => void }) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused || item.duration <= 0) return;
    const timer = setTimeout(() => onDismiss(item.id), item.duration);
    return () => clearTimeout(timer);
  }, [paused, item.id, item.duration, item.version, onDismiss]);

  const action = item.action;
  return (
    <li
      className={styles.item}
      // 鼠标停在上面或焦点在里面时不计时，留出读完和点按钮的时间。
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <Toast
        tone={item.tone}
        action={
          action && {
            label: action.label,
            onClick: () => {
              action.onClick();
              onDismiss(item.id);
            },
          }
        }
        onDismiss={() => onDismiss(item.id)}
      >
        {item.message}
      </Toast>
    </li>
  );
}

export interface ToastProviderProps {
  children: ReactNode;
  /** 同时最多显示几条（默认 3，更早的会被挤掉）。 */
  max?: number;
}

/** 放在应用最外层。提示条出现在屏幕底部中间。 */
export function ToastProvider({ children, max = 3 }: ToastProviderProps) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);

  const dismiss = useCallback((id: string) => {
    setItems((list) => (list.some((t) => t.id === id) ? list.filter((t) => t.id !== id) : list));
  }, []);

  const api = useMemo<ToastApi>(() => {
    const show = (message: ReactNode, options: ToastOptions = {}): string => {
      seq.current += 1;
      const id = options.id ?? `toast-${seq.current}`;
      const tone = options.tone ?? 'info';
      const item: ToastItem = {
        id,
        message,
        tone,
        duration: options.duration ?? (tone === 'error' || options.action ? 8000 : 4000),
        action: options.action,
        version: seq.current,
      };
      setItems((list) => {
        const without = list.filter((t) => t.id !== id);
        return [...without, item].slice(-Math.max(1, max));
      });
      return id;
    };
    return {
      show,
      success: (message, options) => show(message, { ...options, tone: 'success' }),
      error: (message, options) => show(message, { ...options, tone: 'error' }),
      dismiss,
      clear: () => setItems([]),
    };
  }, [dismiss, max]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <Portal>
        <ol className={styles.region} aria-label="提示" data-overlay-layer="">
          {items.map((item) => (
            <TimedToast key={item.id} item={item} onDismiss={dismiss} />
          ))}
        </ol>
      </Portal>
    </ToastContext.Provider>
  );
}
