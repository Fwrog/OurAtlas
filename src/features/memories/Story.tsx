import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Pause, Play } from 'lucide-react';
import { PageActions, PageTitle, useInSheet, useMapFocus } from '@/app/chrome';
import { useAtlas } from '@/app/atlas';
import { charCount, deleteExperience, MOMENT_LABEL_MAX, updateExperience, upsertVoice } from '@/model/ops';
import type { VoiceTarget } from '@/model/ops';
import { mediaOfExperience, mediaOfVisit, visitsOfExperience, visitTime, voicesOf } from '@/model/queries';
import { coverOfVisit, experienceLinks, mediaDate, storyCard } from '@/model/stories';
import type { StoryCard as StoryCardView, StoryLink } from '@/model/stories';
import type { AtlasIndex, FuzzyDate, Media, Person, PersonId, Place, Share, Visit, Voice } from '@/model/types';
import type { MapMarker } from '@/map/types';
import {
  Button, ConfirmDialog, Darkroom, darkroomItemOf, Dialog, EmptyState, Field, formatWrittenAt, FuzzyTimeText,
  IconButton, MosaicPhoto, mediaTransitionName, OverflowMenu, PhotoMosaic, PlaceChip, Postmark, PostcardImage,
  revisitNoteOf, StampMarker, TextInput, useIsPhoneLayout, useReducedMotion, useToast, VoiceAwaiting, VoiceBlock,
  VoiceEditor,
} from '@/ui';
import type { MenuEntry } from '@/ui';
import { savedText, sharedNote, sharesHolding, storyNeighbors, storyTitle, useAutosave } from './shared';
import s from './Story.module.css';

const MapCanvas = lazy(() => import('@/map/MapCanvas'));
const PEOPLE: readonly PersonId[] = ['a', 'b'];

/** /e/:id 一段故事：像读一封信。 */
export function Story() {
  const { id = '' } = useParams();
  const { index } = useAtlas();
  if (!index.experiences[id]) return <Gone />;
  // 换一段时整页重来：正在写的字、打开的对话框都属于上一段。
  return <StoryBody key={id} id={id} />;
}

function Gone() {
  const inSheet = useInSheet();
  return (
    <div className={s.story}>
      <PageTitle>一段回忆</PageTitle>
      {!inSheet && <h1 className={s.fallbackTitle}>一段回忆</h1>}
      <EmptyState illustration="envelope" title="这段回忆已经不在了"
        action={<Button href="#/time">回到时间线</Button>}>
        可能刚在另一台设备上删掉了。
      </EmptyState>
    </div>
  );
}

type Open = null | 'moment' | 'delete' | 'show';

