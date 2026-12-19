import { useId, useRef } from 'react';
import type { MouseEvent, ReactNode, RefObject } from 'react';
import { X } from 'lucide-react';
import { cx } from './cx';
import { IconButton } from './IconButton';
import { Portal } from './Portal';
import { useEscapeLayer, useFocusScope, useScrollLock } from './overlay';
import styles from './Dialog.module.css';

export interface DialogProps {
  open: boolean;
  /** 关闭请求：点右上角的关闭、按 Esc、点遮罩都会调用它。由调用方把 open 置为 false。 */
  onClose: () => void;
  /** 标题：一句话说清楚这个对话框是做什么的。 */
  title: ReactNode;
  /** 标题下面的补充说明。 */
  description?: ReactNode;
  children?: ReactNode;
  /** 底部的操作按钮。主要操作放在最右边。 */
  footer?: ReactNode;
  /** 宽度：sm 380px、md 480px（默认）、lg 640px。手机上总是贴底、占满宽度。 */
  size?: 'sm' | 'md' | 'lg';
  /** 点遮罩是否关闭（默认 true）。填了一半的表单建议设为 false。 */
  closeOnBackdrop?: boolean;
  /** 按 Esc 是否关闭（默认 true）。 */
  closeOnEscape?: boolean;
  /** 不显示右上角的关闭按钮（此时 footer 里必须有能关闭的按钮）。 */
  hideCloseButton?: boolean;
  /** 打开时把焦点放在哪个元素上；缺省是带 data-autofocus 的元素，否则是对话框本身。 */
  initialFocus?: RefObject<HTMLElement | null>;
  /** 需要立即回应的确认（删除、撤销）用 alertdialog。 */
  role?: 'dialog' | 'alertdialog';
  className?: string;
}

/**
 * 模态对话框。打开时焦点移入并圈在里面，关闭后还给原来的元素；后面的页面不可滚动。
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  closeOnBackdrop = true,
  closeOnEscape = true,
  hideCloseButton = false,
  initialFocus,
  role = 'dialog',
  className,
}: DialogProps) {
  const auto = useId();
  const titleId = `${auto}-title`;
  const descId = `${auto}-desc`;
  const panel = useRef<HTMLDivElement | null>(null);
  // 只有按下和松开都落在遮罩上才算「点了遮罩」，避免在对话框里拖选文字时误关。
  const pressedOnBackdrop = useRef(false);

  useEscapeLayer(open, closeOnEscape ? onClose : undefined);
  useFocusScope(panel, open, { trap: true, initialFocus });
  useScrollLock(open);

  if (!open) return null;

  const hasDesc = description != null && description !== false;

  return (
    <Portal>
      <div
        className={styles.overlay}
        data-overlay-layer=""
        onMouseDown={(e: MouseEvent) => {
          pressedOnBackdrop.current = e.target === e.currentTarget;
        }}
        onClick={(e: MouseEvent) => {
          const hit = pressedOnBackdrop.current && e.target === e.currentTarget;
          pressedOnBackdrop.current = false;
          if (hit && closeOnBackdrop) onClose();
        }}
      >
        <div
          ref={panel}
          role={role}
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={hasDesc ? descId : undefined}
          tabIndex={-1}
          className={cx(styles.dialog, styles[size], className)}
        >
          <header className={styles.header}>
            <h2 id={titleId} className={styles.title}>
              {title}
            </h2>
            {!hideCloseButton && (
              <IconButton
                aria-label="关闭"
                icon={<X size={18} />}
                size="sm"
                className={styles.close}
                onClick={onClose}
              />
            )}
          </header>
          {(hasDesc || (children != null && children !== false)) && (
            <div className={styles.body}>
              {hasDesc && (
                <p id={descId} className={styles.description}>
                  {description}
                </p>
              )}
              {children}
            </div>
          )}
          {footer != null && footer !== false && <footer className={styles.footer}>{footer}</footer>}
        </div>
      </div>
    </Portal>
  );
}
