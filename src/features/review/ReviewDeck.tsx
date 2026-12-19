/**
 * 阅读：一叠寄给自己的明信片。封面、挑进来的每个瞬间、今年第一次去的地方、写给这一年的话。
 * 横向 scroll-snap；←/→、底下的按钮和「3 / 12」都能翻。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useAtlas } from '@/app/atlas';
import { upsertVoice } from '@/model/ops';
import type { ReviewView } from '@/model/stories';
import type { Media, Person, PersonId, Voice } from '@/model/types';
import {
  Button,
  FuzzyTimeText,
  IconButton,
  PHONE_QUERY,
  Postcard,
  PostcardImage,
  Postmark,
  StampMarker,
  Stockbook,
  StockbookSlot,
  VisuallyHidden,
  VoiceAwaiting,
  VoiceBlock,
  VoiceEditor,
  personInk,
  useMediaQuery,
  useReducedMotion,
  useToast,
} from '@/ui';
import { stillOf, type FirstPlaceStamp, type ReviewCardData } from './reviewBook';
import s from './Review.module.css';

/** 这次打开页面以来已经「摆开」过的年份：同一会话只播一次。 */
const dealt = new Set<number>();
/** 我写的话停笔多久后收进库里。 */
const VOICE_SAVE_MS = 700;
/** 圆点超过这么多就只留「3 / 12」。 */
const MAX_DOTS = 14;

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || !!target.closest('[role="menu"], [role="dialog"]'))
  );
}

function placeLine(card: ReviewCardData): string {
  const names = card.places.map((p) => p.name);
  if (names.length <= 3) return names.join('、');
  return `${names.slice(0, 3).join('、')}等 ${names.length} 处`;
}

function PickCard({ card, phone, people }: { card: ReviewCardData; phone: boolean; people: Record<PersonId, Person> }) {
  const title = card.title.trim();
  const photo = card.photo;
  const where = placeLine(card);
  const author = card.voice ? people[card.voice.author] : undefined;
  const date = card.time?.start ?? card.time?.end;
  return (
    <Postcard
      id={card.key}
      photo={
        photo && (
          <PostcardImage
            photo={stillOf(photo, true)}
            width={photo.width}
            height={photo.height}
            alt={photo.caption?.trim() || (title ? `「${title}」的照片` : '这段回忆的照片')}
            minAspect={phone ? 1 : 5 / 4}
          />
        )
      }
      postmark={
        card.moment ? (
          <Postmark date={date} variant="commemorative" label={card.moment.label} size={phone ? 60 : 72} />
        ) : (
          <Postmark date={date} label={card.kind === 'place' ? card.title : undefined} size={phone ? 48 : 56} />
        )
      }
    >
      <h2 className={s.cardTitle}>{title || <span className={s.untitled}>没有名字的回忆</span>}</h2>
      {card.kind === 'experience' && where && <span className={s.where}>{where}</span>}
      <span className={s.when}>
        <FuzzyTimeText time={card.time} />
        {card.again && '，这一年不止来过一次'}
      </span>
      {card.note && <p className={s.line}>{card.note}</p>}
      {!card.note && card.voice && author && (
        <p className={s.line} data-person={author.id} style={{ color: personInk(author) }}>
          {card.voice.text}
          <span className={s.signed}>　{author.name}</span>
        </p>
      )}
      <Button variant="text" size="sm" href={`#${card.to}`} className={s.more}>
        {card.kind === 'place' ? '看看这个地方' : '翻开这段回忆'}
      </Button>
    </Postcard>
  );
}

function FirstPlaces({ year, stamps }: { year: number; stamps: readonly FirstPlaceStamp[] }) {
  return (
    <section className={s.letter} aria-labelledby={`first-${year}`}>
      <h2 id={`first-${year}`} className={s.letterTitle}>
        今年第一次去的地方
      </h2>
      <Stockbook aria-label={`${year} 年第一次去的地方`}>
        {stamps.map(({ place, time, photo }) => (
          <StockbookSlot
            key={place.id}
            stamp={
              <StampMarker
                size="card"
                label={place.name}
                photo={photo ? stillOf(photo, false) : null}
                date={time?.start ?? time?.end}
                href={`#/p/${place.id}`}
              />
            }
            caption={place.name}
            date={<FuzzyTimeText time={time} short />}
          />
        ))}
      </Stockbook>
    </section>
  );
}

