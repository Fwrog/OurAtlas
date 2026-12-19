import { cx } from '@/ui';
import s from './Access.module.css';

/**
 * 等待时的小信封：封舌一开一合，旁边一句「正在拆信」。代替转圈；减少动态效果时静止。
 * 它是等待提示，不是装饰，所以只在真的在等（读库、算口令）时出现。
 */
export function Sealing({ label, className }: { label: string; className?: string }) {
  return (
    <span className={cx(s.sealing, className)} role="status">
      <svg viewBox="0 0 40 28" width="30" height="21" aria-hidden="true" focusable="false">
        <rect x="1" y="5" width="38" height="22" rx="1" fill="var(--card)" stroke="currentColor" strokeWidth="1.4" />
        <path d="M1 26 16 15m23 11L24 15" fill="none" stroke="currentColor" strokeWidth="1.1" opacity=".6" />
        <path className={s.sealingFlap} d="M1 6 20 18 39 6" fill="var(--card)" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
      <span>{label}</span>
    </span>
  );
}
