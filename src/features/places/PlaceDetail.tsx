import { useId, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Feather, MapPin, MapPinOff } from 'lucide-react';
import { PageActions, PageTitle, useMapFocus } from '@/app/chrome';
import { formatFuzzyTime } from '@/model/fuzzyDate';
import { createPlace, deletePlace, mergePlaces, updatePlace } from '@/model/ops';
import { placeDescendants } from '@/model/queries';
import { placeYears, thenAndNow, wishesAtPlace } from '@/model/stories';
import type { Place, Wish } from '@/model/types';
import { useAppStore } from '@/state/store';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  OverflowMenu,
  StampMarker,
  Stockbook,
  StockbookSlot,
  useToast,
} from '@/ui';
import type { MenuEntry } from '@/ui';
import { fulfilledStories } from '../wishes/wishBook';
import { WishLetter } from '../wishes/WishLetter';
import { MetaLine } from './MetaLine';
import { placeBook } from './placeBook';
import {
  deleteDescription,
  firstVisitId,
  mergeDescription,
  photoYears,
  placeImpact,
  visitCardData,
} from './placePage';
import { PlaceEditor } from './PlaceEditor';
import { PlacePicker } from './PlacePicker';
import { PlaceStamp } from './PlaceStamp';
import { PlaceVoices } from './PlaceVoices';
import { areaText, precisionPhrase } from './placeText';
import { ThenAndNow } from './ThenAndNow';
import { YearPile } from './YearPile';
import s from './PlaceDetail.module.css';

/** 这个地方的一个心愿：没实现的是虚线空邮票位，实现了的是那段回忆的照片邮票加邮戳。 */
function WishSlot({ wish }: { wish: Wish }) {
  const index = useAppStore((st) => st.index)!;
  const people = index.couple.people;
  // 被好几段回忆实现时，邮票用最早的那段。
  const story = fulfilledStories(index, wish)[0];
  if (story) {
    const when = story.time ? formatFuzzyTime(story.time, { short: true }) : '时间待补';
    return (
      <StockbookSlot
        stamp={
          <StampMarker
            size="card"
            label={wish.title}
            photo={story.cover?.variants.thumb}
            date={story.time?.start ?? story.time?.end}
            href={`#/e/${story.experience.id}`}
            aria-label={`心愿：${wish.title}，实现了，${story.time ? formatFuzzyTime(story.time) : '时间待补'}`}
          />
        }
        caption={wish.title}
        date={`${when} 实现了`}
      />
    );
  }
  const who = wish.createdBy ? people[wish.createdBy]?.name : undefined;
  return (
    <StockbookSlot
      stamp={<StampMarker size="card" variant="wish" label={wish.title} href={`#/wishes?w=${wish.id}`} />}
      caption={wish.title}
      date={who ? `${who}许的` : '还没实现'}
    />
  );
}

function PlaceWishes({ place }: { place: Place }) {
  const index = useAppStore((st) => st.index)!;
  const headingId = useId();
  const [adding, setAdding] = useState(false);
  const wishes = wishesAtPlace(index, place.id);
  return (
    <section className={s.section} aria-labelledby={headingId}>
      <h2 id={headingId} className={s.sectionTitle}>
        这里的心愿
      </h2>
      {wishes.length > 0 ? (
        <div className={s.bleed}>
          <Stockbook layout="scroll">
            {wishes.map((wish) => (
              <WishSlot key={wish.id} wish={wish} />
            ))}
          </Stockbook>
        </div>
      ) : (
        !adding && <p className={s.quiet}>想下次在这里一起做的事，可以先许下。</p>
      )}
      {adding ? (
        <WishLetter placeId={place.id} onDone={() => setAdding(false)} onCancel={() => setAdding(false)} />
      ) : (
        <Button variant="text" className={s.start} onClick={() => setAdding(true)}>
          {wishes.length ? '在这里再许一个心愿' : '在这里许一个心愿'}
        </Button>
      )}
    </section>
  );
}

/** 这个地方已经不在了（被合并或删掉）。 */
function PlaceGone() {
  return (
    <div className={s.page}>
      <PageTitle>地方</PageTitle>
      <EmptyState
        size="page"
        illustration="stamp"
        title="这个地方已经不在了"
        action={<Button href="#/places">回到地方簿</Button>}
      >
        它可能刚被合并到别的地方，或者被删掉了。
      </EmptyState>
    </div>
  );
}

