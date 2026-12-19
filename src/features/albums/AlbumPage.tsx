/**
 * /albums/:id 一本相册：名字、几句说明（就地改）、照片拼贴；从照片墙挑照片放进来、挑几张拿出去、
 * 设封面（挪到第一张）、分享、删除。删除相册不删照片，照片还在各自的回忆里。
 */
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { PageActions, PageTitle, useMapFocus } from '@/app/chrome';
import { useAtlas } from '@/app/atlas';
import { addToAlbum, deleteAlbum, removeFromAlbum, updateAlbum } from '@/model/ops';
import { mediaTimeline } from '@/model/stories';
import type { Album } from '@/model/types';
import { Button, ConfirmDialog, EmptyState, MosaicPhoto, OverflowMenu, PhotoMosaic, TextArea, TextInput, useToast, type MenuEntry } from '@/ui';
import { PhotoViewer } from './PhotoViewer';
import { PhotoWall, PickTile, photoLabel, type WallSelection } from './PhotoWall';
import { albumMedia, albumPlaceIds, withCover } from './wall';
import s from './Albums.module.css';

type Mode = 'view' | 'add' | 'remove';

/** 进相册时直接打开「挑照片放进来」（新建相册后用）。 */
export interface AlbumLocationState {
  add?: boolean;
}

function useSelection(): [Set<string>, WallSelection['onToggle'], () => void] {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const toggle = (ids: readonly string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  return [selected, toggle, () => setSelected(new Set())];
}

function Rename({ album, onDone }: { album: Album; onDone: () => void }) {
  const { me, mutate } = useAtlas();
  const [title, setTitle] = useState(album.title);
  const [error, setError] = useState('');
  return (
    <form
      className={s.newLetter}
      onSubmit={(e) => {
        e.preventDefault();
        try {
          mutate((d) => updateAlbum(d, album.id, { title }, me));
          onDone();
        } catch (err) {
          setError((err as Error).message);
        }
      }}
    >
      <TextInput variant="line" hand size="lg" value={title} maxLength={40} autoFocus aria-label="相册的名字" onChange={(e) => setTitle(e.target.value)} />
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      <div className={s.actions}>
        <Button type="submit">改好了</Button>
        <Button variant="ghost" onClick={onDone}>
          算了
        </Button>
      </div>
    </form>
  );
}

/** 说明：点一下就在原地写，离开输入框就收好。 */
function AlbumNote({ album }: { album: Album }) {
  const { me, mutate } = useAtlas();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(album.note ?? '');
  // 另一台设备改了说明、同步进来：没在写的时候跟上。
  useEffect(() => {
    if (!editing) setText(album.note ?? '');
  }, [album.note, editing]);
  const save = () => {
    setEditing(false);
    if (text.trim() === (album.note ?? '').trim()) return;
    try {
      mutate((d) => updateAlbum(d, album.id, { note: text }, me));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  if (editing) {
    return (
      <TextArea
        variant="letter"
        hand
        minRows={2}
        maxRows={12}
        autoFocus
        value={text}
        aria-label="这本相册的说明"
        placeholder="为什么把这些照片放在一起"
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setText(album.note ?? '');
            setEditing(false);
          }
        }}
      />
    );
  }
  return album.note ? (
    <div>
      <p className={s.note}>{album.note}</p>
      <Button
        variant="text"
        size="sm"
        onClick={() => {
          setText(album.note ?? '');
          setEditing(true);
        }}
      >
        改几句
      </Button>
    </div>
  ) : (
    <div>
      <Button variant="text" size="sm" onClick={() => setEditing(true)}>
        写几句说明
      </Button>
    </div>
  );
}

