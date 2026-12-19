/**
 * /new 随手记：一整张信纸。先放照片或先写字都行，只有照片、只有字都能收好。
 * 照片里读到的时间盖成邮戳，可能的地方是几颗建议签，点了才算数；多组照片各是一站，也可以「都算一次」。
 * 内容随写随存成这台设备上的加密草稿，再打开时可以接着写。
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { X } from 'lucide-react';
import { useAtlas } from '@/app/atlas';
import { nowIso } from '@/model/clock';
import { formatFuzzyTime, timeFromMedia } from '@/model/fuzzyDate';
import { titleHint, type NeighborItem } from '@/model/suggest';
import type { BlobRef, FuzzyDate, FuzzyTime, TakenAtSource } from '@/model/types';
import { Button, IconButton, LetterSheet, Postmark, TextInput, VoiceEditor, useReducedMotion, useToast } from '@/ui';
import {
  chosenPlace,
  chosenTime,
  draftGroups,
  draftKeyOf,
  emptyDraft,
  hasContent,
  placeChoiceOf,
  readPresets,
  sanitizeDraft,
  timeChoiceOf,
  withChoice,
  withoutPhoto,
  type DraftGroup,
  type DraftPhoto,
  type NewDraft,
  type PlaceChoice,
  type TimeChoice,
} from './draft';
import { LetterFrame, ResumeNote, SEAL_MS, SealStamp, draftSummary, useLeave } from './LetterFrame';
import { isIOS } from './local';
import { MomentField } from './MomentField';
import { PendingNotes, PendingTile, PhotoThumb, PickPhotos, photoAlt } from './Photos';
import { saveNewDraft } from './save';
import { useAutosave } from './useAutosave';
import { useIngest } from './useIngest';
import { WhenLine } from './WhenLine';
import { WhereLine } from './WhereLine';
import s from './Letter.module.css';

/** 一组照片的时间都来自相机记录，还是有的来自文件信息（视频容器、文件名）。 */
function sourceOf(photos: readonly DraftPhoto[]): TakenAtSource | undefined {
  const dated = photos.filter((p) => p.media.takenAt);
  if (!dated.length) return undefined;
  return dated.every((p) => p.media.takenAtSource === 'exif') ? 'exif' : 'file';
}

/** 读不到拍摄时间的照片，文件名里的保存日期（去重）。 */
function hintsOf(photos: readonly DraftPhoto[]): FuzzyDate[] {
  const seen = new Map<string, FuzzyDate>();
  for (const p of photos) if (!p.media.takenAt && p.hint && !seen.has(p.hint.value)) seen.set(p.hint.value, p.hint);
  return [...seen.values()];
}

function effectiveTime(draft: NewDraft, g: DraftGroup | undefined): FuzzyTime | undefined {
  const c = timeChoiceOf(draft, g);
  return c?.kind === 'unknown' ? undefined : (chosenTime(c) ?? g?.time);
}