function PlacePage({ place }: { place: Place }) {
  const index = useAppStore((st) => st.index)!;
  const me = useAppStore((st) => st.me);
  const mutate = useAppStore((st) => st.mutate);
  const navigate = useNavigate();
  const toast = useToast();
  const compareId = useId();
  const voicesId = useId();
  const childrenId = useId();
  const id = place.id;
  const people = index.couple.people;

  const [editing, setEditing] = useState<false | 'all' | 'where'>(false);
  const [merging, setMerging] = useState(false);
  const [mergeTarget, setMergeTarget] = useState<Place>();
  const [parenting, setParenting] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const descendants = useMemo(() => placeDescendants(index, id), [index, id]);
  const years = useMemo(() => placeYears(index, id, { includeDescendants: true }), [index, id]);
  const compare = useMemo(() => thenAndNow(index, id, { includeDescendants: true }), [index, id]);
  const comparable = useMemo(() => photoYears(index, years), [index, years]);
  const children = useMemo(() => placeBook(index).filter((e) => e.place.parentId === id), [index, id]);
  const firstId = firstVisitId(years);
  const hasVisits = years.some((y) => y.visits.length > 0);
  const parent = place.parentId !== undefined ? index.places[place.parentId] : undefined;
  const area = areaText(place.area);
  const precision = precisionPhrase(place);

  useMapFocus({ placeIds: [id, ...descendants.map((p) => p.id)] });

  const run = (recipe: Parameters<typeof mutate>[0]): boolean => {
    try {
      mutate(recipe);
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  };

  const merge = () => {
    const target = mergeTarget;
    setMergeTarget(undefined);
    if (!target) return;
    if (run((d) => void mergePlaces(d, target.id, id, me))) navigate(`/p/${target.id}`, { replace: true });
  };
  const remove = () => {
    setDeleting(false);
    if (run((d) => deletePlace(d, id, me))) navigate('/places', { replace: true });
  };
  const setParent = (parentId: string | undefined) => {
    setParenting(false);
    run((d) => updatePlace(d, id, { parentId }, me));
  };
  const setNewParent = (name: string) => {
    setParenting(false);
    run((d) => {
      const created = createPlace(d, { name }, me);
      updatePlace(d, id, { parentId: created.id }, me);
    });
  };

  const menu: MenuEntry[] = [
    { id: 'edit', label: '修改这个地方', onSelect: () => setEditing('all') },
    { id: 'merge', label: '合并到另一个地方', onSelect: () => setMerging(true) },
    {
      id: 'parent',
      label: parent ? '换一个它属于的地方' : '设为某个地方的一部分',
      onSelect: () => setParenting(true),
    },
    {
      id: 'share',
      label: '分享这个地方',
      disabled: !hasVisits,
      onSelect: () => navigate(`/shares/new?p=${id}`),
    },
    { type: 'separator' },
    { id: 'delete', label: '删掉这个地方', danger: true, onSelect: () => setDeleting(true) },
  ];

  return (
    <article className={s.page}>
      <PageTitle>{place.name}</PageTitle>
      <PageActions>
        <OverflowMenu items={menu} label="这个地方的更多操作" />
      </PageActions>

      <header className={s.intro}>
        <MetaLine className={s.meta}>
          {place.officialName}
          {place.aliases?.length ? `也叫${place.aliases.join('、')}` : ''}
          {area}
        </MetaLine>
        {parent && (
          <p className={s.meta}>
            在<Link to={`/p/${parent.id}`}>{parent.name}</Link>里
          </p>
        )}
        {place.geo ? (
          <p className={s.where}>
            <MapPin size={16} aria-hidden="true" className={s.whereIcon} />
            <span>{precision}</span>
            <Link to={`/atlas?place=${id}`} className={s.whereLink}>
              在地图上看
            </Link>
          </p>
        ) : (
          <p className={s.where}>
            <MapPinOff size={16} aria-hidden="true" className={s.whereIcon} />
            <span>还没放上地图</span>
            <Button variant="text" size="sm" onClick={() => setEditing('where')}>
              放上地图
            </Button>
          </p>
        )}
        {place.note && <p className={s.note}>{place.note}</p>}
        {hasVisits && (
          <Button variant="primary" href={`#/new?place=${id}`} iconStart={<Feather size={16} />} className={s.write}>
            在这里再记一笔
          </Button>
        )}
      </header>

      {compare && (
        <section className={s.section} aria-labelledby={compareId}>
          <h2 id={compareId} className={s.sectionTitle}>
            那时与现在
          </h2>
          <ThenAndNow initial={compare} years={comparable} />
        </section>
      )}

      {hasVisits ? (
        <div className={s.years}>
          {years.map((y) => (
            <YearPile
              key={y.year ?? 'unknown'}
              label={y.year === null ? '时间待补' : `${y.year} 年`}
              hint={y.year === null ? '这几次还没有时间。补上以后，会放进对应的那一年。' : undefined}
              cards={y.visits.map((entry) => ({
                ...visitCardData(index, entry, people, { first: entry.visit.id === firstId }),
                href: `#/e/${entry.experience.id}`,
              }))}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          illustration="postcards"
          title="还没有在这里的回忆"
          action={
            <Button variant="primary" href={`#/new?place=${id}`} iconStart={<Feather size={16} />}>
              在这里记第一笔
            </Button>
          }
        >
          第一次来这里，是什么时候？
        </EmptyState>
      )}

      <section className={s.section} aria-labelledby={voicesId}>
        <h2 id={voicesId} className={s.sectionTitle}>
          写在这里的话
        </h2>
        <PlaceVoices placeId={id} />
      </section>

      <PlaceWishes place={place} />

      {children.length > 0 && (
        <section className={s.section} aria-labelledby={childrenId}>
          <h2 id={childrenId} className={s.sectionTitle}>
            这里面的地方
          </h2>
          <div className={s.bleed}>
            <Stockbook layout="scroll">
              {children.map((entry) => (
                <PlaceStamp key={entry.place.id} entry={entry} />
              ))}
            </Stockbook>
          </div>
        </section>
      )}

      {editing && <PlaceEditor place={place} focusWhere={editing === 'where'} onClose={() => setEditing(false)} />}
      <PlacePicker
        open={merging}
        title="合并到哪个地方？"
        description={`挑一个和「${place.name}」其实是同一处的地方。`}
        exclude={[id]}
        onClose={() => setMerging(false)}
        onPick={(target) => {
          setMerging(false);
          setMergeTarget(target);
        }}
      />
      <ConfirmDialog
        open={!!mergeTarget}
        title={mergeTarget ? `把「${place.name}」并进「${mergeTarget.name}」？` : ''}
        description={mergeTarget ? mergeDescription(place, mergeTarget, placeImpact(index, id)) : undefined}
        confirmLabel={mergeTarget ? `并进「${mergeTarget.name}」` : '合并'}
        onCancel={() => setMergeTarget(undefined)}
        onConfirm={merge}
      />
      <PlacePicker
        open={parenting}
        title="它属于哪个更大的地方？"
        description="比如长椅属于公园，公园属于一座城市。也可以写一个新的称呼。"
        exclude={[id, ...descendants.map((p) => p.id)]}
        extra={parent ? { label: '不属于任何地方', onSelect: () => setParent(undefined) } : undefined}
        onClose={() => setParenting(false)}
        onPick={(picked) => setParent(picked.id)}
        onPickNew={setNewParent}
      />
      <ConfirmDialog
        open={deleting}
        danger
        title={`删掉「${place.name}」？`}
        description={deleteDescription(place, placeImpact(index, id))}
        confirmLabel="删掉这个地方"
        onCancel={() => setDeleting(false)}
        onConfirm={remove}
      />
    </article>
  );
}

/** /p/:id 一个地方：这些年在这里的明信片、那时与现在、两个人写给这里的话、这里的心愿。 */
export function PlaceDetail() {
  const { id = '' } = useParams();
  const place = useAppStore((st) => st.index?.places[id]);
  if (!place) return <PlaceGone />;
  return <PlacePage key={id} place={place} />;
}
