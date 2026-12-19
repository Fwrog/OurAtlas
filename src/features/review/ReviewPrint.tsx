/**
 * 打印成小册子：每张明信片排成一页 A5，留几行手写横线。
 * 只在人点了「打印成小册子」之后挂上：先把要印的照片解密好，全部到了（或等太久）才叫出打印，
 * 印完（afterprint）由页面卸掉它。@page 写在这里而不是样式表里，免得别的页面打印时也变成 A5。
 */
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { formatFuzzyTime } from '@/model/fuzzyDate';
import type { Media, Person, PersonId, Voice } from '@/model/types';
import { cx, useBlobUrl, type BlobLike } from '@/ui';
import { stillOf, type FirstPlaceStamp, type ReviewCardData } from './reviewBook';
import s from './Review.module.css';

/** 照片迟迟解不开时最多等多久就先印（缺的那张留白）。 */
export const PRINT_WAIT_MS = 20_000;
/** 只在小册子挂着的时候生效的纸张设置。 */
export const PRINT_PAGE_RULE = '@page { size: A5 portrait; margin: 12mm 11mm 14mm; }';
const WRITING_LINES = 6;

export interface ReviewPrintProps {
  year: number;
  byline: string;
  cover?: Media;
  cards: readonly ReviewCardData[];
  stamps: readonly FirstPlaceStamp[];
  voices: readonly Voice[];
  people: Record<PersonId, Person>;
  /** 照片都准备好了：页面在这里叫出打印。只调用一次。 */
  onReady: () => void;
}

function Lines({ count = WRITING_LINES }: { count?: number }) {
  return (
    <div className={s.printLines} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} />
      ))}
    </div>
  );
}

function PrintPhoto({ blob, alt, onSettled }: { blob: BlobLike; alt: string; onSettled: (id: string) => void }) {
  const { url, error } = useBlobUrl(blob);
  useEffect(() => {
    if (error) onSettled(blob.id);
  }, [error, blob.id, onSettled]);
  if (!url) return null;
  return <img className={s.printPhoto} src={url} alt={alt} onLoad={() => onSettled(blob.id)} onError={() => onSettled(blob.id)} />;
}

export function ReviewPrint({ year, byline, cover, cards, stamps, voices, people, onReady }: ReviewPrintProps) {
  const fired = useRef(false);
  const settled = useRef(new Set<string>());
  const ready = useRef(onReady);
  ready.current = onReady;

  const photos = new Set<string>();
  if (cover) photos.add(stillOf(cover, true).id);
  for (const card of cards) if (card.photo) photos.add(stillOf(card.photo, true).id);
  const total = photos.size;

  const fire = useCallback(() => {
    if (fired.current) return;
    fired.current = true;
    // 等最后一张图排好版再叫出打印。
    requestAnimationFrame(() => setTimeout(() => ready.current(), 60));
  }, []);
  const onSettled = useCallback(
    (id: string) => {
      settled.current.add(id);
      if (settled.current.size >= total) fire();
    },
    [total, fire],
  );

  useLayoutEffect(() => {
    document.documentElement.setAttribute('data-print-book', '');
    return () => document.documentElement.removeAttribute('data-print-book');
  }, []);

  useEffect(() => {
    if (total === 0) fire();
    const timer = setTimeout(fire, PRINT_WAIT_MS);
    return () => clearTimeout(timer);
  }, [total, fire]);

  const mine = (id: PersonId) => voices.find((v) => v.author === id);

  return createPortal(
    <div className={s.printBook} data-print-book="" aria-hidden="true">
      <style>{PRINT_PAGE_RULE}</style>
      <section className={cx(s.printPage, s.printCover)}>
        <span className={s.printYear}>{year}</span>
        <p className={s.printByline}>{byline}</p>
        {cover && <PrintPhoto blob={stillOf(cover, true)} alt={cover.caption ?? ''} onSettled={onSettled} />}
      </section>
      {cards.map((card) => {
        const line = card.note ?? card.voice?.text;
        const author = card.voice && !card.note ? people[card.voice.author] : undefined;
        return (
          <section key={card.key} className={s.printPage}>
            {card.photo && <PrintPhoto blob={stillOf(card.photo, true)} alt={card.photo.caption ?? ''} onSettled={onSettled} />}
            <h2 className={s.printTitle}>{card.title.trim() || '没有名字的回忆'}</h2>
            <p className={s.printMeta}>
              {[card.places.map((p) => p.name).join('、'), formatFuzzyTime(card.time)].filter(Boolean).join('　')}
            </p>
            {line && <p className={s.printText}>{author ? `${line}　${author.name}` : line}</p>}
            <Lines />
          </section>
        );
      })}
      {stamps.length > 0 && (
        <section className={s.printPage}>
          <h2 className={s.printTitle}>{year} 年第一次去的地方</h2>
          <ul className={s.printList}>
            {stamps.map((stamp) => (
              <li key={stamp.place.id}>
                {stamp.place.name}
                {stamp.time && <span className={s.printMeta}>　{formatFuzzyTime(stamp.time, { short: true })}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className={s.printPage}>
        <h2 className={s.printTitle}>写给 {year} 年的话</h2>
        {(['a', 'b'] as const).map((id) => {
          const voice = mine(id);
          return (
            <div key={id}>
              <p className={s.printText}>{voice ? voice.text : ''}</p>
              <p className={s.printMeta}>{people[id].name}</p>
              {!voice && <Lines count={4} />}
            </div>
          );
        })}
      </section>
    </div>,
    document.body,
  );
}
