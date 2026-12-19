import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { Link } from 'react-router-dom';
import { formatFuzzyTime } from '@/model/fuzzyDate';
import type { ThenAndNowSide } from '@/model/stories';
import { BlobImage, Chip, ChipGroup } from '@/ui';
import { compareImage } from './placePage';
import type { PhotoYear } from './placePage';
import s from './ThenAndNow.module.css';

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function whenOf(side: ThenAndNowSide): string {
  return side.time ? formatFuzzyTime(side.time) : `${side.year} 年`;
}

function titleOf(side: ThenAndNowSide): string {
  return side.experience.title.trim() || side.visit.title?.trim() || '没有名字的回忆';
}

export interface ThenAndNowProps {
  /** 默认摆哪两张（stories.thenAndNow 的结果）。 */
  initial: { then: ThenAndNowSide; now: ThenAndNowSide };
  /** 有照片的年份；三年以上时可以自己挑哪两年对照。 */
  years: readonly PhotoYear[];
}

/**
 * 那时与现在：两张照片叠在同一个框里，中间一条可以左右拖的分界线——左边是那时，右边是现在。
 * 分界线是一个 slider：方向键一次挪 5%，PageUp / PageDown 一次 20%，Home / End 到两头。
 */
export function ThenAndNow({ initial, years }: ThenAndNowProps) {
  const [thenYear, setThenYear] = useState(initial.then.year);
  const [nowYear, setNowYear] = useState(initial.now.year);
  const [pos, setPos] = useState(50);
  const frame = useRef<HTMLDivElement>(null);
  // 手指按下时先不动：横着划开了才算在拖分界线，竖着划就留给页面滚动。
  const press = useRef<{ x: number; y: number; dragging: boolean } | null>(null);

  const byYear = useMemo(() => new Map(years.map((y) => [y.year, y])), [years]);
  const then = thenYear === initial.then.year ? initial.then : (byYear.get(thenYear)?.first ?? initial.then);
  const now = nowYear === initial.now.year ? initial.now : (byYear.get(nowYear)?.last ?? initial.now);
  const raw = now.media.width / now.media.height;
  const aspect = clamp(Number.isFinite(raw) && raw > 0 ? raw : 4 / 3, 4 / 5, 3 / 2);
  const thenText = whenOf(then);
  const nowText = whenOf(now);

  const follow = (clientX: number) => {
    const rect = frame.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    setPos(clamp(((clientX - rect.left) / rect.width) * 100, 0, 100));
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const mouse = e.pointerType === 'mouse';
    press.current = { x: e.clientX, y: e.clientY, dragging: mouse };
    if (mouse) {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      follow(e.clientX);
    }
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p) return;
    if (!p.dragging) {
      const dx = Math.abs(e.clientX - p.x);
      if (dx < 6 || dx < Math.abs(e.clientY - p.y)) return;
      p.dragging = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    follow(e.clientX);
  };
  const release = () => {
    press.current = null;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -20, PageUp: 20 }[e.key];
    if (step !== undefined) setPos((p) => clamp(p + step, 0, 100));
    else if (e.key === 'Home') setPos(0);
    else if (e.key === 'End') setPos(100);
    else return;
    e.preventDefault();
  };

  return (
    <figure className={s.compare}>
      <div
        ref={frame}
        className={s.frame}
        style={{ aspectRatio: `${Math.round(aspect * 1000) / 1000}` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={release}
        onPointerCancel={release}
      >
        <div className={s.layer}>
          <BlobImage blob={compareImage(then.media)} alt={`${thenText}在这里拍的照片`} placeholder={String(then.year)} />
        </div>
        <div className={s.layer} style={{ clipPath: `inset(0 0 0 ${pos}%)` }}>
          <BlobImage blob={compareImage(now.media)} alt={`${nowText}在这里拍的照片`} placeholder={String(now.year)} />
        </div>
        <span className={s.badge} data-side="then" aria-hidden="true">
          {then.year}
        </span>
        <span className={s.badge} data-side="now" aria-hidden="true">
          {now.year}
        </span>
        <div className={s.divider} style={{ left: `${pos}%` }}>
          <span
            className={s.handle}
            role="slider"
            tabIndex={0}
            aria-label="那时与现在的分界线"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(pos)}
            aria-valuetext={`左边是${thenText}，右边是${nowText}，分界线在 ${Math.round(pos)}%`}
            onKeyDown={onKeyDown}
          />
        </div>
      </div>
      <figcaption className={s.caption}>
        <span className={s.side}>
          <span className={s.sideLabel}>那时</span>
          <Link to={`/e/${then.experience.id}`}>{titleOf(then)}</Link>
          <span className={s.when}>{thenText}</span>
        </span>
        <span className={s.side} data-side="now">
          <span className={s.sideLabel}>现在</span>
          <Link to={`/e/${now.experience.id}`}>{titleOf(now)}</Link>
          <span className={s.when}>{nowText}</span>
        </span>
      </figcaption>
      {years.length > 2 && (
        <div className={s.pick}>
          <ChipGroup aria-label="那时选哪一年" layout="scroll">
            <span className={s.pickLabel} aria-hidden="true">
              那时
            </span>
            {years.map(({ year }) => (
              <Chip key={year} font="ui" selected={year === thenYear} disabled={year >= nowYear} onChange={() => setThenYear(year)}>
                {year}
              </Chip>
            ))}
          </ChipGroup>
          <ChipGroup aria-label="现在选哪一年" layout="scroll">
            <span className={s.pickLabel} aria-hidden="true">
              现在
            </span>
            {years.map(({ year }) => (
              <Chip key={year} font="ui" selected={year === nowYear} disabled={year <= thenYear} onChange={() => setNowYear(year)}>
                {year}
              </Chip>
            ))}
          </ChipGroup>
        </div>
      )}
    </figure>
  );
}
