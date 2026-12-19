import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { PageActions, PageTitle, useInSheet, useMapFocus } from '@/app/chrome';
import { useAtlas } from '@/app/atlas';
import { coverOf, placesInYear, undatedExperiences, yearsWithMemories } from '@/model/queries';
import { localToday, memoriesOnThisDay, moments, storyCard, voicesPending, yearMonths } from '@/model/stories';
import type { AtlasIndex, ID, Person, PersonId, Place } from '@/model/types';
import {
  BlobImage, Button, EmptyState, FuzzyTimeText, OverflowMenu, PlaceChip, Postmark, StampMarker, Stockbook, StockbookSlot,
  StoryCard, storyCardPropsOf, YearDial, yearDialMonths,
} from '@/ui';
import type { MenuEntry, YearDialMonth, YearDialValue } from '@/ui';
import { storyTitle } from './shared';
import {
  countEntries, groupLabel, parseTimelineFilter, takeEntries, timelineVolumes,
  type TimelineFilter, type TimelineVolume,
} from './timelineGroups';
import s from './Timeline.module.css';

/** 一次多画几段。 */
const PAGE = 24;
/**
 * 按地址记住画到了第几段：从故事页返回时，外壳会把滚动位置恢复到原处，
 * 那时列表得已经有那么长，否则会停在半截。
 */
const rendered = new Map<string, number>();

/** /time/:year? 时间线：按年分册、按月分隔的手账。 */
export function Timeline() {
  const { year } = useParams();
  const [params] = useSearchParams();
  const filter = parseTimelineFilter(year, params.get('month'));
  if (!filter) return <Navigate to="/time" replace />;
  return <TimelineBody filter={filter} />;
}

function TimelineBody({ filter }: { filter: TimelineFilter }) {
  const { index, me } = useAtlas();
  const navigate = useNavigate();
  const location = useLocation();
  const [, setParams] = useSearchParams();
  const inSheet = useInSheet();

  const { year: pickedYear, month: pickedMonth } = filter;
  const volumes = useMemo(
    () => timelineVolumes(index, { year: pickedYear, month: pickedMonth }),
    [index, pickedYear, pickedMonth],
  );
  const years = useMemo(() => yearsWithMemories(index), [index]);
  const months = useMemo(() => yearDialMonths(yearMonths(index)), [index]);
  const hasUndated = useMemo(() => undatedExperiences(index).length > 0, [index]);
  const total = countEntries(volumes);
  const empty = Object.keys(index.experiences).length === 0;
  const year = typeof filter.year === 'number' ? filter.year : undefined;

  const yearPlaces = useMemo(() => (year ? placesInYear(index, year).map((row) => row.place) : []), [index, year]);
  useMapFocus(yearPlaces.length ? { placeIds: yearPlaces.map((p) => p.id) } : null);

  // 分段渲染：换了筛选从头画，回到同一个地址时接着上次的长度。
  const key = location.pathname + location.search;
  const [shown, setShown] = useState(() => ({ key, limit: rendered.get(key) ?? PAGE }));
  let limit = shown.limit;
  if (shown.key !== key) {
    limit = rendered.get(key) ?? PAGE;
    setShown({ key, limit });
  }
  useEffect(() => {
    rendered.set(key, limit);
  }, [key, limit]);
  const more = () => setShown((v) => ({ key: v.key, limit: v.limit + PAGE }));
  const visible = useMemo(() => (total > limit ? takeEntries(volumes, limit) : volumes), [volumes, total, limit]);

  const sentinel = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || total <= limit || typeof IntersectionObserver === 'undefined') return;
    // 每画完一段重新观察一次：新内容画完后哨兵还在视野里，就接着画。
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) more();
    }, { rootMargin: '900px 0px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [total, limit]);

  const dialValue: YearDialValue = filter.year ?? 'all';
  const pickYear = (next: YearDialValue) => {
    navigate(next === 'all' ? '/time' : `/time/${next}`, { replace: true });
  };
  const pickMonth = (m: YearDialMonth) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (m === null) next.delete('month');
      else next.set('month', String(m));
      return next;
    }, { replace: true });
  };

  const menu: MenuEntry[] = [
    ...(year ? [{ id: 'new', label: `写一段 ${year} 年的回忆`, onSelect: () => navigate(`/new?year=${year}`) }] : []),
    { id: 'albums', label: '翻照片墙', onSelect: () => navigate('/albums') },
    { id: 'search', label: '搜索回忆', onSelect: () => navigate('/search') },
  ];

  if (empty) {
    return (
      <div className={s.page}>
        <PageTitle>时间线</PageTitle>
        {!inSheet && <h1 className={s.fallbackTitle}>时间线</h1>}
        <EmptyState size="page" illustration="envelope" title="第一封信，写在哪里？"
          action={<Button variant="primary" href="#/new">写下第一段回忆</Button>}>
          放一张照片，或写下那天的事。时间和地点可以以后再补。
        </EmptyState>
      </div>
    );
  }

  return (
    <div className={s.page}>
      <PageTitle>时间线</PageTitle>
      <PageActions><OverflowMenu items={menu} /></PageActions>
      {!inSheet && <h1 className={s.fallbackTitle}>时间线</h1>}
      <div className={s.dial}>
        <YearDial compact years={years} value={dialValue} onChange={pickYear} showUnknown={hasUndated || filter.year === 'unknown'}
          months={months} month={year ? (filter.month ?? null) : null} onMonthChange={pickMonth} />
      </div>

      {filter.year === undefined && <Extras index={index} me={me} />}

      {visible.length === 0 ? (
        <Nothing filter={filter} onWholeYear={() => pickMonth(null)} />
      ) : (
        visible.map((volume) => (
          <Volume key={volume.year ?? 'unknown'} volume={volume} index={index} places={year ? yearPlaces : undefined} />
        ))
      )}

      {total > limit && (
        <div ref={sentinel} className={s.more}>
          <Button variant="text" onClick={more}>接着往下翻</Button>
        </div>
      )}
    </div>
  );
}