export function AlbumPage({ album }: { album: Album }) {
  const { index, me, mutate } = useAtlas();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const [mode, setMode] = useState<Mode>(() => ((location.state as AlbumLocationState | null)?.add ? 'add' : 'view'));
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [selected, toggle, clear] = useSelection();
  const media = useMemo(() => albumMedia(index, album), [index, album]);
  const kept = useMemo(() => new Set(album.mediaIds), [album]);
  const timeline = useMemo(() => (mode === 'add' ? mediaTimeline(index) : []), [index, mode]);
  const libraryEmpty = Object.keys(index.media).length === 0;

  useMapFocus({ placeIds: albumPlaceIds(index, album) });

  // 「新建后直接挑照片」只用一次：刷新或返回时不要再自动进挑选。
  useEffect(() => {
    if ((location.state as AlbumLocationState | null)?.add) navigate('.', { replace: true, state: null });
  }, [location.state, navigate]);

  const run = (recipe: Parameters<typeof mutate>[0]) => {
    try {
      mutate(recipe);
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  };

  const leave = () => {
    clear();
    setMode('view');
  };

  const menu: MenuEntry[] = [
    { id: 'add', label: '挑照片放进来', onSelect: () => setMode('add'), disabled: libraryEmpty },
    ...(media.length ? [{ id: 'remove', label: '挑几张拿出去', onSelect: () => setMode('remove') }] : []),
    { id: 'rename', label: '改名字', onSelect: () => setRenaming(true) },
    ...(media.length ? [{ id: 'share', label: '分享这本相册', onSelect: () => navigate(`/shares/new?album=${album.id}`) }] : []),
    { type: 'separator' as const },
    { id: 'delete', label: '删除这本相册', danger: true, onSelect: () => setDeleting(true) },
  ];

  const actions = (m: (typeof media)[number]): MenuEntry[] => [
    ...(album.mediaIds[0] !== m.id
      ? [
          {
            id: 'cover',
            label: '设为相册封面',
            onSelect: () => {
              // 这张挪到了第一张：暗房跟着它走，不然会停在原来的位置上换成别的照片。
              if (run((d) => updateAlbum(d, album.id, { mediaIds: withCover(album.mediaIds, m.id) }, me))) setOpen(0);
            },
          },
        ]
      : []),
    {
      id: 'out',
      label: '从相册里拿出去',
      onSelect: () => {
        const at = media.findIndex((x) => x.id === m.id);
        if (!run((d) => removeFromAlbum(d, album.id, [m.id], me))) return;
        if (media.length <= 1) setOpen(null);
        else setOpen(Math.min(at, media.length - 2));
      },
    },
  ];

  return (
    <div className={s.page}>
      <PageTitle>{album.title}</PageTitle>
      <PageActions>
        <OverflowMenu items={menu} label="这本相册的更多操作" />
      </PageActions>

      {renaming && <Rename album={album} onDone={() => setRenaming(false)} />}

      {mode === 'view' && (
        <>
          <AlbumNote album={album} />
          {media.length ? (
            <>
              <span className={s.meta}>{media.length} 张，第一张是封面</span>
              <PhotoMosaic
                items={media}
                seed={album.id}
                coverId={media[0]!.id}
                aria-label={album.title}
                renderItem={(m, cell) => <MosaicPhoto photo={m.variants.thumb} alt={photoLabel(m, cell.index + 1)} kind={m.kind} onClick={() => setOpen(cell.index)} />}
              />
            </>
          ) : (
            <EmptyState
              illustration="postcards"
              title="这本相册还空着"
              action={
                libraryEmpty ? (
                  <Button variant="primary" href="#/new">
                    先写一段回忆
                  </Button>
                ) : (
                  <Button variant="primary" onClick={() => setMode('add')}>
                    从照片墙挑几张
                  </Button>
                )
              }
            >
              {libraryEmpty ? '回忆册里还没有照片。写一段回忆、放几张照片进去，再回来挑。' : '从全部照片里挑几张放进来。'}
            </EmptyState>
          )}
        </>
      )}

      {mode === 'add' && (
        <>
          <h2 className={s.heading}>挑照片放进来</h2>
          <p className={s.say}>点照片选中，再点一下取消。已经在相册里的标着「已在相册里」。</p>
          <PhotoWall groups={timeline} select={{ selected, kept, onToggle: toggle }} />
          <div className={s.bar}>
            <p className={s.barCount} aria-live="polite">
              {selected.size ? `选了 ${selected.size} 张` : '还没选'}
            </p>
            <Button variant="ghost" onClick={leave}>
              算了
            </Button>
            <Button
              variant="primary"
              disabled={!selected.size}
              onClick={() => {
                // 按照片墙上的先后放进去，而不是点选的先后。
                const ids = timeline.flatMap((g) => g.media.map((m) => m.id)).filter((id) => selected.has(id));
                if (run((d) => addToAlbum(d, album.id, ids, me))) leave();
              }}
            >
              放进相册
            </Button>
          </div>
        </>
      )}

      {mode === 'remove' && (
        <>
          <h2 className={s.heading}>挑几张拿出去</h2>
          <p className={s.say}>选中的照片会从这本相册里拿出去，照片本身还在原来的回忆里。</p>
          <PhotoMosaic
            items={media}
            seed={album.id}
            coverId={media[0]?.id}
            aria-label={album.title}
            renderItem={(m, cell) => <PickTile media={m} n={cell.index + 1} select={{ selected, onToggle: toggle }} />}
          />
          <div className={s.bar}>
            <p className={s.barCount} aria-live="polite">
              {selected.size ? `选了 ${selected.size} 张` : '还没选'}
            </p>
            <Button variant="ghost" onClick={leave}>
              算了
            </Button>
            <Button
              disabled={!selected.size}
              onClick={() => {
                if (run((d) => removeFromAlbum(d, album.id, [...selected], me))) leave();
              }}
            >
              拿出相册
            </Button>
          </div>
        </>
      )}

      {open !== null && media.length > 0 && (
        <PhotoViewer media={media} index={open} onIndexChange={setOpen} onClose={() => setOpen(null)} actions={actions} aria-label={album.title} />
      )}

      <ConfirmDialog
        open={deleting}
        danger
        title={`删除「${album.title}」这本相册？`}
        description="只是拆掉这本相册，里面的照片还在各自的回忆里，不会被删。"
        confirmLabel="删除相册"
        onCancel={() => setDeleting(false)}
        onConfirm={() => {
          if (run((d) => deleteAlbum(d, album.id, me))) navigate('/albums', { replace: true });
          setDeleting(false);
        }}
      />
    </div>
  );
}
