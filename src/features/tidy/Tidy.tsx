/**
 * /tidy 待整理：随手记下的回忆，后来再一点点补全。分成几叠：时间待补的回忆、没有地点的到访、
 * 还没放上地图的地方、时间只是估计的照片、等你回一句的文字。每一件就地点一两下补好，补好的淡出；
 * 不想补的「先放着」（只记在这台设备上，不改记录）。
 */
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAtlas } from '@/app/atlas';
import { PageTitle } from '@/app/chrome';
import { createPlace, deletePlace, updateExperience, updateMedia, updatePlace, updateVisit } from '@/model/ops';
import { mediaOfVisit, visitsAtPlace } from '@/model/queries';
import { tidyBuckets, type PendingVoice, type TidyMedia, type TidyPlace, type TidyStory, type TidyVisit } from '@/model/stories';
import type { AtlasIndex, BlobRef, FuzzyDate, PlaceGeo } from '@/model/types';
import {
  BlobImage,
  Button,
  Chip,
  ChipGroup,
  EmptyState,
  FuzzyDateText,
  FuzzyTimeText,
  PlaceChip,
  PostcodeDate,
  Postmark,
  SuggestionChip,
  VoiceBlock,
  useReducedMotion,
  useToast,
} from '@/ui';
import type { PlaceChoice } from '@/features/editor/draft';
import { readLocal, writeLocal } from '@/features/editor/local';
import { geoFromPoints } from '@/features/editor/place';
import { WhereLine } from '@/features/editor/WhereLine';
import s from './Tidy.module.css';

/** 补好的那件先淡出，再从列表里拿掉。 */
export const FADE_MS = 200;
/** 每一叠先摆几件，多的点一下再看。 */
const FIRST_PAGE = 6;
const MORE = 12;

type Settle = (key: string, write: () => void, toast?: { message: string; undo?: () => void }) => void;

function laterKey(me: string): string {
  return `tidy-later:${me}`;
}

/** 照片的拍摄时间去掉「大约」：两个人确认过就是这个时间。 */
function confirmed(date: FuzzyDate): FuzzyDate {
  const next = { ...date };
  delete next.approx;
  return next;
}

/** 这个地方各次到访的照片里读到的定位，作为「用照片里的位置」的依据。 */
function photoGeoOfPlace(index: AtlasIndex, placeId: string): { geo: PlaceGeo; count: number } | undefined {
  const points = visitsAtPlace(index, placeId).flatMap(({ visit }) => mediaOfVisit(index, visit.id).map((m) => m.originalGeo));
  const count = points.filter(Boolean).length;
  const geo = geoFromPoints(points);
  return geo ? { geo, count } : undefined;
}

