import { useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { IconButton, StoryCard, useReducedMotion, VisuallyHidden } from '@/ui';
import type { StoryCardData } from '@/ui';
import s from './YearPile.module.css';

/** 横向划过多远算「翻一张」。 */
const SWIPE_PX = 48;

export interface YearPileProps {
  /** 「2019 年」或「时间待补」。 */
  label: string;
  hint?: string;
  cards: (StoryCardData & { href: string })[];
}

/**
 * 一年的一叠明信片：最上面一张，后面露出还没翻到的纸边。两侧的按钮翻页；手机上也可以左右划。
 * 翻页的动画只在人点了或划了之后播放。
 */
export function YearPile({ label, hint, cards }: YearPileProps) {
  const reduced = useReducedMotion();
  const [at, setAt] = useState(0);
  const [moved, setMoved] = useState<'next' | 'prev'>();
  const start = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const total = cards.length;
  const i = Math.min(at, Math.max(0, total - 1));
  const card = cards[i];
  if (!card) return null;
  const behind = Math.min(total - 1 - i, 2);

  const go = (to: number) => {
    if (to < 0 || to >= total || to === i) return;
    setMoved(to > i ? 'next' : 'prev');
    setAt(to);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (total < 2 || e.pointerType === 'mouse') return;
    start.current = { x: e.clientX, y: e.clientY };
    swiped.current = false;
  };
  const onPointerUp = (e: PointerEvent) => {
    const from = start.current;
    start.current = null;
    if (!from) return;
    const dx = e.clientX - from.x;
    const dy = e.clientY - from.y;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5) {
      swiped.current = true;
      go(dx < 0 ? i + 1 : i - 1);
    }
  };

  return (
    <div className={s.year}>
      <div className={s.head}>
        <h2 className={s.title}>
          {label}
        </h2>
        {total > 1 && <span className={s.count}>来过 {total} 次</span>}
      </div>
      {hint && <p className={s.hint}>{hint}</p>}
      <div
        className={s.pile}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          start.current = null;
        }}
        onClickCapture={(e) => {
          // 划完松手时不要顺手打开那张明信片。
          if (!swiped.current) return;
          swiped.current = false;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {Array.from({ length: behind }, (_, k) => (
          <span key={k} className={s.edge} data-edge={k + 1} aria-hidden="true" />
        ))}
        <div key={card.id} className={s.top} data-enter={!reduced ? moved : undefined}>
          <StoryCard {...card} />
        </div>
      </div>
      {total > 1 && (
        <div className={s.nav}>
          <IconButton
            aria-label="上一张"
            variant="secondary"
            icon={<ChevronLeft size={20} />}
            disabled={i === 0}
            onClick={() => go(i - 1)}
          />
          <span className={s.position} aria-live="polite">
            <span aria-hidden="true">
              {i + 1} / {total}
            </span>
            <VisuallyHidden>
              {label}，第 {i + 1} 张，共 {total} 张
            </VisuallyHidden>
          </span>
          <IconButton
            aria-label="下一张"
            variant="secondary"
            icon={<ChevronRight size={20} />}
            disabled={i === total - 1}
            onClick={() => go(i + 1)}
          />
        </div>
      )}
    </div>
  );
}
