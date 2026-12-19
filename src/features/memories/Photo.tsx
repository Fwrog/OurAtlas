import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAtlas } from '@/app/atlas';
import { formatFuzzyDate, formatFuzzyTime } from '@/model/fuzzyDate';
import {
  addToAlbum, createAlbum, deleteMedia, moveMedia, removeFromAlbum, restoreTakenAtFile, updateExperience, updateMedia,
  updatePlace,
} from '@/model/ops';
import { coverOf, experienceOfMedia, mediaOfExperience, mediaOfVisit, siblingsOfMedia, visitsOfExperience, visitTime } from '@/model/queries';
import { coverOfVisit, mediaDate } from '@/model/stories';
import type { AtlasIndex, FuzzyDate, Media, PersonId, TakenAtSource } from '@/model/types';
import {
  Button, Chip, ChipGroup, ConfirmDialog, Darkroom, darkroomItemOf, Dialog, Field, FuzzyDateText, OverflowMenu,
  Postmark, PostcodeDate, TextArea, TextInput, Thumbnail, useToast,
} from '@/ui';
import type { DarkroomItem, MenuEntry } from '@/ui';
import { savedText, sharedNote, sharesHolding, storyTitle, useAutosave } from './shared';
import s from './Photo.module.css';

type Open = null | 'time' | 'move' | 'album' | 'geo' | 'delete';

/**
 * /m/:id 照片查看器（全屏）：暗房里看同一段回忆的全部照片，左右翻时地址跟着换（不多留历史）。
 * 说明可以就地改；时间、到访、相册、删除收在「…」里，打开的是浅色的信纸浮层。
 */