export function NewLetter() {
  const atlas = useAtlas();
  const { index, me, device, canWrite, loadDraft, saveDraft, clearDraft, discardBlobs, putBlob, mutate } = atlas;
  const [query] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const reduced = useReducedMotion();
  const leave = useLeave('/atlas');
  const titleId = useId();
  // 预设只在打开时读一次：之后库里的变化不该把人正在写的这张信纸换掉。
  const [presets] = useState(() => readPresets(index, query));
  const key = draftKeyOf(presets);
  // 打开时的样子（心愿的名字已经填进标题）：和它一样就还不算写了东西。
  const [start] = useState(() => emptyDraft(index, presets));
  const [draft, setDraft] = useState<NewDraft>(start);
  const [resume, setResume] = useState<NewDraft | 'checking' | null>('checking');
  const [error, setError] = useState('');
  const [sealed, setSealed] = useState<{ date?: FuzzyDate } | null>(null);
  const [writtenAt] = useState(nowIso);
  const discardQueue = useRef<BlobRef[]>([]);
  const draftError = useRef(false);
  const sealTimer = useRef<number | undefined>(undefined);
  const wish = presets.wishId ? index.wishes[presets.wishId] : undefined;
  const person = index.couple.people[me];
  const filled = hasContent(draft, start);

  // 盖戳时人已经按了返回：不要再把那一页换成这段故事。
  useEffect(() => () => window.clearTimeout(sealTimer.current), []);

  const { flush, markStored, stop } = useAutosave({
    draftKey: key,
    value: draft,
    enabled: resume === null && !sealed,
    empty: !filled,
    save: saveDraft,
    clear: clearDraft,
    onError: (e) => {
      if (draftError.current) return;
      draftError.current = true;
      toast.error(`草稿没能存在这台设备上（${e.message}）。写完记得收好。`);
    },
  });

  useEffect(() => {
    let live = true;
    loadDraft<unknown>(key).then(
      (raw) => {
        if (!live) return;
        const found = sanitizeDraft(raw);
        setResume(found && hasContent(found, start) ? found : null);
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
  }, [key, start, loadDraft, toast]);

  const ingest = useIngest({
    keepOriginal: device.keepOriginal,
    putBlob,
    discardBlobs,
    onReady: (photo) => setDraft((d) => ({ ...d, photos: [...d.photos, photo] })),
    onWarnings: (list) => list.forEach((w) => toast.show(w, { duration: 9000 })),
  });

  // 拿掉照片：先把不再引用它的草稿存好，再删掉暂存的文件。
  useEffect(() => {
    if (!discardQueue.current.length) return;
    const refs = discardQueue.current;
    discardQueue.current = [];
    flush()
      .then(() => discardBlobs(refs))
      .catch(() => undefined);
  }, [draft, flush, discardBlobs]);

  const { groups, natural } = useMemo(() => draftGroups({ photos: draft.photos, merged: draft.merged }), [draft.photos, draft.merged]);
  const setTime = (keys: readonly string[], c: TimeChoice) => setDraft((d) => ({ ...d, times: withChoice(d.times, keys, c) }));
  const setPlace = (keys: readonly string[], c: PlaceChoice) => setDraft((d) => ({ ...d, places: withChoice(d.places, keys, c) }));
  const removePhoto = (photo: DraftPhoto) => {
    discardQueue.current.push(...Object.values(photo.media.variants));
    setDraft((d) => withoutPhoto(d, photo.key));
  };

  const overall: FuzzyTime | undefined =
    groups.length <= 1
      ? effectiveTime(draft, groups[0])
      : timeFromMedia(groups.flatMap((g) => {
          const t = effectiveTime(draft, g);
          return [t?.start, t?.end].filter((x): x is FuzzyDate => !!x);
        }));
  const chosenPlaces = (groups.length ? groups.map((g) => chosenPlace(draft, g.keys)) : [chosenPlace(draft, [])]).flatMap((c) => {
    if (c?.kind === 'new') return [{ name: c.name }];
    const place = c?.kind === 'place' ? index.places[c.placeId] : undefined;
    return place ? [{ name: place.name, area: place.area }] : [];
  });
  const placeholderTitle = titleHint({ time: overall, places: chosenPlaces });
  const batch: NeighborItem[] = draft.photos.map((p) => {
    const c = placeChoiceOf(draft, [p.key]);
    return { takenAt: p.media.takenAt, geo: p.media.originalGeo, ...(c?.kind === 'place' ? { placeId: c.placeId } : {}) };
  });
  const ios = isIOS();
  const working = ingest.pending.filter((p) => !p.error).length;
  const canSave = filled && !working && !sealed && resume === null;

  function seal(e?: FormEvent) {
    e?.preventDefault();
    if (!canSave) return;
    setError('');
    let id = '';
    try {
      mutate((d) => {
        id = saveNewDraft(d, draft, me, presets.wishId ? { wishId: presets.wishId } : {});
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '没能收好这一页。再点一次试试。');
      return;
    }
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

  async function close() {
    if (resume !== null || sealed) {
      leave();
      return;
    }
    const had = filled;
    let kept = true;
    try {
      await flush();
    } catch {
      kept = false;
    }
    leave();
    if (had && kept) toast.show(working ? `草稿已经替你收好了。还在处理的 ${working} 张没来得及放进去。` : '草稿已经替你收好了');
  }

  const continueDraft = () => {
    if (!resume || resume === 'checking') return;
    markStored(resume);
    setDraft(resume);
    setResume(null);
  };
  const restart = () => {
    if (!resume || resume === 'checking') return;
    const refs = resume.photos.flatMap((p) => Object.values(p.media.variants));
    setResume(null);
    clearDraft(key)
      .then(() => discardBlobs(refs))
      .catch(() => undefined);
  };

  const pendingTiles = ingest.pending.map((p) => <PendingTile key={p.key} item={p} onCancel={() => ingest.cancel(p.key)} />);
  const thumb = (p: DraftPhoto) => (
    <PhotoThumb
      key={p.key}
      thumb={p.media.variants.thumb}
      kind={p.media.kind}
      alt={photoAlt(p.media)}
      action={
        <IconButton size="sm" variant="paper" icon={<X size={15} />} aria-label={`拿掉这张${p.media.kind === 'video' ? '视频' : '照片'}`} onClick={() => removePhoto(p)} />
      }
    />
  );
  const blocked = resume !== null || !!sealed;
  const warnings = [...new Set(draft.photos.flatMap((p) => p.warnings ?? []))];

  return (
    <LetterFrame
      title="写一段"
      titleId={titleId}
      onClose={() => void close()}
      onFiles={blocked ? undefined : (files) => ingest.add(files)}
      notice={canWrite ? undefined : '这台设备连不上仓库：收好的这一页先留在这台设备上。'}
      action={
        <Button type="submit" form={`${titleId}-form`} variant="primary" size="sm" disabled={!canSave}>
          收好这一页
        </Button>
      }
    >
      <LetterSheet as="form" id={`${titleId}-form`} writing airmail className={s.letter} aria-labelledby={titleId} onSubmit={seal}>
        {sealed && <SealStamp date={sealed.date} moment={draft.moment} />}
        {resume && resume !== 'checking' && (
          <ResumeNote summary={draftSummary(resume.text, resume.photos.length)} onContinue={continueDraft} onRestart={restart} />
        )}
        <div className={s.body} inert={blocked}>
          {wish && (
            <p className={s.wish}>
              <Postmark variant="wish" size={40} decorative />
              <span>实现了这个心愿：「{wish.title}」</span>
            </p>
          )}

          <section className={s.photos} aria-label="照片和视频">
            {!draft.photos.length && !ingest.pending.length ? (
              <PickPhotos onFiles={(files) => ingest.add(files)} />
            ) : (
              <ul className={s.tray}>
                {groups.length === 1 && groups[0]!.photos.map(thumb)}
                {pendingTiles}
                <li className={s.tile}>
                  <PickPhotos variant="tile" onFiles={(files) => ingest.add(files)} />
                </li>
              </ul>
            )}
            <PendingNotes pending={ingest.pending} />
            {warnings.map((w) => (
              <p key={w} className={s.quiet}>
                {w}
              </p>
            ))}
          </section>

          {groups.length > 1 && (
            <section className={s.groups} aria-label="分成几站的照片">
              <p className={s.groupsNote}>
                这些照片像是 {groups.length} 个不同的时刻，各算一站。
                <Button variant="text" size="sm" onClick={() => setDraft((d) => ({ ...d, merged: true }))}>
                  都算一次
                </Button>
              </p>
              <ul className={s.groupList}>
                {groups.map((g) => {
                  const label = g.time ? formatFuzzyTime(g.time) : '没读到时间的照片';
                  return (
                    <li key={g.keys[0]} className={s.groupCard} aria-label={label}>
                      <ul className={s.tray}>{g.photos.map(thumb)}</ul>
                      <WhenLine
                        compact
                        label={`${label}：什么时候`}
                        derived={g.time}
                        derivedSource={sourceOf(g.photos)}
                        hints={hintsOf(g.photos)}
                        choice={timeChoiceOf(draft, g)}
                        onChoose={(c) => setTime(g.keys, c)}
                      />
                      <WhereLine
                        compact
                        label={`${label}：在哪里`}
                        index={index}
                        choice={placeChoiceOf(draft, g.keys)}
                        onChoose={(c) => setPlace(g.keys, c)}
                        point={g.center}
                        neighborAt={g.photos.find((p) => p.media.takenAt)?.media.takenAt}
                        batch={batch}
                        iosHint={ios && !!g.time && !g.center}
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* 先写字，时间和地点是写完再盖的邮戳、贴的地址签。分成几站时照片在各站的卡片里，先看照片再写。 */}
          <VoiceEditor
            person={person}
            value={draft.text}
            writtenAt={writtenAt}
            minRows={4}
            placeholder="那天发生了什么？写一句也行"
            onChange={(text) => setDraft((d) => ({ ...d, text }))}
          />
          <TextInput
            variant="line"
            hand
            className={s.title}
            value={draft.title}
            aria-label="这段回忆的名字，可以不写"
            placeholder={placeholderTitle ? `起个名字，比如「${placeholderTitle}」` : '起个名字（可以不写）'}
            onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
          />

          {groups.length <= 1 && (
            <section className={s.meta} aria-label="时间和地点">
              {natural > 1 && (
                <p className={s.groupsNote}>
                  这些照片算作一次。
                  <Button variant="text" size="sm" onClick={() => setDraft((d) => ({ ...d, merged: false }))}>
                    按时间地点分开
                  </Button>
                </p>
              )}
              <WhenLine
                derived={groups[0]?.time}
                derivedSource={groups[0] ? sourceOf(groups[0].photos) : undefined}
                hints={groups[0] ? hintsOf(groups[0].photos) : []}
                quickDays={!groups.length}
                choice={timeChoiceOf(draft, groups[0])}
                onChoose={(c) => setTime(groups[0]?.keys ?? [], c)}
              />
              <WhereLine
                index={index}
                choice={placeChoiceOf(draft, groups[0]?.keys ?? [])}
                onChoose={(c) => setPlace(groups[0]?.keys ?? [], c)}
                point={groups[0]?.center}
                neighborAt={groups[0]?.photos.find((p) => p.media.takenAt)?.media.takenAt}
                batch={batch}
                iosHint={ios && !!groups[0]?.time && !groups[0]?.center}
              />
            </section>
          )}
          <MomentField value={draft.moment} date={overall?.start} onChange={(moment) => setDraft((d) => {
            const next = { ...d };
            if (moment) next.moment = moment;
            else delete next.moment;
            return next;
          })} />
          {error && (
            <p className={s.problem} role="alert">
              {error}
            </p>
          )}
          {!filled && <p className={s.quiet}>写几句话，或者放一张照片，就能收好这一页。</p>}
        </div>
      </LetterSheet>
    </LetterFrame>
  );
}
