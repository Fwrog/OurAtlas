import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarHeart, Plus } from 'lucide-react';
import { PageTitle, useMapFocus } from '@/app/chrome';
import { formatFuzzyTime } from '@/model/fuzzyDate';
import { deleteWish, fulfilWish, unfulfilWish } from '@/model/ops';
import type { StoryCard as StoryCardView } from '@/model/stories';
import type { AtlasIndex, ID, Person, PersonId, Wish } from '@/model/types';
import { useAppStore } from '@/state/store';
import {
  BlobImage,
  Button,
  ConfirmDialog,
  EmptyState,
  FuzzyTimeText,
  OverflowMenu,
  PlaceChip,
  StampMarker,
  VisuallyHidden,
  formatWrittenAt,
  personInk,
  useToast,
} from '@/ui';
import type { MenuEntry } from '@/ui';
import { MetaLine } from '../places/MetaLine';
import { ExperiencePicker } from './ExperiencePicker';
import { fulfilledStories, isFulfilled, sortWishes } from './wishBook';
import { WishLetter } from './WishLetter';
import s from './Wishes.module.css';

type Run = (recipe: (d: AtlasIndex) => void) => boolean;

/** 「小 A 许于 2024 年 5 月 20 日」。 */
function wishedBy(wish: Wish, people: Record<PersonId, Person>): string {
  const who = wish.createdBy ? people[wish.createdBy]?.name : undefined;
  const when = formatWrittenAt(wish.createdAt);
  if (who && when) return `${who}许于 ${when}`;
  if (when) return `许于 ${when}`;
  return who ? `${who}许的` : '';
}

/** 地点和「想在什么时候」：心愿的 note 就是这一句。 */
function WishMeta({ wish }: { wish: Wish }) {
  const place = useAppStore((st) => (wish.placeId !== undefined ? st.index?.places[wish.placeId] : undefined));
  const when = wish.note?.trim();
  if (!place && !when) return null;
  return (
    <MetaLine className={s.meta}>
      {place && <PlaceChip size="sm" place={place} />}
      {when && (
        <span className={s.when}>
          <CalendarHeart size={14} aria-hidden="true" />
          <VisuallyHidden>想在什么时候：</VisuallyHidden>
          {when}
        </span>
      )}
    </MetaLine>
  );
}

/** 「后来真的」：实现这个心愿的那段回忆——封面、标题、时间、两个人的话。整张都能点开。 */
function LaterCard({ card, people }: { card: StoryCardView; people: Record<PersonId, Person> }) {
  return (
    <div className={s.later}>
      {card.cover && (
        <span className={s.laterPhoto}>
          <BlobImage blob={card.cover.variants.thumb} alt="" />
        </span>
      )}
      <div className={s.laterText}>
        <Link className={s.laterLink} to={`/e/${card.experience.id}`}>
          {card.experience.title.trim() || '没有名字的回忆'}
        </Link>
        <span className={s.laterWhen}>
          <FuzzyTimeText time={card.time} />
        </span>
        {card.voices.map((v) => {
          const person = people[v.author];
          if (!person) return null;
          return (
            <p key={v.author} className={s.laterVoice} style={{ ['--ink-author' as string]: personInk(person) }}>
              <span className={s.who}>{person.name}：</span>
              {v.text}
            </p>
          );
        })}
      </div>
    </div>
  );
}

function WishItem({ wish, run, stamped, onStamped }: {
  wish: Wish;
  run: Run;
  /** 刚刚盖上戳：播一次落戳的动画。 */
  stamped: boolean;
  onStamped: (id: ID) => void;
}) {
  const index = useAppStore((st) => st.index)!;
  const me = useAppStore((st) => st.me);
  const navigate = useNavigate();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const people = index.couple.people;
  const stories = fulfilledStories(index, wish);
  const done = stories.length > 0;
  const first = stories[0];
  const place = wish.placeId !== undefined ? index.places[wish.placeId] : undefined;

  const unfulfil = () => {
    const ids = [...(wish.fulfilledBy ?? [])];
    const ok = run((d) => {
      for (const id of ids) unfulfilWish(d, wish.id, id, me);
    });
    if (!ok) return;
    toast.show('这个心愿改回了还没实现。', {
      action: {
        label: '撤回',
        onClick: () =>
          run((d) => {
            if (!d.wishes[wish.id]) return;
            for (const id of ids) if (d.experiences[id]) fulfilWish(d, wish.id, id, me);
          }),
      },
    });
  };

  const menu: MenuEntry[] = [{ id: 'edit', label: '修改这个心愿', onSelect: () => setEditing(true) }];
  if (done) {
    menu.push({ id: 'unfulfil', label: '标记为没实现', onSelect: unfulfil });
  } else {
    menu.push(
      {
        id: 'write',
        label: '实现了，写下来',
        onSelect: () => navigate(`/new?wish=${encodeURIComponent(wish.id)}${place ? `&place=${encodeURIComponent(place.id)}` : ''}`),
      },
      { id: 'pick', label: '已经写过那段回忆', onSelect: () => setPicking(true) },
    );
  }
  menu.push({ type: 'separator' }, { id: 'delete', label: '删掉这个心愿', danger: true, onSelect: () => setDeleting(true) });

  if (editing) {
    return (
      <li id={`wish-${wish.id}`} className={s.item}>
        <WishLetter wish={wish} onDone={() => setEditing(false)} onCancel={() => setEditing(false)} />
      </li>
    );
  }

  const voiceCount = Object.values(index.voices).filter((v) => v.target.kind === 'wish' && v.target.id === wish.id).length;
  const by = wishedBy(wish, people);

  return (
    <li id={`wish-${wish.id}`} className={s.item} tabIndex={-1} data-done={done ? '' : undefined}>
      <div className={s.row}>
        <div className={s.stamp} data-stamped={stamped ? '' : undefined} aria-hidden="true">
          {done && first ? (
            <StampMarker
              size="card"
              label={wish.title}
              photo={first.cover?.variants.thumb}
              date={first.time?.start ?? first.time?.end}
            />
          ) : (
            <StampMarker size="card" variant="wish" label={wish.title} />
          )}
        </div>
        <div className={s.body}>
          {done && <p className={s.side}>当时想的</p>}
          <h3 className={s.title}>{wish.title}</h3>
          <WishMeta wish={wish} />
          {by && <p className={s.by}>{by}</p>}
        </div>
        <OverflowMenu items={menu} label={`「${wish.title}」的更多操作`} className={s.menu} />
      </div>
      {done && (
        <div className={s.after}>
          <p className={s.side}>
            后来真的
            {first?.time && <span className={s.sideWhen}>{formatFuzzyTime(first.time)}实现了</span>}
          </p>
          {stories.map((card) => (
            <LaterCard key={card.experience.id} card={card} people={people} />
          ))}
        </div>
      )}
      <ExperiencePicker
        open={picking}
        wish={wish}
        onClose={() => setPicking(false)}
        onPick={(experienceId) => {
          setPicking(false);
          if (run((d) => fulfilWish(d, wish.id, experienceId, me))) onStamped(wish.id);
        }}
      />
      <ConfirmDialog
        open={deleting}
        danger
        title="删掉这个心愿？"
        description={`「${wish.title}」会从心愿里拿掉${voiceCount ? '，写在它上面的话也一起删掉' : ''}。${done ? '实现它的回忆还在。' : ''}删掉后不能恢复。`}
        confirmLabel="删掉这个心愿"
        onCancel={() => setDeleting(false)}
        onConfirm={() => {
          setDeleting(false);
          run((d) => deleteWish(d, wish.id, me));
        }}
      />
    </li>
  );
}

