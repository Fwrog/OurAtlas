import { useId, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Feather, X } from 'lucide-react';
import { formatFuzzyTime } from '@/model/fuzzyDate';
import { Button, IconButton, Postcard, PostcardImage, Postmark, Sheet, cx, useEscapeLayer, useFocusScope } from '@/ui';
import type { PostcardData, PostcardEntry } from './postcardData';
import s from './Postcard.module.css';

/** 明信片上最多列几段回忆；更早的去地方页看。 */
const SHOWN_ENTRIES = 5;
/** 左右滑多远算翻一张。 */
const SWIPE = 40;

/** 邮戳印哪一次：时间知道的最近一次，都不知道就是最后记下的那次。 */
function stampEntry(entries: readonly PostcardEntry[]): PostcardEntry | undefined {
  for (let i = entries.length - 1; i >= 0; i--) if (entries[i]!.time) return entries[i];
  return entries.at(-1);
}

/** 封面：多段回忆的可以左右翻（按钮、←/→、左右滑）。 */
function Covers({ data }: { data: PostcardData }) {
  const [index, setIndex] = useState(0);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const total = data.covers.length;
  const cover = data.covers[Math.min(index, total - 1)];
  if (!cover) return null;
  const go = (step: number) => setIndex((i) => (i + step + total) % total);
  const onKeyDown = (e: KeyboardEvent) => {
    if (total < 2 || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    go(e.key === 'ArrowLeft' ? -1 : 1);
  };
  const onPointerDown = (e: PointerEvent) => {
    if (total > 1 && e.isPrimary) start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const onPointerUp = (e: PointerEvent) => {
    const from = start.current;
    start.current = null;
    if (!from || from.id !== e.pointerId) return;
    const dx = e.clientX - from.x;
    if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(e.clientY - from.y)) go(dx < 0 ? 1 : -1);
  };
  return (
    <div className={s.cover} onKeyDown={onKeyDown} onPointerDown={onPointerDown} onPointerUp={onPointerUp}
      onPointerCancel={() => (start.current = null)}>
      <PostcardImage photo={cover.variants.thumb} width={cover.width} height={cover.height}
        alt={cover.caption?.trim() || `在${data.place.name}拍的照片`} minAspect={1.6} maxAspect={1.6} lazy={false} />
      {total > 1 && (
        <div className={s.flip}>
          <IconButton variant="paper" size="sm" icon={<ChevronLeft size={18} />} aria-label="上一张封面" onClick={() => go(-1)} />
          <span className={s.count} aria-live="polite">{index + 1} / {total}</span>
          <IconButton variant="paper" size="sm" icon={<ChevronRight size={18} />} aria-label="下一张封面" onClick={() => go(1)} />
        </div>
      )}
    </div>
  );
}

/** 各次到访（小邮戳 + 时间 + 一句标题）、还没实现的心愿、去地方页和在这里写一段。 */
function Contents({ data }: { data: PostcardData }) {
  const { place, entries, wishes } = data;
  const shown = entries.slice(-SHOWN_ENTRIES);
  const earlier = entries.length - shown.length;
  return (
    <div className={s.contents}>
      {shown.length > 0 && (
        <ol className={s.entries} role="list" aria-label={`在${place.name}的回忆`}>
          {shown.map(({ experience, time, title, moment }) => (
            <li key={experience.id}>
              <Link to={`/e/${experience.id}`} className={s.entry}>
                <Postmark size={36} date={time?.start ?? time?.end} decorative
                  variant={moment ? 'commemorative' : 'visit'} label={moment?.label} />
                <span className={s.entryText}>
                  <span className={s.entryTime}>{formatFuzzyTime(time)}</span>
                  <span className={cx(s.entryTitle, !title && s.untitled)}>{title || '没有名字的回忆'}</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
      {earlier > 0 && <p className={s.earlier}>更早还有 {earlier} 段，在这个地方的页面里。</p>}
      {wishes.map((wish) => (
        <div key={wish.id} className={s.wish}>
          <p className={s.wishTitle}>
            <span className={s.wishMark} aria-hidden="true">愿</span>
            <span className="visually-hidden">心愿：</span>
            {wish.title}
          </p>
          {wish.note?.trim() && <p className={s.wishNote}>{wish.note}</p>}
          <Button size="sm" href={`#/new?wish=${encodeURIComponent(wish.id)}&place=${encodeURIComponent(place.id)}`}>
            实现了，写下来
          </Button>
        </div>
      ))}
      <div className={s.actions}>
        {entries.length > 0 || wishes.length > 0
          ? <Button variant="text" href={`#/p/${place.id}`}>{entries.length ? '这个地方的全部回忆' : '看看这个地方'}</Button>
          : <span />}
        {(entries.length > 0 || !wishes.length) && (
          <Button href={`#/new?place=${encodeURIComponent(place.id)}`} iconStart={<Feather size={16} />}>
            {entries.length ? '在这里再记一笔' : '在这里记下第一段'}
          </Button>
        )}
      </div>
    </div>
  );
}

function StampFor({ data, size }: { data: PostcardData; size: number }) {
  const entry = stampEntry(data.entries);
  if (!entry) return data.wishes.length ? <Postmark size={size} variant="wish" decorative /> : null;
  return <Postmark size={size} date={entry.time?.start ?? entry.time?.end} decorative
    variant={entry.moment ? 'commemorative' : 'visit'} label={entry.moment?.label ?? data.place.name} />;
}

/**
 * 桌面：锚在邮票旁边的一张明信片（MapCanvas 负责摆放和跟随地图）。打开时焦点移进来，
 * Esc 或 × 收起，焦点回到那枚邮票。
 */
export function FloatingPostcard({ data, onClose }: { data: PostcardData; onClose: () => void }) {
  const root = useRef<HTMLElement | null>(null);
  const titleId = useId();
  useEscapeLayer(true, onClose);
  useFocusScope(root, true, { trap: false });
  return (
    <section ref={root} tabIndex={-1} className={s.float} aria-labelledby={titleId}>
      <Postcard id={data.place.id} as="div" photo={data.covers.length ? <Covers data={data} /> : undefined}
        postmark={<StampFor data={data} size={56} />}>
        <h2 id={titleId} className={s.name}>{data.place.name}</h2>
        {data.area && <p className={s.area}>{data.area}</p>}
        <Contents data={data} />
      </Postcard>
      <IconButton className={s.close} variant="paper" size="sm" icon={<X size={18} />} aria-label="收起明信片" onClick={onClose} />
    </section>
  );
}

/**
 * 手机：从底部升起的半张明信片（44dvh），下滑收起；往上拉到全开就进入这个地方的页面。
 */
export function SheetPostcard({ data, onClose, onExpand }: { data: PostcardData; onClose: () => void; onExpand: () => void }) {
  return (
    <Sheet open title={data.place.name} titleLevel={2} subtitle={data.area} mobileSize="half" onClose={onClose}
      closeLabel="收起明信片" onMobileSizeChange={(size) => size === 'full' && onExpand()} className={s.sheet}>
      {data.covers.length > 0 && (
        <div className={s.sheetCover}>
          <Covers data={data} />
          <span className={s.sheetStamp}><StampFor data={data} size={48} /></span>
        </div>
      )}
      <Contents data={data} />
    </Sheet>
  );
}