/** 写给这一年的话：我的直接在信纸上写，停笔一会儿就收进库里；对方没写时留着位置。 */
function YearVoices({ year, reviewId, voices }: { year: number; reviewId: string; voices: readonly Voice[] }) {
  const { index, me, mutate } = useAtlas();
  const toast = useToast();
  const people = index.couple.people;
  const mine = voices.find((v) => v.author === me);
  const [text, setText] = useState(mine?.text ?? '');
  const saved = useRef(mine?.text ?? '');
  const latest = useRef(text);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const value = latest.current.replace(/\s+$/, '');
    if (value === saved.current) return;
    try {
      mutate((d) => {
        upsertVoice(d, { kind: 'review', id: reviewId }, me, value);
      });
      saved.current = value;
    } catch (error) {
      toast.error((error as Error).message);
    }
  }, [mutate, reviewId, me, toast]);

  // 另一台设备上改过我的话、同步进来，而我这里没在写：跟上它。
  useEffect(() => {
    const synced = mine?.text ?? '';
    if (timer.current === undefined && synced !== saved.current) {
      saved.current = synced;
      latest.current = synced;
      setText(synced);
    }
  }, [mine?.text]);

  useEffect(() => flush, [flush]);

  const change = (next: string) => {
    setText(next);
    latest.current = next;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, VOICE_SAVE_MS);
  };

  return (
    <section className={s.letter} aria-labelledby={`voices-${year}`}>
      <h2 id={`voices-${year}`} className={s.letterTitle}>
        写给 {year} 年的话
      </h2>
      <div className={s.voices}>
        {(['a', 'b'] as const).map((id) => {
          const person = people[id];
          if (id === me) {
            return (
              <VoiceEditor
                key={id}
                person={person}
                value={text}
                onChange={change}
                onBlur={flush}
                writtenAt={mine?.createdAt}
                placeholder={`${year} 年，想对这一年说些什么`}
                aria-label={`${person.name}写给 ${year} 年的话`}
              />
            );
          }
          const theirs = voices.find((v) => v.author === id);
          return theirs ? <VoiceBlock key={id} voice={theirs} person={person} /> : <VoiceAwaiting key={id} person={person} />;
        })}
      </div>
      <p className={s.wish}>
        明年，想一起去哪里？
        <Button variant="text" size="sm" href="#/wishes">
          写一个心愿
        </Button>
      </p>
    </section>
  );
}

export interface ReviewDeckProps {
  year: number;
  view: ReviewView;
  cards: readonly ReviewCardData[];
  cover?: Media;
  /** 还没亲手挑过，用的是推荐。 */
  auto: boolean;
  stamps: readonly FirstPlaceStamp[];
  /** 进入挑选。 */
  onPick: () => void;
  /** 叠在明信片上的一行提示（例如正在准备打印）。 */
  notice?: ReactNode;
}

