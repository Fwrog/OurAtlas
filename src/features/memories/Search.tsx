import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Search as SearchIcon, X } from 'lucide-react';
import { PageTitle, useInSheet } from '@/app/chrome';
import { useAtlas } from '@/app/atlas';
import { searchIndex } from '@/model/search';
import { moments, recentPlaces, storyCard } from '@/model/stories';
import { yearsWithMemories } from '@/model/queries';
import type { AtlasIndex, Media } from '@/model/types';
import { useAppStore } from '@/state/store';
import {
  Button, EmptyState, IconButton, MosaicPhoto, mediaTransitionName, PhotoMosaic, PlaceChip,
  TextInput,
} from '@/ui';
import { StoryRow } from './StoryRow';
import s from './Search.module.css';

/** 停笔多久才去搜。 */
export const SEARCH_DELAY_MS = 250;
const FIRST_STORIES = 12;
const FIRST_PHOTOS = 24;

/**
 * 搜过的词只记在内存里，按浏览器的那一条历史记录存：点开一段回忆再返回，搜索框和结果都还在。
 * 不写进地址栏：完整的网址会留在浏览器历史和地址栏联想里，锁上回忆册也清不掉。锁上时这里一起清空。
 */
const remembered = new Map<string, string>();
useAppStore.subscribe((state) => {
  if (state.phase !== 'unlocked') remembered.clear();
});

/**
 * /search 搜索。旧链接里的 ?q= 照样读一次，读完从地址栏去掉。
 */
export function SearchPage() {
  const { index } = useAtlas();
  const inSheet = useInSheet();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(() => remembered.get(location.key) ?? params.get('q') ?? '');
  const [text, setText] = useState(q);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const input = useRef<HTMLInputElement | null>(null);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!params.has('q')) return;
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('q');
      return next;
    }, { replace: true });
  }, [params, setParams]);
  // 去掉 ?q= 时换了一条记录（key 也换了），跟着记到新的上面。
  useEffect(() => {
    if (q.trim()) remembered.set(location.key, q);
    else remembered.delete(location.key);
  }, [q, location.key]);

  const commit = (value: string) => {
    clearTimeout(timer.current);
    setQ(value);
  };
  const change = (value: string) => {
    setText(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => commit(value), SEARCH_DELAY_MS);
  };
  const pick = (value: string) => {
    setText(value);
    commit(value);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    commit(text);
    // 手机上按了「搜索」就收起键盘，让人看结果。
    input.current?.blur();
  };

  const result = useMemo(() => searchIndex(index, q), [index, q]);
  const empty = Object.keys(index.experiences).length === 0 && Object.keys(index.places).length === 0 && Object.keys(index.wishes).length === 0;

  return (
    <div className={s.page}>
      <PageTitle>找一找</PageTitle>
      {!inSheet && <h1 className={s.fallbackTitle}>找一找</h1>}
      <form role="search" className={s.form} onSubmit={submit}>
        <TextInput ref={input} type="search" enterKeyHint="search" aria-label="搜索回忆" autoComplete="off"
          autoFocus={!q} prefix={<SearchIcon size={18} aria-hidden="true" />} placeholder="搜地方、年份或写过的话"
          value={text} onChange={(e) => change(e.target.value)}
          suffix={text ? <IconButton size="sm" icon={<X size={16} />} aria-label="清空搜索词" onClick={() => {
            pick('');
            input.current?.focus();
          }} /> : undefined} />
      </form>

      {empty ? (
        <EmptyState illustration="envelope" title="还没有可以搜的回忆"
          action={<Button variant="primary" href="#/new">写下第一段回忆</Button>} />
      ) : !q.trim() ? (
        <Suggestions index={index} onPick={pick} />
      ) : (
        <Results key={q.trim()} index={index} q={q.trim()} result={result} />
      )}
    </div>
  );
}