export function Tidy() {
  const { index, me, mutate } = useAtlas();
  const toast = useToast();
  const reduced = useReducedMotion();
  const buckets = useMemo(() => tidyBuckets(index, me), [index, me]);
  const [later, setLater] = useState<string[]>(() => readLocal<string[]>(laterKey(me), []));
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const [shown, setShown] = useState<Record<string, number>>({});
  const other = index.couple.people[me === 'a' ? 'b' : 'a'];

  const keys = {
    undated: buckets.undated.map((x) => `story:${x.experience.id}`),
    placeless: buckets.placeless.map((x) => `visit:${x.visit.id}`),
    unmapped: buckets.unmapped.map((x) => `place:${x.place.id}`),
    roughTimes: buckets.roughTimes.map((x) => `media:${x.media.id}`),
    pendingVoices: buckets.pendingVoices.map((x) => `voice:${x.experience.id}`),
  };
  const live = new Set(Object.values(keys).flat());
  // 已经补好、或者记录已经不在的，不再算「先放着」。
  const postponed = later.filter((k) => live.has(k));
  const hidden = new Set(postponed);
  const visibleCount = [...live].filter((k) => !hidden.has(k)).length;

  const postpone = (key: string) => {
    const next = [...postponed, key];
    setLater(next);
    writeLocal(laterKey(me), next);
  };
  const bringBack = () => {
    setLater([]);
    writeLocal(laterKey(me), undefined);
  };

  const settle: Settle = (key, write, note) => {
    const run = () => {
      try {
        write();
        if (note) toast.show(note.message, note.undo ? { action: { label: '撤销', onClick: note.undo } } : {});
      } catch (error) {
        toast.error(error instanceof Error ? error.message : '没能记下来。再试一次。');
      }
      setLeaving((set) => {
        const next = new Set(set);
        next.delete(key);
        return next;
      });
    };
    if (reduced) {
      run();
      return;
    }
    setLeaving((set) => new Set(set).add(key));
    window.setTimeout(run, FADE_MS);
  };

  function section<T>(id: keyof typeof keys, title: string, intro: ReactNode, items: readonly T[], render: (item: T, key: string) => ReactNode) {
    const list = items.map((item, i) => ({ item, key: keys[id][i]! })).filter((x) => !hidden.has(x.key));
    if (!list.length) return null;
    const limit = shown[id] ?? FIRST_PAGE;
    return (
      <section className={s.pile} aria-labelledby={`tidy-${id}`}>
        <h2 id={`tidy-${id}`} className={s.pileTitle}>
          {title}
        </h2>
        <p className={s.intro}>{intro}</p>
        <ul className={s.list}>
          {list.slice(0, limit).map(({ item, key }) => (
            <li key={key} className={s.item} data-leaving={leaving.has(key) ? '' : undefined} inert={leaving.has(key)}>
              {render(item, key)}
              <div className={s.later}>
                <Button variant="text" size="sm" onClick={() => postpone(key)}>
                  先放着
                </Button>
              </div>
            </li>
          ))}
        </ul>
        {list.length > limit && (
          <Button variant="text" onClick={() => setShown((x) => ({ ...x, [id]: limit + MORE }))}>
            再看 {Math.min(MORE, list.length - limit)} 件
          </Button>
        )}
      </section>
    );
  }

  return (
    <div className={s.page}>
      <PageTitle>待整理</PageTitle>
      {buckets.total === 0 ? (
        <EmptyState
          size="page"
          illustration="postcards"
          title="都整理好了"
          action={
            <Button variant="secondary" href="#/time">
              回到时间线
            </Button>
          }
        >
          以后随手记下的，缺了时间或地点，会在这里等你。
        </EmptyState>
      ) : visibleCount === 0 ? (
        <EmptyState
          size="page"
          illustration="postcards"
          title="剩下的都先放着了"
          action={
            <Button variant="secondary" onClick={bringBack}>
              都拿出来
            </Button>
          }
        />
      ) : (
        <>
          <p className={s.lead}>随手记下的，有空再补。一次补一两件就好，不想补的可以先放着。</p>
          {section('undated', '时间待补的回忆', '补个大概就好：只记得年份或季节也行。', buckets.undated, (item, key) => (
            <UndatedItem item={item} onSave={(time) => settle(key, () => mutate((d) => updateExperience(d, item.experience.id, { time: { start: time } }, me)), {
              message: '记下了时间。',
              undo: () => mutate((d) => d.experiences[item.experience.id] && updateExperience(d, item.experience.id, { time: item.experience.time }, me)),
            })} />
          ))}
          {section('placeless', '没有地点的到访', '点一下认出来的地方，或者写个称呼。', buckets.placeless, (item, key) => (
            <PlacelessItem index={index} item={item} onChoose={(choice) => {
              const named = choice.kind === 'place' ? index.places[choice.placeId]?.name : choice.kind === 'new' ? choice.name : undefined;
              if (!named) return;
              let made: string | undefined;
              settle(key, () => mutate((d) => {
                let placeId = choice.kind === 'place' ? choice.placeId : undefined;
                if (choice.kind === 'new') {
                  const geo = choice.geo ?? geoFromPoints(mediaOfVisit(d, item.visit.id).map((m) => m.originalGeo));
                  placeId = made = createPlace(d, geo ? { name: choice.name, geo } : { name: choice.name }, me).id;
                }
                updateVisit(d, item.visit.id, { placeId }, me);
              }), {
                message: `放进了「${named}」。`,
                undo: () => mutate((d) => {
                  if (d.visits[item.visit.id]) updateVisit(d, item.visit.id, { placeId: undefined }, me);
                  if (made && !Object.values(d.visits).some((v) => v.placeId === made)) deletePlace(d, made, me);
                }),
              });
            }} />
          ))}
          {section('unmapped', '还没放上地图的地方', '有了位置，它才会出现在地图上。', buckets.unmapped, (item, key) => (
            <UnmappedItem index={index} item={item} onUseGeo={(geo) => settle(key, () => mutate((d) => updatePlace(d, item.place.id, { geo }, me)), {
              message: `「${item.place.name}」放上地图了。`,
              undo: () => mutate((d) => d.places[item.place.id] && updatePlace(d, item.place.id, { geo: undefined }, me)),
            })} />
          ))}
          {section('roughTimes', '时间只是估计的照片', '这些时间来自文件信息，可能不准。对的话点一下，不对就改一下。', buckets.roughTimes, (item, key) => (
            <RoughItem item={item} onSave={(takenAt) => {
              const before = { takenAt: item.media.takenAt, takenAtSource: item.media.takenAtSource };
              settle(key, () => mutate((d) => updateMedia(d, item.media.id, { takenAt, takenAtSource: 'manual' }, me)), {
                message: '记下了拍摄时间。',
                undo: () => mutate((d) => d.media[item.media.id] && updateMedia(d, item.media.id, before, me)),
              });
            }} />
          ))}
          {section('pendingVoices', '等你回一句的文字', `${other.name}写了几句，你还没写。`, buckets.pendingVoices, (item) => (
            <PendingItem item={item} />
          ))}
          {postponed.length > 0 && (
            <p className={s.postponed}>
              有 {postponed.length} 件先放着了。
              <Button variant="text" size="sm" onClick={bringBack}>
                都拿出来
              </Button>
            </p>
          )}
        </>
      )}
    </div>
  );
}

