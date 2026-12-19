/**
 * /e/:id/edit 修改：同一张信纸，载入已有的经历。标题、时间、各站（地点、时间、备注、照片）、
 * 我写的话可以改；对方写的话只读。照片可以拿掉、设为封面、挪到另一站、调顺序、改拍摄时间、恢复相机时间。
 * 改动随写随存成草稿 'edit:<id>'；没收好就离开时问一句。
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useBlocker, useNavigate, useSearchParams } from 'react-router-dom';
import { X } from 'lucide-react';
import { useAtlas } from '@/app/atlas';
import { formatFuzzyDate, formatFuzzyTime, fuzzyDateParts, hasKnownTime, timeFromMedia } from '@/model/fuzzyDate';
import { medianPoint } from '@/model/geo';
import { experienceTime, mediaOfExperience, voicesOf } from '@/model/queries';
import { titleHint, type NeighborItem } from '@/model/suggest';
import type { BlobRef, FuzzyDate, FuzzyTime, GeoPoint, ID, Media, PersonId, TakenAtSource } from '@/model/types';
import { sharedNote, sharesHolding } from '@/features/memories/shared';
import {
  Button,
  ConfirmDialog,
  Dialog,
  EmptyState,
  IconButton,
  LetterSheet,
  OverflowMenu,
  PostcodeDate,
  Switch,
  TextArea,
  TextInput,
  VoiceAwaiting,
  VoiceBlock,
  VoiceEditor,
  useReducedMotion,
  useToast,
  type MenuEntry,
} from '@/ui';
import type { DraftPhoto } from './draft';
import {
  applyEdit,
  editDraftOf,
  editedTakenAt,
  isDirty,
  newStop,
  sameJson,
  sanitizeEditSession,
  unseenLoss,
  visitLoss,
  type EditDraft,
  type EditItem,
  type EditSession,
  type EditStop,
} from './edit';
import { LetterFrame, ResumeNote, SEAL_MS, SealStamp, useLeave } from './LetterFrame';
import { isIOS } from './local';
import { MomentField } from './MomentField';
import { PendingNotes, PendingTile, PhotoThumb, PickPhotos, photoAlt } from './Photos';
import { useAutosave } from './useAutosave';
import { useIngest } from './useIngest';
import { WhenLine } from './WhenLine';
import { WhereLine } from './WhereLine';
import s from './Letter.module.css';

/** 编辑中一张照片现在的样子（考虑还没收好的时间修改）。 */
interface ItemView {
  item: EditItem;
  thumb: BlobRef;
  kind: 'image' | 'video';
  takenAt?: FuzzyDate;
  source: TakenAtSource;
  geo?: GeoPoint;
  /** 库里的照片。 */
  media?: Media;
  photo?: DraftPhoto;
}

function viewOf(index: { media: Record<string, Media> }, cur: EditDraft, item: EditItem): ItemView | undefined {
  if ('photo' in item) {
    const m = item.photo.media;
    return { item, photo: item.photo, thumb: m.variants.thumb, kind: m.kind, takenAt: m.takenAt, source: m.takenAtSource, geo: m.originalGeo };
  }
  const media = index.media[item.mediaId];
  if (!media) return undefined;
  const edit = cur.times[media.id];
  return {
    item,
    media,
    thumb: media.variants.thumb,
    kind: media.kind,
    takenAt: editedTakenAt(media, edit),
    source: edit ? (edit === 'restore' ? (media.takenAtFile?.approx ? 'file' : 'exif') : 'manual') : media.takenAtSource,
    geo: media.originalGeo,
  };
}

function move<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, item!);
  return next;
}

/** 别处改过、我没动过的字段，跟上库里现在的样子（只管标题这类单值字段）。 */
function rebase(saved: EditSession, fresh: EditDraft): EditSession {
  const orig = { ...saved.orig };
  const cur = { ...saved.cur };
  for (const k of ['title', 'time', 'text', 'moment', 'orderConfirmed', 'cover'] as const) {
    if (sameJson(cur[k], orig[k]) && !sameJson(orig[k], fresh[k])) {
      (orig as Record<string, unknown>)[k] = fresh[k];
      (cur as Record<string, unknown>)[k] = fresh[k];
    }
  }
  return { orig, cur };
}