export function ReviewDeck({ year, view, cards, cover, auto, stamps, onPick, notice }: ReviewDeckProps) {
  const { index } = useAtlas();
  const people = index.couple.people;
  const phone = useMediaQuery(PHONE_QUERY);
  const reduced = useReducedMotion();
  const track = useRef<HTMLDivElement | null>(null);
  const [current, setCurrent] = useState(0);
  const [deal] = useState(() => !dealt.has(year));

  useEffect(() => {
    dealt.add(year);
  }, [year]);

  const slides: { key: string; label: string; node: ReactNode }[] = [];
  const byline = `${people.a.name} 和 ${people.b.name} 的 ${year}`;
  slides.push({
    key: 'cover',
    label: '封面',
    node: (
      <Postcard
        id={`cover:${year}`}
        photo={
          cover && (
            <PostcardImage
              photo={stillOf(cover, true)}
              width={cover.width}
              height={cover.height}
              alt={cover.caption?.trim() || `${year} 年的一张照片`}
              minAspect={phone ? 1 : 5 / 4}
              lazy={false}
            />
          )
        }
        postmark={<Postmark date={{ value: String(year) }} size={phone ? 56 : 72} />}
      >
        <div className={s.cover}>
          <span className={s.bigYear} aria-hidden="true">
            {year}
          </span>
          <h1 className={s.byline}>{byline}</h1>
          {auto && (
            <p className={s.autoNote}>
              这是自动挑的，可以换。
              <Button variant="text" size="sm" onClick={onPick}>
                自己挑
              </Button>
            </p>
          )}
        </div>
      </Postcard>
    ),
  });
  for (const card of cards) {
    slides.push({ key: card.key, label: card.title.trim() || '没有名字的回忆', node: <PickCard card={card} phone={phone} people={people} /> });
  }
  if (stamps.length) slides.push({ key: 'first', label: '今年第一次去的地方', node: <FirstPlaces year={year} stamps={stamps} /> });
  slides.push({ key: 'voices', label: `写给 ${year} 年的话`, node: <YearVoices year={year} reviewId={view.reviewId} voices={view.voices} /> });
  const total = slides.length;
  const at = Math.min(current, total - 1);

  const go = useCallback(
    (to: number) => {
      const el = track.current;
      const next = Math.max(0, Math.min(total - 1, to));
      const slide = el?.children[next] as HTMLElement | undefined;
      setCurrent(next);
      if (!el || !slide) return;
      el.scrollTo({ left: slide.offsetLeft - (el.clientWidth - slide.offsetWidth) / 2, behavior: reduced ? 'auto' : 'smooth' });
    },
    [total, reduced],
  );

  // 滑动停在哪一张：离视口中线最近的那张。
  const frame = useRef(0);
  const onScroll = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const el = track.current;
      if (!el) return;
      const middle = el.scrollLeft + el.clientWidth / 2;
      let best = 0;
      let distance = Infinity;
      Array.from(el.children).forEach((child, i) => {
        const c = child as HTMLElement;
        const d = Math.abs(c.offsetLeft + c.offsetWidth / 2 - middle);
        if (d < distance) {
          distance = d;
          best = i;
        }
      });
      setCurrent(best);
    });
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || isTyping(event.target)) return;
      if (event.key === 'ArrowRight') go(at + 1);
      else if (event.key === 'ArrowLeft') go(at - 1);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, at]);

  return (
    <>
      <div
        ref={track}
        className={s.deck}
        role="region"
        aria-roledescription="一叠明信片"
        aria-label={`${year} 年的小册`}
        tabIndex={0}
        data-deal={deal ? '' : undefined}
        onScroll={onScroll}
      >
        {slides.map((slide, i) => (
          <div
            key={slide.key}
            className={s.slide}
            role="group"
            aria-roledescription="明信片"
            aria-label={`第 ${i + 1} 张，共 ${total} 张：${slide.label}`}
            data-current={i === at ? '' : undefined}
            style={{ ['--i' as string]: i }}
          >
            <div className={s.slideBody}>{slide.node}</div>
          </div>
        ))}
      </div>
      {notice}
      <nav className={s.foot} aria-label="翻小册">
        <IconButton icon={<ChevronLeft size={22} />} aria-label="上一张" disabled={at === 0} onClick={() => go(at - 1)} />
        <span className={s.count} aria-hidden="true">
          {at + 1} / {total}
        </span>
        {total <= MAX_DOTS && (
          <span className={s.dots} aria-hidden="true">
            {slides.map((slide, i) => (
              <span key={slide.key} data-on={i === at ? '' : undefined} />
            ))}
          </span>
        )}
        <IconButton icon={<ChevronRight size={22} />} aria-label="下一张" disabled={at === total - 1} onClick={() => go(at + 1)} />
        <VisuallyHidden aria-live="polite">{`第 ${at + 1} 张，共 ${total} 张`}</VisuallyHidden>
      </nav>
    </>
  );
}