/* ───────────────────────────── 每一件 ───────────────────────────── */

function Thumb({ blob, alt, href }: { blob?: BlobRef; alt: string; href?: string }) {
  const inner = blob ? (
    <BlobImage blob={blob} alt={alt} />
  ) : (
    <span className={s.emptyThumb} aria-hidden="true">
      <Postmark size={40} decorative />
    </span>
  );
  return href ? (
    <Link to={href} className={s.thumb}>
      {inner}
    </Link>
  ) : (
    <span className={s.thumb}>{inner}</span>
  );
}

function StoryName({ id, title }: { id: string; title: string }) {
  return (
    <Link to={`/e/${id}`} className={s.name}>
      {title.trim() || '没有名字的回忆'}
    </Link>
  );
}

function UndatedItem({ item, onSave }: { item: TidyStory; onSave: (time: FuzzyDate) => void }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState<FuzzyDate>();
  const { experience, cover, mediaCount, places } = item;
  return (
    <div className={s.card}>
      <div className={s.head}>
        <Thumb blob={cover?.variants.thumb} alt={cover?.caption ?? '这段回忆的封面'} />
        <div className={s.text}>
          <StoryName id={experience.id} title={experience.title} />
          <p className={s.meta}>
            {places.slice(0, 2).map((p) => (
              <PlaceChip key={p.id} place={p} size="sm" href={false} />
            ))}
            {mediaCount > 0 && <span>{mediaCount} 张照片</span>}
          </p>
        </div>
      </div>
      {open ? (
        <div className={s.fix}>
          <PostcodeDate value={date} onChange={setDate} label="什么时候" autoFocus />
          <div className={s.row}>
            <Button variant="secondary" size="sm" disabled={!date} onClick={() => date && onSave(date)}>
              记下这个时间
            </Button>
            <Button variant="text" size="sm" onClick={() => setOpen(false)}>
              收起
            </Button>
          </div>
        </div>
      ) : (
        <ChipGroup aria-label="补时间">
          <Chip selected={false} font="ui" onChange={() => setOpen(true)}>
            补个时间
          </Chip>
        </ChipGroup>
      )}
    </div>
  );
}

function PlacelessItem({ index, item, onChoose }: { index: AtlasIndex; item: TidyVisit; onChoose: (c: PlaceChoice) => void }) {
  const { visit, experience, time, media, mediaCount, photoPoint } = item;
  // 有精确到分钟的拍摄时间，才能拿前后的照片猜地方；guessPlaceFromNeighbors 自己会判断精度。
  const neighborAt = media.find((m) => m.takenAt)?.takenAt;
  return (
    <div className={s.card}>
      <div className={s.head}>
        {media.length ? (
          <span className={s.strip}>
            {media.slice(0, 3).map((m) => (
              <Thumb key={m.id} blob={m.variants.thumb} alt={m.caption ?? (m.kind === 'video' ? '视频' : '照片')} href={`/m/${m.id}`} />
            ))}
          </span>
        ) : (
          <Thumb alt="" />
        )}
        <div className={s.text}>
          <StoryName id={experience.id} title={experience.title} />
          <p className={s.meta}>
            <FuzzyTimeText time={time} />
            {mediaCount > media.length && <span>共 {mediaCount} 张</span>}
          </p>
        </div>
      </div>
      <WhereLine
        compact
        index={index}
        label={visit.title ? `「${visit.title}」在哪里` : '这次到访在哪里'}
        point={photoPoint}
        neighborAt={neighborAt}
        allowHere={false}
        onChoose={(c) => c.kind !== 'none' && onChoose(c)}
      />
    </div>
  );
}