export function EditLetter({ id }: { id: string }) {
  const atlas = useAtlas();
  const { index, me, device, canWrite, loadDraft, saveDraft, clearDraft, discardBlobs, putBlob, mutate } = atlas;
  const [query] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const reduced = useReducedMotion();
  const leave = useLeave(`/e/${id}`);
  const titleId = useId();
  const key = `edit:${id}`;
  const [wishId] = useState(() => {
    const w = query.get('wish');
    return w && index.wishes[w] ? w : undefined;
  });
  const [session, setSession] = useState<EditSession | undefined>(() => {
    const orig = editDraftOf(index, id, me);
    return orig && { orig, cur: structuredClone(orig) };
  });
  const [resume, setResume] = useState<EditSession | 'checking' | null>('checking');
  const [error, setError] = useState('');
  const [sealed, setSealed] = useState<{ date?: FuzzyDate } | null>(null);
  const [timeFor, setTimeFor] = useState<{ stop: string; item: string } | null>(null);
  const [dropStop, setDropStop] = useState<string | null>(null);
  const discardQueue = useRef<BlobRef[]>([]);
  const draftError = useRef(false);
  const leaving = useRef(false);
  const sealTimer = useRef<number | undefined>(undefined);
  // 人在「删掉这一站？」「这些也一起删掉？」里已经同意删掉的照片和话。
  const agreed = useRef(new Set<ID>());
  const [lossCheck, setLossCheck] = useState<ReturnType<typeof unseenLoss> | null>(null);
  const exp = index.experiences[id];
  const people = index.couple.people;
  const other: PersonId = me === 'a' ? 'b' : 'a';

  const dirty = !!session && (isDirty(session) || !!wishId) && !sealed;
  const changed = !!session && isDirty(session);
  const { flush, markStored, stop } = useAutosave({
    draftKey: key,
    value: session,
    enabled: resume === null && !sealed && !!session,
    empty: !changed,
    save: saveDraft,
    clear: clearDraft,
    onError: (e) => {
      if (draftError.current) return;
      draftError.current = true;
      toast.error(`改动没能存成草稿（${e.message}）。改完记得收好。`);
    },
  });

  // 盖戳时人已经按了返回：不要再把那一页换成这段故事。
  useEffect(() => () => window.clearTimeout(sealTimer.current), []);

  useEffect(() => {
    let live = true;
    loadDraft<unknown>(key).then(
      (raw) => {
        if (!live) return;
        const found = sanitizeEditSession(raw, id);
        setResume(found && isDirty(found) ? found : null);
      },
      (e: Error) => {
        if (!live) return;
        toast.error(e.message);
        setResume(null);
      },
    );
    return () => {
      live = false;
    };
  }, [key, id, loadDraft, toast]);

  // 没收好的改动：站内跳走时问一句，关掉网页时让浏览器提醒。
  const changedRef = useRef(false);
  useLayoutEffect(() => {
    changedRef.current = changed && !sealed;
  });
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !leaving.current && changedRef.current && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (!changed || sealed) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [changed, sealed]);

  const update = (fn: (cur: EditDraft) => EditDraft) => setSession((x) => x && { ...x, cur: fn(x.cur) });
  const updateStop = (stopKey: string, fn: (st: EditStop) => EditStop) =>
    update((cur) => ({ ...cur, stops: cur.stops.map((st) => (st.key === stopKey ? fn(st) : st)) }));

  const ingest = useIngest({
    keepOriginal: device.keepOriginal,
    putBlob,
    discardBlobs,
    onReady: (photo, tag) =>
      update((cur) => {
        const stops = cur.stops.length ? cur.stops : [newStop()];
        const target = stops.find((st) => st.key === tag) ?? stops[stops.length - 1]!;
        return { ...cur, stops: stops.map((st) => (st === target ? { ...st, items: [...st.items, { key: photo.key, photo }] } : st)) };
      }),
    onWarnings: (list) => list.forEach((w) => toast.show(w, { duration: 9000 })),
  });

  // 拿掉新放进来的照片：先存好不再引用它的草稿，再删掉暂存的文件。
  useEffect(() => {
    if (!discardQueue.current.length) return;
    const refs = discardQueue.current;
    discardQueue.current = [];
    flush()
      .then(() => discardBlobs(refs))
      .catch(() => undefined);
  }, [session, flush, discardBlobs]);

  const derivedAll = useMemo(() => (exp ? experienceTime(index, { ...exp, time: {} }) : undefined), [index, exp]);
  const derivedSource: TakenAtSource = useMemo(
    () => (mediaOfExperience(index, id).every((m) => !m.takenAt || m.takenAtSource === 'exif') ? 'exif' : 'file'),
    [index, id],
  );

  if (!session) {
    return (
      <LetterFrame title="修改这段回忆" titleId={titleId} onClose={leave} action={null}>
        <EmptyState
          size="page"
          illustration="envelope"
          title="找不到这段回忆"
          action={
            <Button variant="secondary" href="#/time">
              回到时间线
            </Button>
          }
        >
          可能已经被删掉了，或者链接不完整。
        </EmptyState>
      </LetterFrame>
    );
  }

  const { cur } = session;
  const working = ingest.pending.filter((p) => !p.error).length;
  const canSave = dirty && !!exp && !working && resume === null && !sealed;
  const views = new Map<string, ItemView[]>(
    cur.stops.map((st) => [st.key, st.items.map((it) => viewOf(index, cur, it)).filter((v): v is ItemView => !!v)]),
  );
  const batch: NeighborItem[] = cur.stops.flatMap((st) =>
    (views.get(st.key) ?? []).map((v) => ({
      takenAt: v.takenAt,
      geo: v.geo,
      ...(st.place?.kind === 'place' ? { placeId: st.place.placeId } : {}),
    })),
  );
  const stopTime = (st: EditStop): FuzzyTime | undefined =>
    hasKnownTime(st.time)
      ? st.time
      : timeFromMedia((views.get(st.key) ?? []).map((v) => v.takenAt).filter((d): d is FuzzyDate => !!d));
  const stopLabel = (st: EditStop): string => {
    if (st.place?.kind === 'place') return index.places[st.place.placeId]?.name ?? '地点待补的那一站';
    if (st.place?.kind === 'new') return st.place.name;
    const t = stopTime(st);
    return t ? formatFuzzyTime(t) : '地点和时间都待补的那一站';
  };
  const overall = hasKnownTime(cur.time) ? cur.time : derivedAll;
  const placeNames = cur.stops.flatMap((st) => {
    if (st.place?.kind === 'new') return [{ name: st.place.name }];
    const p = st.place?.kind === 'place' ? index.places[st.place.placeId] : undefined;
    return p ? [{ name: p.name, area: p.area }] : [];
  });
  const hint = titleHint({ time: overall, places: placeNames });
  const mine = voicesOf(index, { kind: 'experience', id }).filter((v) => v.author === me).at(-1);
  const theirs = voicesOf(index, { kind: 'experience', id }).filter((v) => v.author === other).at(-1);
  const ios = isIOS();

  function removeItem(st: EditStop, at: number) {
    const item = st.items[at];
    if (!item) return;
    updateStop(st.key, (x) => ({ ...x, items: x.items.filter((_, i) => i !== at) }));
    if ('photo' in item) {
      discardQueue.current.push(...Object.values(item.photo.media.variants));
      return;
    }
    if (cur.cover === item.mediaId) update((c) => ({ ...c, cover: undefined }));
    const shared = sharedNote(sharesHolding(index, { experienceIds: [id], mediaIds: [item.mediaId] }));
    toast.show(`拿掉了一张。收好改动以后才会真的删掉。${shared}`, {
      ...(shared ? { duration: 9000 } : {}),
      action: {
        label: '放回去',
        onClick: () =>
          updateStop(st.key, (x) =>
            x.items.some((i) => i.key === item.key) ? x : { ...x, items: [...x.items.slice(0, at), item, ...x.items.slice(at)] },
          ),
      },
    });
  }

  function photoMenu(st: EditStop, si: number, v: ItemView, at: number): MenuEntry[] {
    const last = st.items.length - 1;
    const entries: MenuEntry[] = [];
    if (v.media) {
      const isCover = cur.cover === v.media.id;
      entries.push({
        id: 'cover',
        label: isCover ? '已经是封面' : '设为封面',
        disabled: isCover,
        onSelect: () => update((c) => ({ ...c, cover: v.media!.id })),
      });
    }
    entries.push(
      { id: 'earlier', label: '往前挪', disabled: at === 0, onSelect: () => updateStop(st.key, (x) => ({ ...x, items: move(x.items, at, at - 1) })) },
      { id: 'later', label: '往后挪', disabled: at === last, onSelect: () => updateStop(st.key, (x) => ({ ...x, items: move(x.items, at, at + 1) })) },
    );
    cur.stops.forEach((target, ti) => {
      if (ti === si) return;
      entries.push({
        id: `to-${target.key}`,
        label: `挪到「${stopLabel(target)}」`,
        onSelect: () =>
          update((c) => ({
            ...c,
            stops: c.stops.map((x) =>
              x.key === st.key
                ? { ...x, items: x.items.filter((i) => i.key !== v.item.key) }
                : x.key === target.key
                  ? { ...x, items: [...x.items, v.item] }
                  : x,
            ),
          })),
      });
    });
    entries.push({ id: 'time', label: '改拍摄时间', onSelect: () => setTimeFor({ stop: st.key, item: v.item.key }) });
    const file = v.media?.takenAtFile ?? v.photo?.media.takenAtFile;
    if (file && !sameJson(file, v.takenAt)) {
      entries.push({ id: 'restore', label: '恢复相机时间', onSelect: () => restoreTime(v) });
    }
    entries.push({ type: 'separator' }, { id: 'remove', label: '从这段回忆里拿掉', danger: true, onSelect: () => removeItem(st, at) });
    return entries;
  }

  function setPhotoTime(v: ItemView, next: FuzzyDate | undefined) {
    if (v.photo) {
      const photoKey = v.photo.key;
      update((c) => ({
        ...c,
        stops: c.stops.map((st) => ({
          ...st,
          items: st.items.map((i) => {
            if (i.key !== photoKey || !('photo' in i)) return i;
            const media = { ...i.photo.media, takenAtSource: (next ? 'manual' : 'unknown') as TakenAtSource };
            if (next) media.takenAt = next;
            else delete media.takenAt;
            return { ...i, photo: { ...i.photo, media } };
          }),
        })),
      }));
      return;
    }
    const media = v.media!;
    update((c) => {
      const times = { ...c.times };
      if (sameJson(next, media.takenAt)) delete times[media.id];
      else times[media.id] = { takenAt: next ?? null };
      return { ...c, times };
    });
  }

  function restoreTime(v: ItemView) {
    if (v.photo) {
      const file = v.photo.media.takenAtFile;
      if (!file) return;
      const photoKey = v.photo.key;
      update((c) => ({
        ...c,
        stops: c.stops.map((st) => ({
          ...st,
          items: st.items.map((i) =>
            i.key === photoKey && 'photo' in i
              ? { ...i, photo: { ...i.photo, media: { ...i.photo.media, takenAt: { ...file }, takenAtSource: file.approx ? 'file' : 'exif' } } }
              : i,
          ),
        })),
      }));
      return;
    }
    const media = v.media!;
    update((c) => {
      const times = { ...c.times };
      if (sameJson(media.takenAt, media.takenAtFile)) delete times[media.id];
      else times[media.id] = 'restore';
      return { ...c, times };
    });
  }

  function stopMenu(st: EditStop, si: number): MenuEntry[] {
    return [
      { id: 'earlier', label: '往前挪这一站', disabled: si === 0, onSelect: () => update((c) => ({ ...c, stops: move(c.stops, si, si - 1) })) },
      {
        id: 'later',
        label: '往后挪这一站',
        disabled: si === cur.stops.length - 1,
        onSelect: () => update((c) => ({ ...c, stops: move(c.stops, si, si + 1) })),
      },
      { type: 'separator' },
      {
        id: 'drop',
        label: '删掉这一站',
        danger: true,
        onSelect: () => {
          const loss = dropLossOf(st);
          if (loss.photos || loss.voices.length) setDropStop(st.key);
          else dropStopNow(st.key);
        },
      },
    ];
  }

  /** 删掉这一站会跟着没的：这一站的照片（连同库里刚加进来、这里还没显示的），和写在这一站的话。 */
  function dropLossOf(st: EditStop) {
    const loss =
      st.visitId && index.visits[st.visitId]?.experienceId === id
        ? visitLoss(index, st.visitId, cur.stops.filter((x) => x.key !== st.key))
        : { media: [], voices: [] };
    const media = [...new Set([...st.items.flatMap((i) => ('mediaId' in i ? [i.mediaId] : [])), ...loss.media])];
    return { media, voices: loss.voices, photos: st.items.filter((i) => 'photo' in i).length + media.length };
  }

  /** 收好前发现要删的那几站上还有这里没显示的东西，人选了留下：按原来的位置放回去。 */
  function keepStops(keys: readonly string[]) {
    if (!session) return;
    const { orig } = session;
    update((c) => {
      const kept = new Set(c.stops.flatMap((x) => x.items.flatMap((i) => ('mediaId' in i ? [i.mediaId] : []))));
      const stops = [...c.stops];
      orig.stops.forEach((o, at) => {
        if (!keys.includes(o.key) || stops.some((x) => x.key === o.key)) return;
        stops.splice(Math.min(at, stops.length), 0, { ...o, items: o.items.filter((i) => !('mediaId' in i) || !kept.has(i.mediaId)) });
      });
      return { ...c, stops };
    });
  }

  function dropStopNow(stopKey: string) {
    const st = cur.stops.find((x) => x.key === stopKey);
    if (!st) return;
    for (const item of st.items) if ('photo' in item) discardQueue.current.push(...Object.values(item.photo.media.variants));
    update((c) => {
      const removed = new Set(st.items.map((i) => ('mediaId' in i ? i.mediaId : '')));
      return { ...c, stops: c.stops.filter((x) => x.key !== stopKey), cover: c.cover && removed.has(c.cover) ? undefined : c.cover };
    });
    setDropStop(null);
  }

  function seal(e?: FormEvent) {
    e?.preventDefault();
    if (!session || !canSave) return;
    setError('');
    // 删掉的那几站上，另一个人可能刚放了照片；写在那一站的话这里也看不到。先问一句。
    const unseen = unseenLoss(index, session, agreed.current);
    if (unseen.media.length || unseen.voices.length) {
      setLossCheck(unseen);
      return;
    }
    try {
      mutate((d) => applyEdit(d, session, me, wishId ? { wishId } : {}));
    } catch (err) {
      setError(err instanceof Error ? err.message : '没能收好改动。再点一次试试。');
      return;
    }
    leaving.current = true;
    stop();
    clearDraft(key).catch(() => undefined);
    const go = () => navigate(`/e/${id}`, { replace: true });
    if (reduced) {
      go();
      return;
    }
    setSealed({ date: overall?.start ?? overall?.end });
    sealTimer.current = window.setTimeout(go, SEAL_MS);
  }

  const continueDraft = () => {
    if (!resume || resume === 'checking') return;
    const fresh = editDraftOf(index, id, me);
    const next = fresh ? rebase(resume, fresh) : resume;
    markStored(next);
    setSession(next);
    setResume(null);
  };
  const restart = () => {
    if (!resume || resume === 'checking') return;
    const refs = resume.cur.stops.flatMap((st) => st.items.flatMap((i) => ('photo' in i ? Object.values(i.photo.media.variants) : [])));
    setResume(null);
    clearDraft(key)
      .then(() => discardBlobs(refs))
      .catch(() => undefined);
  };

  const blocked = resume !== null || !!sealed;
  const timeTarget = timeFor ? views.get(timeFor.stop)?.find((v) => v.item.key === timeFor.item) : undefined;
  const dropping = dropStop ? cur.stops.find((x) => x.key === dropStop) : undefined;
  const droppingLoss = dropping ? dropLossOf(dropping) : undefined;
  const orphanPending = ingest.pending.filter((p) => !cur.stops.some((st) => st.key === p.tag));

  return (
    <LetterFrame
      title="修改这段回忆"
      titleId={titleId}
      onClose={leave}
      onFiles={blocked ? undefined : (files) => ingest.add(files, cur.stops[cur.stops.length - 1]?.key)}
      notice={
        !exp
          ? '这段回忆刚被另一台设备删掉了。改动还在草稿里，没法再收进去。'
          : canWrite
            ? undefined
            : '这台设备连不上仓库：收好的改动先留在这台设备上。'
      }
      action={
        <Button type="submit" form={`${titleId}-form`} variant="primary" size="sm" disabled={!canSave}>
          收好改动
        </Button>
      }
    >
      <LetterSheet as="form" id={`${titleId}-form`} writing airmail className={s.letter} aria-labelledby={titleId} onSubmit={seal}>
        {sealed && <SealStamp date={sealed.date} moment={cur.moment} />}
        {resume && resume !== 'checking' && (
          <ResumeNote summary="：上次改到一半的地方" onContinue={continueDraft} onRestart={restart} />
        )}
        <div className={s.body} inert={blocked}>
          {wishId && (
            <p className={s.wish}>
              <span>收好后，这段回忆会记作实现了心愿「{index.wishes[wishId]?.title}」。</span>
            </p>
          )}
          <TextInput
            variant="line"
            hand
            className={s.title}
            value={cur.title}
            aria-label="这段回忆的名字，可以不写"
            placeholder={hint ? `起个名字，比如「${hint}」` : '给这段回忆起个名字'}
            onChange={(e) => update((c) => ({ ...c, title: e.target.value }))}
          />
          <section className={s.meta} aria-label="什么时候">
            <WhenLine
              derived={derivedAll}
              derivedSource={derivedSource}
              allowUnknown={false}
              choice={hasKnownTime(cur.time) ? { kind: 'set', time: cur.time, from: 'manual' } : { kind: 'none' }}
              onChoose={(c) => update((x) => ({ ...x, time: c.kind === 'set' ? c.time : {} }))}
            />
          </section>

          <section className={s.stops} aria-labelledby={`${titleId}-stops`}>
            <h2 id={`${titleId}-stops`} className={s.sectionTitle}>
              {cur.stops.length > 1 ? '这几站' : '在哪里'}
            </h2>
            <ul className={s.groupList}>
              {cur.stops.map((st, si) => {
                const list = views.get(st.key) ?? [];
                const own = list.map((v) => v.takenAt).filter((d): d is FuzzyDate => !!d);
                const point = medianPoint(list.map((v) => v.geo));
                const showTime = cur.stops.length > 1 || hasKnownTime(st.time);
                const pending = ingest.pending.filter((p) => p.tag === st.key);
                return (
                  <li key={st.key} className={s.groupCard} aria-label={stopLabel(st)}>
                    <div className={s.stopHead}>
                      <OverflowMenu label={`「${stopLabel(st)}」这一站的更多操作`} items={stopMenu(st, si)} />
                    </div>
                    {(list.length > 0 || pending.length > 0) && (
                      <ul className={s.tray}>
                        {list.map((v, at) => (
                          <PhotoThumb
                            key={v.item.key}
                            thumb={v.thumb}
                            kind={v.kind}
                            alt={photoAlt({ kind: v.kind, takenAt: v.takenAt, caption: v.media?.caption })}
                            badge={v.media && cur.cover === v.media.id ? '封面' : undefined}
                            action={<OverflowMenu variant="paper" size="sm" label="这张照片的更多操作" items={photoMenu(st, si, v, at)} />}
                          />
                        ))}
                        {pending.map((p) => (
                          <PendingTile key={p.key} item={p} onCancel={() => ingest.cancel(p.key)} />
                        ))}
                      </ul>
                    )}
                    <PickPhotos variant="inline" label="放几张到这一站" onFiles={(files) => ingest.add(files, st.key)} />
                    {showTime && (
                      <WhenLine
                        compact
                        label={`「${stopLabel(st)}」这一站的时间`}
                        derived={timeFromMedia(own)}
                        derivedSource={list.every((v) => !v.takenAt || v.source === 'exif') ? 'exif' : 'file'}
                        allowUnknown={false}
                        choice={hasKnownTime(st.time) ? { kind: 'set', time: st.time, from: 'manual' } : { kind: 'none' }}
                        onChoose={(c) => updateStop(st.key, (x) => {
                          const next = { ...x };
                          if (c.kind === 'set') next.time = c.time;
                          else delete next.time;
                          return next;
                        })}
                      />
                    )}
                    <WhereLine
                      compact
                      label={`「${stopLabel(st)}」在哪里`}
                      index={index}
                      choice={st.place}
                      onChoose={(c) => updateStop(st.key, (x) => ({ ...x, place: c }))}
                      point={point}
                      neighborAt={own.find((d) => fuzzyDateParts(d)?.minute !== undefined)}
                      batch={batch}
                      iosHint={ios && own.length > 0 && !point}
                    />
                    <TextArea
                      variant="letter"
                      minRows={1}
                      value={st.note}
                      aria-label={`「${stopLabel(st)}」这一站的备注`}
                      placeholder="这一站的备注（可以不写）"
                      onChange={(e) => updateStop(st.key, (x) => ({ ...x, note: e.target.value }))}
                    />
                  </li>
                );
              })}
            </ul>
            {orphanPending.length > 0 && (
              <ul className={s.tray}>
                {orphanPending.map((p) => (
                  <PendingTile key={p.key} item={p} onCancel={() => ingest.cancel(p.key)} />
                ))}
              </ul>
            )}
            <PendingNotes pending={ingest.pending} />
            <div className={s.row}>
              <Button variant="text" onClick={() => update((c) => ({ ...c, stops: [...c.stops, newStop()] }))}>
                再加一站
              </Button>
            </div>
            {cur.stops.length > 1 && (
              <Switch
                checked={cur.orderConfirmed}
                label="这些地方的先后就是我们走过的路线"
                description={
                  cur.orderConfirmed
                    ? '地图上会按这个先后用实线把这几站连起来。'
                    : '不打开时，地图上用虚线按记录的先后连起来，并注明「先后顺序，不是走过的路」。'
                }
                onChange={(on) => update((c) => ({ ...c, orderConfirmed: on }))}
              />
            )}
          </section>

          <MomentField
            value={cur.moment}
            date={overall?.start}
            onChange={(moment) =>
              update((c) => {
                const next = { ...c };
                if (moment) next.moment = moment;
                else delete next.moment;
                return next;
              })
            }
          />

          <VoiceEditor
            person={people[me]}
            value={cur.text}
            writtenAt={mine?.createdAt}
            minRows={4}
            placeholder="那天发生了什么？"
            onChange={(text) => update((c) => ({ ...c, text }))}
          />
          {theirs ? (
            <figure className={s.theirs}>
              <figcaption className={s.quiet}>这是{people[other].name}写的，只有{people[other].name}能改</figcaption>
              <VoiceBlock voice={theirs} person={people[other]} />
            </figure>
          ) : (
            <VoiceAwaiting person={people[other]} />
          )}
          {error && (
            <p className={s.problem} role="alert">
              {error}
            </p>
          )}
        </div>
      </LetterSheet>

      {timeTarget && (
        <PhotoTimeDialog
          key={timeTarget.item.key}
          view={timeTarget}
          onClose={() => setTimeFor(null)}
          onSave={(next) => {
            setPhotoTime(timeTarget, next);
            setTimeFor(null);
          }}
          onRestore={() => {
            restoreTime(timeTarget);
            setTimeFor(null);
          }}
        />
      )}
      <ConfirmDialog
        open={!!dropping}
        title="删掉这一站？"
        description={
          droppingLoss &&
          `连同这一站的${countText(droppingLoss.photos, droppingLoss.voices.length)}。收好改动以后才会真的删掉。${sharedNote(
            sharesHolding(index, { experienceIds: [id], mediaIds: droppingLoss.media }),
          )}`
        }
        danger
        confirmLabel="删掉这一站"
        cancelLabel="留着"
        onConfirm={() => {
          if (!dropping || !droppingLoss) return;
          for (const x of [...droppingLoss.media, ...droppingLoss.voices]) agreed.current.add(x);
          dropStopNow(dropping.key);
        }}
        onCancel={() => setDropStop(null)}
      />
      <ConfirmDialog
        open={!!lossCheck}
        title="这些也一起删掉？"
        description={
          lossCheck &&
          `删掉的${lossCheck.stops.length > 1 ? '那几站' : '那一站'}上还有${countText(lossCheck.media.length, lossCheck.voices.length)}，` +
            '这里没显示，可能是另一个人刚放进来的。收好改动会把它们一起删掉。'
        }
        danger
        confirmLabel="一起删掉"
        cancelLabel={lossCheck && lossCheck.stops.length > 1 ? '留下那几站' : '留下那一站'}
        onConfirm={() => {
          if (!lossCheck) return;
          for (const x of [...lossCheck.media, ...lossCheck.voices]) agreed.current.add(x);
          setLossCheck(null);
          seal();
        }}
        onCancel={() => {
          if (lossCheck) keepStops(lossCheck.stops);
          setLossCheck(null);
        }}
      />
      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="还没收好，先离开吗？"
        description="改动已经存成这台设备上的草稿，下次打开修改还能接着改。"
        confirmLabel="先离开"
        cancelLabel="继续改"
        onConfirm={() => blocker.proceed?.()}
        onCancel={() => blocker.reset?.()}
      />
    </LetterFrame>
  );
}