/** places：只看一年时，把这一年去过的地方列在册首（手机上抽屉挡着地图，这是去这些地方的近路）。 */
function Volume({ volume, index, places }: { volume: TimelineVolume; index: AtlasIndex; places?: Place[] }) {
  const id = useId();
  const { year } = volume;
  return (
    <section className={s.volume} aria-labelledby={id}>
      {year === null ? (
        <header className={s.volumeHead}>
          <h2 id={id} className={s.unknownTitle}>时间待补</h2>
          <p className={s.unknownNote}>
            这些回忆还没记下是什么时候。想起来了，<Link to="/tidy">去慢慢补上</Link>。
          </p>
        </header>
      ) : (
        <header className={s.volumeHead}>
          <h2 id={id} className={s.year} aria-label={`${year} 年`}>{year}</h2>
          <p className={s.volumeLinks}>
            <Link to={`/review/${year}`}>翻开 {year} 年的明信片</Link>
            <Link to={`/atlas?year=${year}`}>在地图上看这一年</Link>
          </p>
          {!!places?.length && (
            <ul className={s.yearPlaces} aria-label={`${year} 年去过的地方`}>
              {places.map((p) => <li key={p.id}><PlaceChip place={p} size="sm" /></li>)}
            </ul>
          )}
        </header>
      )}
      {volume.groups.map((group) => (
        <section key={group.month ?? 'year'} className={s.month}>
          {/* 时间待补那一册只有一组，册名已经说清楚了 */}
          {year !== null && <h3 className={s.monthLabel}>{groupLabel(group.month)}</h3>}
          <ol className={s.cards}>
            {group.entries.map((entry) => (
              <li key={entry.experience.id} className={s.cell}>
                <TimelineCard index={index} id={entry.experience.id} headingLevel={year === null ? 3 : 4} />
              </li>
            ))}
          </ol>
        </section>
      ))}
    </section>
  );
}

/** headingLevel：月份是 h3 时卡片标题用 h4；「时间待补」那一册没有月份，直接用 h3。 */
function TimelineCard({ index, id, headingLevel }: { index: AtlasIndex; id: ID; headingLevel: 3 | 4 }) {
  const card = useMemo(() => storyCard(index, id), [index, id]);
  if (!card) return null;
  return <StoryCard {...storyCardPropsOf(card, index.couple.people)} href={`#/e/${id}`} headingLevel={headingLevel} />;
}