function StoryBody({ id }: { id: string }) {
  const { index, me, mutate } = useAtlas();
  const navigate = useNavigate();
  const toast = useToast();
  const inSheet = useInSheet();
  const [open, setOpen] = useState<Open>(null);

  const card = useMemo(() => storyCard(index, id), [index, id]);
  const visits = useMemo(() => visitsOfExperience(index, id), [index, id]);
  const media = useMemo(() => mediaOfExperience(index, id), [index, id]);
  const links = useMemo(() => experienceLinks(index, id), [index, id]);
  const neighbors = useMemo(() => storyNeighbors(index, id), [index, id]);
  const shared = useMemo(() => sharesHolding(index, { experienceIds: [id], mediaIds: media.map((m) => m.id) }), [index, id, media]);
  const placeIds = useMemo(() => card?.places.map((p) => p.id) ?? [], [card]);
  useMapFocus({ placeIds, links });

  if (!card) return <Gone />;
  const experience = card.experience;
  const title = storyTitle(experience);
  const people = index.couple.people;
  const photos = media.filter((m) => m.kind === 'image');
  const date = card.time?.start ?? card.time?.end;
  const multi = visits.length > 1;
  const chapters = visits.filter((v) => !isBlankVisit(index, v));

  const setMoment = (label: string | null) => {
    const before = experience.moment;
    try {
      mutate((d) => updateExperience(d, id, { moment: label === null ? undefined : { label } }, me));
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
    if (label === null) {
      toast.show('纪念戳取下来了', {
        action: { label: '盖回去', onClick: () => mutate((d) => updateExperience(d, id, { moment: before ? { ...before } : {} }, me)) },
      });
    }
    return true;
  };

  const menu: MenuEntry[] = [
    { id: 'edit', label: '修改这段回忆', onSelect: () => navigate(`/e/${id}/edit`) },
    experience.moment
      ? { id: 'rename', label: '改纪念戳上的名字', onSelect: () => setOpen('moment') }
      : { id: 'moment', label: '设为重要时刻', onSelect: () => setOpen('moment') },
    ...(experience.moment ? [{ id: 'unmoment', label: '取下纪念戳', onSelect: () => setMoment(null) }] : []),
    ...(media.length > 1 ? [{ id: 'cover', label: '换一张封面', onSelect: () => navigate(`/e/${id}/edit`) }] : []),
    ...(photos.length > 1 ? [{ id: 'show', label: '放映这段的照片', onSelect: () => setOpen('show') }] : []),
    { id: 'share', label: '分享这段回忆', onSelect: () => navigate(`/shares/new?e=${id}`) },
    { type: 'separator' },
    { id: 'delete', label: '删除这段回忆', danger: true, onSelect: () => setOpen('delete') },
  ];

  return (
    <article className={s.story}>
      <PageTitle>{title}</PageTitle>
      <PageActions><OverflowMenu items={menu} /></PageActions>
      {!inSheet && <h1 className={s.fallbackTitle}>{title}</h1>}

      {card.cover && <Cover media={card.cover} title={title} />}

      <div className={s.meta}>
        <div className={s.metaText}>
          <p className={s.when}><FuzzyTimeText time={card.time} /></p>
          {card.places.length > 0 && (
            <ul className={s.places} aria-label="去过的地方">
              {card.places.map((p) => <li key={p.id}><PlaceChip place={p} /></li>)}
            </ul>
          )}
          <Revisit card={card} />
        </div>
        {experience.moment ? (
          <Postmark className={s.postmark} variant="commemorative" date={date} label={experience.moment.label} size={84}
            title={`重要时刻${experience.moment.label ? `：${experience.moment.label}` : ''}`} />
        ) : (
          <Postmark className={s.postmark} date={date} label={card.places[0]?.name} size={64} decorative />
        )}
      </div>

      <RouteMap places={card.places} links={links} />

      <section className={s.letters} aria-label="两个人写的话">
        {PEOPLE.map((pid) => {
          const person = people[pid];
          const own = voicesOf(index, { kind: 'experience', id }).filter((v) => v.author === pid);
          if (pid === me) return <MyVoice key={pid} target={{ kind: 'experience', id }} person={person} voice={own.at(-1)} />;
          if (own.length) return own.map((v) => <VoiceBlock key={v.id} voice={v} person={person} />);
          // 写在某一站上了，就不在这里留空位等。
          const elsewhere = visits.some((v) => voicesOf(index, { kind: 'visit', id: v.id }).some((x) => x.author === pid));
          return elsewhere ? null : <VoiceAwaiting key={pid} person={person} />;
        })}
      </section>

      {chapters.map((visit) => (
        <Chapter key={visit.id} index={index} visit={visit} withHead={multi} coverId={card.cover?.id} fallback={title} />
      ))}

      {card.fulfilledWishes.length > 0 && <Wishes card={card} index={index} visits={visits} />}

      {(neighbors.prev || neighbors.next) && (
        <nav className={s.turn} aria-label="按时间翻到别的回忆">
          {neighbors.prev ? (
            <Link to={`/e/${neighbors.prev.id}`} className={s.prev} rel="prev">
              <span className={s.turnLabel}>上一段</span>
              <span className={s.turnTitle}>{storyTitle(neighbors.prev)}</span>
            </Link>
          ) : <span />}
          {neighbors.next && (
            <Link to={`/e/${neighbors.next.id}`} className={s.next} rel="next">
              <span className={s.turnLabel}>下一段</span>
              <span className={s.turnTitle}>{storyTitle(neighbors.next)}</span>
            </Link>
          )}
        </nav>
      )}

      {open === 'moment' && (
        <MomentDialog initial={experience.moment?.label ?? ''} date={date} renaming={!!experience.moment}
          onClose={() => setOpen(null)} onSave={(label) => setMoment(label) && setOpen(null)} />
      )}
      <ConfirmDialog open={open === 'delete'} danger title={`删掉「${title}」？`}
        description={deleteText(visits.length, media.length, shared)} confirmLabel="删掉这段回忆"
        onCancel={() => setOpen(null)}
        onConfirm={() => {
          mutate((d) => deleteExperience(d, id, me));
          navigate('/time', { replace: true });
        }}>
        {shared.length > 0 && <Button variant="text" size="sm" href="#/shares">先去分享里收回</Button>}
      </ConfirmDialog>
      {open === 'show' && <Slideshow media={photos} onClose={() => setOpen(null)} />}
    </article>
  );
}

/** 说清楚会删掉什么：几站、几张照片、两个人的字；已经分享出去的链接（连同只分享了其中照片、相册的）不会跟着收回。 */
function deleteText(visits: number, media: number, shared: readonly Share[]): string {
  const parts = [visits > 1 ? `${visits} 个地方的记录` : '', media ? `${media} 张照片和视频` : '', '两个人写的话'].filter(Boolean);
  const list = parts.join('、');
  // 数字前后留空格，和别处的写法一致。
  return `这段回忆连同里面的${/^\d/.test(list) ? ' ' : ''}${list}会一起删掉，删掉后找不回来。${sharedNote(shared)}`;
}

/** 没有地点、时间、照片、文字的空到访（只写了几句话的随手记会留下一个），不单独成一章。 */
function isBlankVisit(index: AtlasIndex, visit: Visit): boolean {
  return (
    visit.placeId === undefined &&
    !visit.time?.start && !visit.time?.end &&
    !visit.title && !visit.note &&
    mediaOfVisit(index, visit.id).length === 0 &&
    voicesOf(index, { kind: 'visit', id: visit.id }).length === 0
  );
}

function Cover({ media, title }: { media: Media; title: string }) {
  // 封面用看大图的版本，抽屉再宽也不糊；视频用封面帧。
  const picture = media.kind === 'video' ? (media.variants.poster ?? media.variants.thumb) : media.variants.view;
  return (
    <Link to={`/m/${media.id}`} className={s.cover} aria-label={`看大图：${media.caption || title}`}>
      <PostcardImage photo={picture} width={media.width} height={media.height} alt="" lazy={false} />
      {media.kind === 'video' && <span className={s.play} aria-hidden="true"><Play size={22} fill="currentColor" /></span>}
    </Link>
  );
}

function Revisit({ card }: { card: StoryCardView }) {
  const note = revisitNoteOf(card);
  if (!note || !card.revisit) return null;
  return (
    <p className={s.revisit}>
      <Link to={`/e/${card.revisit.first.experience.id}`}>{note}</Link>
    </p>
  );
}

/** 我写的话：还没写时直接是一张可以写的信纸；写过的点「改一改」再写。停笔就存。 */
function MyVoice({ target, person, voice }: { target: VoiceTarget; person: Person; voice?: Voice }) {
  const { mutate, sync } = useAtlas();
  const [editing, setEditing] = useState(!voice);
  const [text, setText] = useState(voice?.text ?? '');
  const focused = useRef(false);
  const autosave = useAutosave((value) => {
    mutate((d) => {
      upsertVoice(d, target, person.id, value);
    });
  });

  // 另一台设备上改了、这里又没在写的时候，跟上库里的字。
  useEffect(() => {
    if (!focused.current && !autosave.hasPending()) setText(voice?.text ?? '');
  }, [voice?.text, autosave.hasPending]);

  const status =
    autosave.state === 'failed' ? <span role="alert">{autosave.error}</span>
      : autosave.state === 'saved' ? savedText(sync.status) : '';

  if (voice && !editing) {
    return (
      <div className={s.mine}>
        <VoiceBlock voice={voice} person={person} />
        <p className={s.voiceTools}>
          <Button variant="text" size="sm" onClick={() => setEditing(true)} aria-label="改一改我写的话">改一改</Button>
          <span className={s.saveState} aria-live="polite">{status}</span>
        </p>
      </div>
    );
  }
  return (
    <div className={s.mine} onFocus={() => (focused.current = true)}>
      <VoiceEditor person={person} value={text} writtenAt={voice?.createdAt} autoFocus={!!voice}
        aria-label={`${person.name}写的话`}
        onChange={(next) => {
          setText(next);
          autosave.schedule(next);
        }}
        onBlur={() => {
          focused.current = false;
          const ok = autosave.flush();
          if (ok !== false && text.trim()) setEditing(false);
        }} />
      <p className={s.saveState} aria-live="polite">{status}</p>
    </div>
  );
}

function Chapter({ index, visit, withHead, coverId, fallback }: {
  index: AtlasIndex; visit: Visit; withHead: boolean; coverId?: string; fallback: string;
}) {
  const headId = useId();
  const place = visit.placeId !== undefined ? index.places[visit.placeId] : undefined;
  const time = visitTime(index, visit);
  // 封面已经在最上面了，这里不再重复。
  const photos = mediaOfVisit(index, visit.id).filter((m) => m.id !== coverId);
  const voices = voicesOf(index, { kind: 'visit', id: visit.id });
  const people = index.couple.people;
  const where = place?.name ?? fallback;
  const Title = withHead ? 'h3' : 'h2';
  return (
    <section className={s.chapter} aria-labelledby={withHead ? headId : undefined}>
      {withHead && (
        <header className={s.chapterHead}>
          <Postmark date={time?.start ?? time?.end} label={place?.name} size={48} decorative />
          <div className={s.chapterText}>
            <h2 id={headId} className={s.chapterPlace}>
              <PlaceChip place={place ?? null} size="sm" />
            </h2>
            <p className={s.chapterTime}><FuzzyTimeText time={time} /></p>
          </div>
        </header>
      )}
      {visit.title && <Title className={s.visitTitle}>{visit.title}</Title>}
      {visit.note && <p className={s.note}>{visit.note}</p>}
      {voices.map((v) => people[v.author] && <VoiceBlock key={v.id} voice={v} person={people[v.author]} />)}
      {photos.length > 0 && (
        // 页首已经有一张大封面：这一章只剩一张时按行高摆，不再铺成整行宽、像把封面又放了一遍。
        <PhotoMosaic className={s.mosaic} items={photos} seed={visit.id} aria-label={`${where}的照片`}
          fillSingle={!coverId}
          renderItem={(m) => (
            <MosaicPhoto photo={m.variants.thumb} kind={m.kind} href={`#/m/${m.id}`}
              alt={m.caption?.trim() || `${where}的${m.kind === 'video' ? '视频' : '照片'}`}
              viewTransitionName={mediaTransitionName(m.id)} />
          )} />
      )}
    </section>
  );
}

/** 这段回忆实现了的心愿：当时许下的空邮票位，旁边贴上后来在那里拍的照片。 */
function Wishes({ card, index, visits }: { card: StoryCardView; index: AtlasIndex; visits: Visit[] }) {
  const headId = useId();
  return (
    <section className={s.wishes} aria-labelledby={headId}>
      <h2 id={headId} className={s.sectionLabel}>当时许的愿</h2>
      {card.fulfilledWishes.map((wish) => {
        const place = wish.placeId !== undefined ? index.places[wish.placeId] : undefined;
        const visit = visits.find((v) => wish.placeId !== undefined && v.placeId === wish.placeId) ?? visits[0];
        const now = (visit && coverOfVisit(index, visit.id)) ?? card.cover;
        const label = place?.name ?? wish.title;
        return (
          <div key={wish.id} className={s.wish}>
            <StampMarker variant="wish" size="card" label={label} aria-label={`心愿：${wish.title}`} />
            <div className={s.wishText}>
              <p className={s.wishTitle}>{wish.title}</p>
              {wish.note && <p className={s.wishNote}>{wish.note}</p>}
              <p className={s.wishWhen}>许于 {formatWrittenAt(wish.createdAt)}</p>
            </div>
            {now && (
              <StampMarker size="card" photo={now.variants.thumb} label={label} date={mediaDate(index, now)}
                href={`#/m/${now.id}`} aria-label={`后来在${label}拍的照片`} />
            )}
          </div>
        );
      })}
    </section>
  );
}

/**
 * 手机上抽屉是全开的，看不到背后的大地图：几个地方都有坐标时，在页内放一张小小的纸面地图。
 * 滚到附近才画，免得每打开一段故事就多建一个地图。
 */
function RouteMap({ places, links }: { places: Place[]; links: StoryLink[] }) {
  const phone = useIsPhoneLayout();
  const box = useRef<HTMLDivElement | null>(null);
  const [near, setNear] = useState(false);
  const markers = useMemo<MapMarker[]>(
    () => places.flatMap((p) => (p.geo ? [{ id: p.id, point: p.geo.point, precision: p.geo.precision, kind: 'place' as const, label: p.name }] : [])),
    [places],
  );
  const show = phone && markers.length > 1;
  useEffect(() => {
    const el = box.current;
    if (!show || near || !el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setNear(true);
    }, { rootMargin: '200px 0px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [show, near]);
  if (!show) return null;
  // 连线不是确认过的路线时，MapCanvas 自己会写上「先后顺序，不是走过的路」。
  return (
    <div className={s.routeMap}>
      <div ref={box} className={s.mapBox}>
        {near && (
          <Suspense fallback={null}>
            <MapCanvas markers={markers} links={links} basemap="paper" gestures="cooperative" controls={false} />
          </Suspense>
        )}
      </div>
    </div>
  );
}

function MomentDialog({ initial, date, renaming, onClose, onSave }: {
  initial: string; date?: FuzzyDate; renaming: boolean; onClose: () => void; onSave: (label: string) => void;
}) {
  const [label, setLabel] = useState(initial);
  const count = charCount(label.trim());
  const tooLong = count > MOMENT_LABEL_MAX;
  return (
    <Dialog open onClose={onClose} size="sm" closeOnBackdrop={false}
      title={renaming ? '改纪念戳上的名字' : '设为重要时刻'}
      description="名字会印在纪念戳上，不起名字也可以。"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>先不了</Button>
          <Button variant="primary" disabled={tooLong} onClick={() => onSave(label)}>
            {renaming ? '换上这个名字' : '盖上纪念戳'}
          </Button>
        </>
      }>
      <form className={s.momentForm} onSubmit={(e) => {
        e.preventDefault();
        if (!tooLong) onSave(label);
      }}>
        <Postmark variant="commemorative" date={date} label={label.trim() || undefined} size={96} decorative />
        <Field label="纪念戳上的名字" aside={tooLong ? `多了 ${count - MOMENT_LABEL_MAX} 个字` : `最多 ${MOMENT_LABEL_MAX} 个字`}
          error={tooLong ? `最多 ${MOMENT_LABEL_MAX} 个字，改短一点。` : undefined}>
          <TextInput variant="line" hand value={label} placeholder="比如：在一起" data-autofocus=""
            onChange={(e) => setLabel(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}

/** 放映：暗房里一张张自动往下翻。减少动态效果时没有滑动，停留更久。 */
function Slideshow({ media, onClose }: { media: Media[]; onClose: () => void }) {
  const items = useMemo(() => media.map(darkroomItemOf), [media]);
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const last = items.length - 1;
  const running = playing && index < last;
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => setIndex((i) => Math.min(i + 1, last)), reduced ? 6000 : 4000);
    return () => clearTimeout(timer);
  }, [running, index, last, reduced]);
  const toggle = () => {
    if (running) setPlaying(false);
    else {
      if (index >= last) setIndex(0);
      setPlaying(true);
    }
  };
  return (
    <Darkroom items={items} index={index} onIndexChange={setIndex} onClose={onClose} defaultChromeVisible
      viewTransition={false} aria-label="放映这段回忆的照片"
      menu={<IconButton variant="onDark" icon={running ? <Pause size={20} /> : <Play size={20} />}
        aria-label={running ? '停一下' : index >= last ? '从头再放一遍' : '接着放'} onClick={toggle} />} />
  );
}
