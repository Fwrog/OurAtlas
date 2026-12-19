import { useRef } from 'react';
import type { ReactNode } from 'react';
import { Button } from './Button';
import { cx } from './cx';
import { Dialog } from './Dialog';
import buttonStyles from './Button.module.css';

export interface ConfirmDialogProps {
  open: boolean;
  /** 标题用问句说清楚要做什么，例如「删掉这段回忆？」。 */
  title: ReactNode;
  /** 说明后果：会发生什么、能不能恢复。 */
  description?: ReactNode;
  /** 额外内容（例如列出会一起删掉的照片数）。 */
  children?: ReactNode;
  /** 确认按钮的文字：写清楚动作，例如「删掉」「撤销分享」。不要写「确定」。 */
  confirmLabel: string;
  /** 取消按钮的文字（默认「先不了」）。 */
  cancelLabel?: string;
  /** 收不回来的操作：确认按钮用危险色，焦点默认落在取消上。 */
  danger?: boolean;
  /** 确认之后正在执行：按钮显示转圈，期间不能关闭。 */
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** 二次确认。危险操作默认把焦点放在「取消」上，按回车不会误删。 */
export function ConfirmDialog({
  open,
  title,
  description,
  children,
  confirmLabel,
  cancelLabel = '先不了',
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  const close = () => {
    if (!busy) onCancel();
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title={title}
      description={description}
      size="sm"
      role="alertdialog"
      hideCloseButton
      closeOnBackdrop={!danger}
      initialFocus={danger ? cancelRef : confirmRef}
      footer={
        <>
          <Button ref={cancelRef} variant="ghost" onClick={close} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button
            ref={confirmRef}
            variant={danger ? 'danger' : 'primary'}
            className={cx(danger && buttonStyles.solid)}
            loading={busy}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}