/** /wishes 心愿：每个心愿是一张还没盖戳的邮票位；实现了的盖上邮戳，把当时想的和后来真的放在一起。 */
export function Wishes() {
  const index = useAppStore((st) => st.index)!;
  const mutate = useAppStore((st) => st.mutate);
  const toast = useToast();
  const [params] = useSearchParams();
  const [adding, setAdding] = useState(false);
  const [focus, setFocus] = useState<ID | null>(params.get('w'));
  const [stamped, setStamped] = useState<ID | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const stampTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(stampTimer.current), []);

  const wishes = useMemo(() => sortWishes(index, Object.values(index.wishes)), [index]);
  const open = wishes.filter((w) => !isFulfilled(index, w));
  const done = wishes.filter((w) => isFulfilled(index, w));

  useMapFocus({
    placeIds: [...new Set(wishes.map((w) => w.placeId).filter((id): id is string => !!id && !!index.places[id]?.geo))],
  });

  // 从地方页的邮票位过来、或者刚盖上戳：把那个心愿挪到眼前。
  useEffect(() => {
    if (!focus) return;
    const el = listRef.current?.ownerDocument.getElementById(`wish-${focus}`);
    if (el && listRef.current?.contains(el)) {
      el.scrollIntoView?.({ block: 'center' });
      el.focus({ preventScroll: true });
    }
    setFocus(null);
  }, [focus]);

  const run: Run = (recipe) => {
    try {
      mutate(recipe);
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  };
  const onStamped = (id: ID) => {
    setStamped(id);
    setFocus(id);
    // 落戳只播一次：之后再挂载（比如换了分组）就不再播。
    clearTimeout(stampTimer.current);
    stampTimer.current = setTimeout(() => setStamped(null), 1500);
  };
  const item = (wish: Wish) => (
    <WishItem key={wish.id} wish={wish} run={run} stamped={stamped === wish.id} onStamped={onStamped} />
  );

  if (!wishes.length && !adding) {
    return (
      <div className={s.page}>
        <PageTitle>心愿</PageTitle>
        <EmptyState
          size="page"
          illustration="stamp"
          title="下一次，想一起去哪里？"
          action={
            <Button variant="primary" iconStart={<Plus size={16} />} onClick={() => setAdding(true)}>
              许一个心愿
            </Button>
          }
        >
          想去的地方、想一起做的事，都可以先许下。
        </EmptyState>
      </div>
    );
  }

  return (
    <div className={s.page} ref={listRef}>
      <PageTitle>心愿</PageTitle>
      {adding ? (
        <WishLetter
          primary
          onDone={(wish) => {
            setAdding(false);
            setFocus(wish.id);
          }}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <button type="button" className={s.add} onClick={() => setAdding(true)}>
          <span className={s.addSlot} aria-hidden="true">
            <Plus size={22} />
          </span>
          <span className={s.addText}>许一个心愿</span>
        </button>
      )}
      {open.length > 0 && (
        <section className={s.section} aria-labelledby="wishes-open">
          <h2 id="wishes-open" className={s.sectionTitle}>
            还没实现的
          </h2>
          <ul className={s.list}>{open.map(item)}</ul>
        </section>
      )}
      {done.length > 0 && (
        <section className={s.section} aria-labelledby="wishes-done">
          <h2 id="wishes-done" className={s.sectionTitle}>
            实现了的
          </h2>
          <ul className={s.list}>{done.map(item)}</ul>
        </section>
      )}
    </div>
  );
}