function UnmappedItem({ index, item, onUseGeo }: { index: AtlasIndex; item: TidyPlace; onUseGeo: (geo: PlaceGeo) => void }) {
  const { place, visitCount, wishes, lastTime } = item;
  const fromPhotos = useMemo(() => photoGeoOfPlace(index, place.id), [index, place.id]);
  return (
    <div className={s.card}>
      <div className={s.head}>
        <div className={s.text}>
          <PlaceChip place={place} />
          <p className={s.meta}>
            {visitCount > 0 && <span>去过 {visitCount} 次</span>}
            {lastTime && (
              <span>
                最近一次 <FuzzyTimeText time={lastTime} />
              </span>
            )}
            {wishes.length > 0 && <span>{wishes.length} 个心愿在这里</span>}
          </p>
        </div>
      </div>
      <ChipGroup aria-label={`把「${place.name}」放上地图`}>
        {fromPhotos && (
          <SuggestionChip
            label="用照片里的位置"
            detail={fromPhotos.count > 1 ? `${fromPhotos.count} 张照片定位的中间` : '那张照片的定位'}
            accepted={false}
            onToggle={() => onUseGeo(fromPhotos.geo)}
          />
        )}
        <Button variant="text" size="sm" href={`#/p/${place.id}`}>
          去这个地方的页面放上地图
        </Button>
      </ChipGroup>
    </div>
  );
}

function roughReason(item: TidyMedia): string {
  if (item.reason === 'approx') return '标了「大约」';
  return item.media.kind === 'video' ? '来自视频文件，可能是转码时间' : '来自文件名，可能不准';
}

function RoughItem({ item, onSave }: { item: TidyMedia; onSave: (takenAt: FuzzyDate) => void }) {
  const [open, setOpen] = useState(false);
  const { media, experience, place } = item;
  const [date, setDate] = useState<FuzzyDate | undefined>(media.takenAt);
  return (
    <div className={s.card}>
      <div className={s.head}>
        <Thumb blob={media.variants.thumb} alt={media.caption ?? (media.kind === 'video' ? '视频' : '照片')} href={`/m/${media.id}`} />
        <div className={s.text}>
          <p className={s.when}>
            <FuzzyDateText date={media.takenAt} />
          </p>
          <p className={s.meta}>
            <span>{roughReason(item)}</span>
            {place && <PlaceChip place={place} size="sm" href={false} />}
            {experience && !place && <span>{experience.title.trim() || '没有名字的回忆'}</span>}
          </p>
        </div>
      </div>
      {open ? (
        <div className={s.fix}>
          {/* 来源已经写在上面（PostcodeDate 自带的说法把文件名里的时间也说成视频），这里不再重复。 */}
          <PostcodeDate value={date} onChange={setDate} label="拍摄时间" autoFocus />
          <div className={s.row}>
            <Button variant="secondary" size="sm" disabled={!date} onClick={() => date && onSave(date)}>
              记下这个时间
            </Button>
            <Button variant="text" size="sm" onClick={() => setOpen(false)}>
              收起
            </Button>
          </div>
        </div>
      ) : (
        <ChipGroup aria-label="这个时间对吗">
          {media.takenAt && (
            <Chip selected={false} font="ui" onChange={() => onSave(confirmed(media.takenAt!))}>
              没错，就是这个时间
            </Chip>
          )}
          <Chip selected={false} font="ui" onChange={() => setOpen(true)}>
            改一下
          </Chip>
        </ChipGroup>
      )}
    </div>
  );
}

function PendingItem({ item }: { item: PendingVoice }) {
  const { index } = useAtlas();
  const person = index.couple.people[item.from];
  return (
    <div className={s.card}>
      <StoryName id={item.experience.id} title={item.experience.title} />
      <VoiceBlock voice={item.voice} person={person} className={s.excerpt} />
      <div className={s.row}>
        <Button variant="secondary" size="sm" href={`#/e/${item.experience.id}`}>
          去回一句
        </Button>
      </div>
    </div>
  );
}