function PhotoTimeDialog({
  view,
  onClose,
  onSave,
  onRestore,
}: {
  view: ItemView;
  onClose: () => void;
  onSave: (next: FuzzyDate | undefined) => void;
  onRestore: () => void;
}) {
  const [date, setDate] = useState<FuzzyDate | undefined>(view.takenAt);
  const file = view.media?.takenAtFile ?? view.photo?.media.takenAtFile;
  const withTime = fuzzyDateParts(view.takenAt)?.minute !== undefined;
  return (
    <Dialog
      open
      size="sm"
      closeOnBackdrop={false}
      title="这张是什么时候拍的"
      description={file ? `相机记下的是 ${formatFuzzyDate(file)}。` : '放进来的时候没有读到拍摄时间。'}
      onClose={onClose}
      footer={
        <>
          {file && !sameJson(file, view.takenAt) && (
            <Button variant="text" onClick={onRestore}>
              恢复相机时间
            </Button>
          )}
          <Button variant="secondary" onClick={() => onSave(date)}>
            记下这个时间
          </Button>
        </>
      }
    >
      <PostcodeDate value={date} onChange={setDate} source={view.source} withTime={withTime} label="拍摄时间" autoFocus />
    </Dialog>
  );
}

/** 「 3 张照片和 1 段话」：前面留一个空格，数字前后空开，和别处的写法一致。 */
function countText(photos: number, voices: number): string {
  return ` ${[photos ? `${photos} 张照片` : '', voices ? `${voices} 段话` : ''].filter(Boolean).join('和')}`;
}