function Nothing({ filter, onWholeYear }: { filter: TimelineFilter; onWholeYear: () => void }) {
  if (filter.year === 'unknown') {
    return (
      <EmptyState illustration="stamp" title="每一段回忆都记下了时间"
        action={<Button href="#/time">看全部回忆</Button>} />
    );
  }
  if (typeof filter.year === 'number' && filter.month !== undefined) {
    const when = filter.month === 'unknown' ? `${filter.year} 年里没记月份的回忆` : `${filter.year} 年 ${filter.month} 月的回忆`;
    return (
      <EmptyState illustration="stamp" title={`还没有${when}`}
        action={<Button variant="text" onClick={onWholeYear}>看这一整年</Button>} />
    );
  }
  if (typeof filter.year === 'number') {
    return (
      <EmptyState illustration="postcards" title={`${filter.year} 年还没有回忆`}
        action={<Button variant="primary" href={`#/new?year=${filter.year}`}>写一段 {filter.year} 年的回忆</Button>} />
    );
  }
  return null;
}

/** 「全部」上面的几样：等你回一句、那年今天、重要时刻。都是有才显示。 */
function Extras({ index, me }: { index: AtlasIndex; me: PersonId }) {
  const pending = useMemo(() => voicesPending(index, me), [index, me]);
  const today = localToday();
  const onThisDay = useMemo(() => memoriesOnThisDay(index, today, 3), [index, today.year, today.month, today.day]);
  const marked = useMemo(() => moments(index), [index]);
  const dayId = useId();
  const momentsId = useId();
  const partner = index.couple.people[me === 'a' ? 'b' : 'a'];

  return (
    <>
      {pending.length > 0 && <PendingLine pending={pending.map((p) => p.experience.id)} index={index} partner={partner} />}
      {onThisDay.length > 0 && (
        <section className={s.onThisDay} aria-labelledby={dayId}>
          <h2 id={dayId} className={s.sectionLabel}>那年今天</h2>
          <ul className={s.dayList}>
            {onThisDay.flatMap((group) =>
              group.items.map((item) => {
                const cover = coverOf(index, item.experience.id);
                const when = `${group.yearsAgo} 年前的${item.daysFromToday === 0 ? '今天' : '这几天'}`;
                return (
                  <li key={item.experience.id}>
                    <Link to={`/e/${item.experience.id}`} className={s.dayItem}>
                      <span className={s.dayPicture}>
                        {cover ? (
                          <BlobImage blob={cover.variants.thumb} alt="" />
                        ) : (
                          <Postmark date={item.time?.start ?? item.time?.end} size={48} decorative />
                        )}
                      </span>
                      <span className={s.dayText}>
                        <span className={s.dayWhen}>{when}</span>
                        <span className={s.dayTitle}>{storyTitle(item.experience)}</span>
                      </span>
                    </Link>
                  </li>
                );
              }),
            )}
          </ul>
        </section>
      )}
      {marked.length > 0 && (
        <section className={s.moments} aria-labelledby={momentsId}>
          <h2 id={momentsId} className={s.sectionLabel}>我们的重要时刻</h2>
          <Stockbook layout="scroll">
            {marked.map((m) => {
              const title = storyTitle(m.experience);
              return (
                <StockbookSlot
                  key={m.experience.id}
                  stamp={
                    <StampMarker size="card" variant="moment" momentLabel={m.label}
                      label={m.places[0]?.name ?? title} photo={m.cover?.variants.thumb}
                      date={m.time?.start ?? m.time?.end} href={`#/e/${m.experience.id}`}
                      aria-label={`重要时刻：${m.label ? `${m.label}，` : ''}${title}`} />
                  }
                  caption={m.label ?? title}
                  date={<FuzzyTimeText time={m.time} short />}
                />
              );
            })}
          </Stockbook>
        </section>
      )}
    </>
  );
}

function PendingLine({ pending, index, partner }: { pending: ID[]; index: AtlasIndex; partner: Person }) {
  const first = index.experiences[pending[0]!];
  const text = pending.length === 1 && first
    ? `${partner.name}在「${storyTitle(first)}」里写了话，等你回一句`
    : `${partner.name}在 ${pending.length} 段回忆里写了话，等你回一句`;
  // 只有一段时直接去那一段；好几段时去待整理，那里一段段列着。
  return (
    <p className={s.pending}>
      <Link to={pending.length === 1 ? `/e/${pending[0]}` : '/tidy'}>{text}</Link>
    </p>
  );
}