function Suggestions({ index, onPick }: { index: AtlasIndex; onPick: (q: string) => void }) {
  const places = useMemo(() => recentPlaces(index, 6), [index]);
  const hasMoments = useMemo(() => moments(index).length > 0, [index]);
  const years = useMemo(() => yearsWithMemories(index).slice(-3).reverse(), [index]);
  const headId = useId();
  if (!places.length && !hasMoments && !years.length) return null;
  return (
    <section className={s.suggest} aria-labelledby={headId}>
      <h2 id={headId} className={s.suggestLabel}>可以试试</h2>
      {/* 点一下就搜这个词；不是开关，所以不用 Chip 的按下状态 */}
      <ul className={s.hints}>
        {hasMoments && <li><button type="button" className={s.hint} onClick={() => onPick('重要时刻')}>重要时刻</button></li>}
        {places.map(({ place }) => (
          <li key={place.id}><button type="button" className={s.hint} onClick={() => onPick(place.name)}>{place.name}</button></li>
        ))}
        {years.map((y) => (
          <li key={y}><button type="button" className={s.hint} onClick={() => onPick(String(y))}>{y} 年</button></li>
        ))}
      </ul>
    </section>
  );
}

function Results({ index, q, result }: { index: AtlasIndex; q: string; result: ReturnType<typeof searchIndex> }) {
  const [allStories, setAllStories] = useState(false);
  const [allPhotos, setAllPhotos] = useState(false);
  const { experiences, places, media, wishes } = result;
  if (!experiences.length && !places.length && !media.length && !wishes.length) {
    return (
      <p className={s.none} role="status">
        没有找到「{q}」。试试这个地方的另一个叫法，或者只搜年份。
      </p>
    );
  }
  const stories = allStories ? experiences : experiences.slice(0, FIRST_STORIES);
  const photos = allPhotos ? media : media.slice(0, FIRST_PHOTOS);
  return (
    <div className={s.results}>
      {experiences.length > 0 && (
        <Group title="回忆">
          <div className={s.stories}>
            {stories.map((e) => {
              const card = storyCard(index, e.id);
              return card && <StoryRow key={e.id} card={card} />;
            })}
          </div>
          {stories.length < experiences.length && (
            <Button variant="text" onClick={() => setAllStories(true)}>再看 {experiences.length - stories.length} 段</Button>
          )}
        </Group>
      )}
      {places.length > 0 && (
        <Group title="地方">
          <ul className={s.places}>
            {places.map((p) => <li key={p.id}><PlaceChip place={p} /></li>)}
          </ul>
        </Group>
      )}
      {media.length > 0 && (
        <Group title="照片">
          <PhotoMosaic items={photos} seed={`search:${q}`} aria-label="找到的照片"
            renderItem={(m) => (
              <MosaicPhoto photo={m.variants.thumb} kind={m.kind} href={`#/m/${m.id}`} alt={photoAlt(index, m)}
                viewTransitionName={mediaTransitionName(m.id)} />
            )} />
          {photos.length < media.length && (
            <Button variant="text" onClick={() => setAllPhotos(true)}>再看 {media.length - photos.length} 张</Button>
          )}
        </Group>
      )}
      {wishes.length > 0 && (
        <Group title="心愿">
          <ul className={s.wishes}>
            {wishes.map((w) => {
              const place = w.placeId !== undefined ? index.places[w.placeId] : undefined;
              return (
                <li key={w.id}>
                  <Link to={`/wishes?w=${encodeURIComponent(w.id)}`} className={s.wish}>
                    <span className={s.wishTitle}>{w.title}</span>
                    <span className={s.wishMeta}>{w.fulfilledBy?.length ? '实现了' : place ? `想去${place.name}` : '还没实现'}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Group>
      )}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className={s.group} aria-labelledby={id}>
      <h2 id={id} className={s.groupTitle}>{title}</h2>
      {children}
    </section>
  );
}

function photoAlt(index: AtlasIndex, media: Media): string {
  const caption = media.caption?.trim();
  if (caption) return caption;
  const visit = index.visits[media.visitId];
  const place = visit?.placeId !== undefined ? index.places[visit.placeId]?.name : undefined;
  const what = media.kind === 'video' ? '视频' : '照片';
  return place ? `${place}的${what}` : what;
}
