import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export interface PortalProps {
  children?: ReactNode;
  /** 挂到哪里；缺省是 document.body。 */
  container?: Element | null;
}

/** 把内容渲染到 body 末尾，避免被父级的 overflow / transform 裁掉。 */
export function Portal({ children, container }: PortalProps) {
  if (typeof document === 'undefined') return null;
  return createPortal(children, container ?? document.body);
}