export function Photo() {
  const { id = '' } = useParams();
  const { index, me, mutate } = useAtlas();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  // 进来时有没有上一页：直接打开的链接没有，关掉时去这张照片所属的故事。左右翻用的是 replace，不会改变这一点。
  const cameFromApp = useRef(location.key !== 'default');
  const [open, setOpen] = useState<Open>(null);

  const found = experienceOfMedia(index, id);
  const experienceId = found?.experience.id;
  const list = useMemo(() => (experienceId ? mediaOfExperience(index, experienceId) : []), [index, experienceId]);
  const items = useMemo(() => list.map(darkroomItemOf), [list]);
  const byId = useMemo(() => new Map(list.map((m) => [m.id, m])), [list]);
  const at = Math.max(0, list.findIndex((m) => m.id === id));

  const close = () => {
    if (cameFromApp.current) navigate(-1);
    else navigate(experienceId ? `/e/${experienceId}` : '/time', { replace: true });
  };
  const go = (n: number) => {
    const next = list[n];
    if (next) navigate(`/m/${next.id}`, { replace: true });
  };

  const run = (recipe: Parameters<typeof mutate>[0]): boolean => {
    try {
      mutate(recipe);
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  };

  const media = found?.media;
  const place = found?.place;
  const visits = experienceId ? visitsOfExperience(index, experienceId) : [];
  const isCover = !!experienceId && coverOf(index, experienceId)?.id === id;
  const canPin = !!(media?.originalGeo && place && !place.geo);
  const what = media?.kind === 'video' ? '视频' : '照片';
  // 只在打开删除确认时才去数：翻照片时不用每张都查一遍分享。
  const shared = open === 'delete' && media ? sharesHolding(index, { experienceIds: experienceId ? [experienceId] : [], mediaIds: [media.id] }) : [];

  const menuFor = (item: DarkroomItem): MenuEntry[] => {
    const m = byId.get(item.id);
    if (!m || !experienceId) return [];
    return [
      ...(!isCover
        ? [{ id: 'cover', label: '设为这段回忆的封面', onSelect: () => setCover(m.id) }]
        : []),
      { id: 'time', label: '修改拍摄时间', onSelect: () => setOpen('time') },
      ...(visits.length > 1 ? [{ id: 'move', label: '挪到另一次到访', onSelect: () => setOpen('move') }] : []),
      { id: 'album', label: '放进相册', onSelect: () => setOpen('album') },
      ...(canPin && place ? [{ id: 'geo', label: `用这张${what}的位置把「${place.name}」放上地图`, onSelect: () => setOpen('geo') }] : []),
      { id: 'share', label: `只分享这张${what}`, onSelect: () => navigate(`/shares/new?m=${m.id}`) },
      { type: 'separator' },
      { id: 'delete', label: `删除这张${what}`, danger: true, onSelect: () => setOpen('delete') },
    ];
  };

  const setCover = (mediaId: string) => {
    if (!experienceId) return;
    const before = index.experiences[experienceId]?.coverMediaId;
    if (!run((d) => updateExperience(d, experienceId, { coverMediaId: mediaId }, me))) return;
    toast.show('这张成了这段回忆的封面', {
      action: { label: '换回去', onClick: () => run((d) => updateExperience(d, experienceId, { coverMediaId: before }, me)) },
    });
  };

  const remove = () => {
    if (!media) return;
    const neighbor = list[at + 1] ?? list[at - 1];
    if (!run((d) => deleteMedia(d, media.id, me))) return;
    setOpen(null);
    if (neighbor) navigate(`/m/${neighbor.id}`, { replace: true });
    else close();
  };

  return (
    <>
      <Darkroom
        items={items}
        index={at}
        onIndexChange={go}
        onClose={close}
        aria-label={found ? `看「${storyTitle(found.experience)}」的照片` : '看照片'}
        caption={(item) => {
          const m = byId.get(item.id);
          return m && found ? <Caption index={index} media={m} experienceId={found.experience.id} /> : null;
        }}
        info={(item) => {
          const m = byId.get(item.id);
          return m ? <Info key={m.id} index={index} media={m} onEditTime={() => setOpen('time')} onPin={canPin ? () => setOpen('geo') : undefined} /> : null;
        }}
        menu={(item) => <OverflowMenu variant="onDark" items={menuFor(item)} />}
      />

      {media && open === 'time' && (
        <TimeDialog media={media} onClose={() => setOpen(null)} onSave={(takenAt) => {
          const same = sameDate(takenAt, media.takenAt);
          if (same || run((d) => updateMedia(d, media.id, { takenAt, takenAtSource: takenAt ? 'manual' : 'unknown' }, me))) setOpen(null);
        }} />
      )}
      {media && open === 'move' && (
        <MoveDialog index={index} media={media} onClose={() => setOpen(null)} onMove={(visitId) => {
          if (run((d) => moveMedia(d, media.id, visitId, undefined, me))) setOpen(null);
        }} />
      )}
      {media && open === 'album' && <AlbumDialog index={index} media={media} run={run} me={me} onClose={() => setOpen(null)} />}
      <ConfirmDialog open={open === 'geo' && canPin} title={`把「${place?.name ?? ''}」放到这张${what}拍下的位置？`}
        description={`以后「${place?.name ?? ''}」会出现在地图上。照片里记下的位置可能差几十米，之后可以在地方页里挪。`}
        confirmLabel="放上地图" onCancel={() => setOpen(null)}
        onConfirm={() => {
          if (!media?.originalGeo || !place) return;
          const { lat, lng } = media.originalGeo;
          if (run((d) => updatePlace(d, place.id, { geo: { point: { lat, lng }, precision: 'exact', source: 'photo' } }, me))) setOpen(null);
        }} />
      <ConfirmDialog open={open === 'delete' && !!media} danger title={`删掉这张${what}？`}
        description={`它会从「${found ? storyTitle(found.experience) : ''}」和放进过的相册里删掉，删掉后找不回来。${sharedNote(shared)}`}
        confirmLabel={`删掉这张${what}`} onCancel={() => setOpen(null)} onConfirm={remove}>
        {shared.length > 0 && <Button variant="text" size="sm" href="#/shares">先去分享里收回</Button>}
      </ConfirmDialog>
    </>
  );
}

function sameDate(a?: FuzzyDate, b?: FuzzyDate): boolean {
  if (!a || !b) return !a && !b;
  return a.value === b.value && !!a.approx === !!b.approx && a.season === b.season && (a.note ?? '') === (b.note ?? '');
}

/** 暗房底部的说明：邮戳、说明、地点、时间、这张照片的故事。 */
function Caption({ index, media, experienceId }: { index: AtlasIndex; media: Media; experienceId: string }) {
  const visit = index.visits[media.visitId];
  const place = visit?.placeId !== undefined ? index.places[visit.placeId] : undefined;
  const caption = media.caption?.trim();
  return (
    <div className={s.caption}>
      <Postmark date={mediaDate(index, media)} size={44} decorative />
      <div className={s.captionText}>
        {caption && <p className={s.captionLine}>{caption}</p>}
        <p className={s.where}>{place?.name ?? '地点待补'}</p>
        <p className={s.where}><FuzzyDateText date={media.takenAt} emptyText="拍摄时间待补" /></p>
        <p className={s.links}>
          <Link to={`/e/${experienceId}`}>这张照片的故事</Link>
        </p>
      </div>
    </div>
  );
}

const SOURCE_TEXT: Record<TakenAtSource, string> = {
  exif: '相机记下的时间',
  file: '从文件信息推出来的，可能不准',
  manual: '我们自己填的',
  unknown: '',
};

/** 信息层：说明（就地改）、拍摄时间、地点、所属的回忆、同一个地方的其他回忆。 */
function Info({ index, media, onEditTime, onPin }: {
  index: AtlasIndex; media: Media; onEditTime: () => void; onPin?: () => void;
}) {
  const { me, mutate } = useAtlas();
  const toast = useToast();
  const found = experienceOfMedia(index, media.id);
  const others = useMemo(() => siblingsOfMedia(index, media.id).samePlaceOtherVisits.slice(0, 6), [index, media.id]);
  if (!found) return null;
  const { visit, experience, place } = found;
  const camera = media.takenAtFile;
  const changed = !!camera && !sameDate(camera, media.takenAt);
  const restore = () => {
    try {
      mutate((d) => restoreTakenAtFile(d, media.id, me));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <div className={s.info}>
      <section>
        <h2 className={s.infoTitle}>说明</h2>
        <CaptionEditor media={media} />
      </section>
      <section>
        <h2 className={s.infoTitle}>拍摄时间</h2>
        <p className={s.infoText}><FuzzyDateText date={media.takenAt} emptyText="还没记下" /></p>
        {media.takenAt && SOURCE_TEXT[media.takenAtSource] && <p className={s.infoSoft}>{SOURCE_TEXT[media.takenAtSource]}</p>}
        {changed && camera && (
          <p className={s.infoSoft}>
            相机记录：{formatFuzzyDate(camera)}
            <button type="button" className={s.linkButton} onClick={restore}>恢复相机时间</button>
          </p>
        )}
        <button type="button" className={s.linkButton} onClick={onEditTime}>修改拍摄时间</button>
      </section>
      <section>
        <h2 className={s.infoTitle}>地点</h2>
        <p className={s.infoText}>{place ? <Link to={`/p/${place.id}`}>{place.name}</Link> : '地点待补'}</p>
        {onPin && place && (
          <button type="button" className={s.linkButton} onClick={onPin}>用这张{media.kind === 'video' ? '视频' : '照片'}的位置把「{place.name}」放上地图</button>
        )}
      </section>
      <section>
        <h2 className={s.infoTitle}>在哪段回忆里</h2>
        <p className={s.infoText}><Link to={`/e/${experience.id}`}>{storyTitle(experience)}</Link></p>
        <p className={s.infoSoft}>{formatFuzzyTime(visitTime(index, visit))}</p>
      </section>
      {others.length > 0 && place && (
        <section>
          <h2 className={s.infoTitle}>也在{place.name}</h2>
          <ul className={s.others}>
            {others.map((row) => (
              <li key={row.visit.id}>
                <Link to={`/e/${row.experience.id}`}>{storyTitle(row.experience)}</Link>
                <span className={s.infoSoft}>{formatFuzzyTime(visitTime(index, row.visit))}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function CaptionEditor({ media }: { media: Media }) {
  const { me, mutate, sync } = useAtlas();
  const [text, setText] = useState(media.caption ?? '');
  const focused = useRef(false);
  const autosave = useAutosave((value) => mutate((d) => updateMedia(d, media.id, { caption: value }, me)));
  useEffect(() => {
    if (!focused.current && !autosave.hasPending()) setText(media.caption ?? '');
  }, [media.caption, autosave.hasPending]);
  return (
    <div className={s.captionEditor}>
      <TextArea value={text} minRows={2} maxRows={8} placeholder="写一句这张照片的事" aria-label="照片说明"
        onFocus={() => (focused.current = true)}
        onBlur={() => {
          focused.current = false;
          autosave.flush();
        }}
        onChange={(e) => {
          setText(e.target.value);
          autosave.schedule(e.target.value);
        }} />
      <p className={s.infoSoft} aria-live="polite">
        {autosave.state === 'failed' ? autosave.error : autosave.state === 'saved' ? savedText(sync.status) : ''}
      </p>
    </div>
  );
}

function TimeDialog({ media, onClose, onSave }: { media: Media; onClose: () => void; onSave: (next?: FuzzyDate) => void }) {
  const [value, setValue] = useState<FuzzyDate | undefined>(media.takenAt);
  const what = media.kind === 'video' ? '视频' : '照片';
  return (
    <Dialog open onClose={onClose} closeOnBackdrop={false} title={`这张${what}是什么时候拍的`}
      description="记得多少填多少，只记得年份也可以。"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>先不了</Button>
          <Button variant="primary" onClick={() => onSave(value)}>保存拍摄时间</Button>
        </>
      }>
      <PostcodeDate value={value} onChange={setValue} withTime label="拍摄时间"
        source={sameDate(value, media.takenAt) ? media.takenAtSource : 'manual'} />
    </Dialog>
  );
}

function MoveDialog({ index, media, onClose, onMove }: {
  index: AtlasIndex; media: Media; onClose: () => void; onMove: (visitId: string) => void;
}) {
  const experienceId = index.visits[media.visitId]?.experienceId;
  const visits = experienceId ? visitsOfExperience(index, experienceId) : [];
  return (
    <Dialog open onClose={onClose} title="挪到哪一次到访" description="照片还在这段回忆里，只是换到另一个地方下面。"
      footer={<Button variant="ghost" onClick={onClose}>先不挪</Button>}>
      <ul className={s.choices}>
        {visits.map((v) => {
          const here = v.id === media.visitId;
          const place = v.placeId !== undefined ? index.places[v.placeId] : undefined;
          const cover = coverOfVisit(index, v.id);
          const count = mediaOfVisit(index, v.id).length;
          return (
            <li key={v.id}>
              <button type="button" className={s.choice} disabled={here} aria-current={here ? 'true' : undefined}
                onClick={() => onMove(v.id)}>
                <span className={s.choicePicture}>
                  {cover ? <Thumbnail blob={cover.variants.thumb} /> : <Postmark date={visitTime(index, v)?.start} size={40} decorative />}
                </span>
                <span className={s.choiceText}>
                  <span className={s.choiceTitle}>{place?.name ?? '地点待补'}</span>
                  <span className={s.choiceMeta}>
                    {formatFuzzyTime(visitTime(index, v))}，{count ? `${count} 张` : '还没有照片'}{here ? '，现在在这里' : ''}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}

function AlbumDialog({ index, media, run, me, onClose }: {
  index: AtlasIndex; media: Media; run: (recipe: (d: AtlasIndex) => void) => boolean; me: PersonId; onClose: () => void;
}) {
  const [name, setName] = useState('');
  const headId = useId();
  const albums = Object.values(index.albums).sort((a, b) => a.title.localeCompare(b.title, 'zh-Hans-CN'));
  const create = (e: FormEvent) => {
    e.preventDefault();
    const title = name.trim();
    if (!title) return;
    if (run((d) => void createAlbum(d, { title, mediaIds: [media.id] }, me))) setName('');
  };
  return (
    <Dialog open onClose={onClose} title="放进相册" footer={<Button variant="ghost" onClick={onClose}>好了</Button>}>
      {albums.length > 0 && (
        <>
          <p id={headId} className={s.dialogNote}>点一下放进去，再点一下拿出来。</p>
          <ChipGroup aria-labelledby={headId}>
            {albums.map((album) => {
              const inside = album.mediaIds.includes(media.id);
              return (
                <Chip key={album.id} selected={inside} onChange={(next) => run((d) =>
                  next ? addToAlbum(d, album.id, [media.id], me) : removeFromAlbum(d, album.id, [media.id], me))}>
                  {album.title}
                </Chip>
              );
            })}
          </ChipGroup>
        </>
      )}
      <form className={s.newAlbum} onSubmit={create}>
        <Field label={albums.length ? '或者放进一本新相册' : '还没有相册，起个名字就建好'}>
          <TextInput hand value={name} placeholder="比如：海边那几年" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Button type="submit" disabled={!name.trim()}>建好并放进去</Button>
      </form>
    </Dialog>
  );
}
