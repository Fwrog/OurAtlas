/**
 * /albums/:id? 相册与照片墙（宽抽屉页）。
 * /albums：上面一排相册明信片（封面、名字、张数）和一张空白的「新建相册」，下面是全部照片的照片墙。
 * /albums/:id：一本相册（AlbumPage）。
 */
import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { PageTitle } from '@/app/chrome';
import { useAtlas } from '@/app/atlas';
import { compareIso } from '@/model/clock';
import { createAlbum } from '@/model/ops';
import { mediaTimeline } from '@/model/stories';
import type { Album } from '@/model/types';
import { BlobImage, Button, EmptyState, LetterSheet, TextInput, postcardTilt } from '@/ui';
import { AlbumPage, type AlbumLocationState } from './AlbumPage';
import { PhotoWall } from './PhotoWall';
import { albumCover, albumMedia } from './wall';
import s from './Albums.module.css';

export function Albums() {
  const { index } = useAtlas();
  const { id } = useParams();
  if (!id) return <Shelf />;
  const album = index.albums[id];
  if (!album) {
    return (
      <div className={s.page}>
        <PageTitle>相册</PageTitle>
        <EmptyState
          illustration="postcards"
          title="这本相册已经不在了"
          action={
            <Button variant="primary" href="#/albums">
              回到全部相册
            </Button>
          }
        >
          可能在另一台设备上删掉了。照片还在各自的回忆里。
        </EmptyState>
      </div>
    );
  }
  return <AlbumPage key={album.id} album={album} />;
}

function AlbumCard({ album }: { album: Album }) {
  const { index } = useAtlas();
  const cover = albumCover(index, album);
  const count = albumMedia(index, album).length;
  return (
    <Link to={`/albums/${album.id}`} className={s.album} style={{ ['--tilt' as string]: cover ? `${postcardTilt(album.id)}deg` : '0deg' }}>
      <span className={s.albumPhoto} aria-hidden="true">
        {cover ? <BlobImage blob={cover.variants.thumb} alt="" placeholder={album.title.slice(0, 1)} /> : album.title.slice(0, 1)}
      </span>
      <span className={s.albumName}>{album.title}</span>
      <span className={s.albumCount}>{count ? `${count} 张` : '还空着'}</span>
    </Link>
  );
}

/** 新建相册：一张小信纸，只要一个名字。建好以后直接去挑照片。 */
function NewAlbum({ onCancel }: { onCancel: () => void }) {
  const { me, mutate } = useAtlas();
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      let id = '';
      mutate((d) => {
        id = createAlbum(d, { title }, me).id;
      });
      navigate(`/albums/${id}`, { state: { add: true } satisfies AlbumLocationState });
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <LetterSheet as="form" className={s.newLetter} onSubmit={submit} aria-label="新建相册">
      <TextInput
        variant="line"
        hand
        size="lg"
        autoFocus
        maxLength={40}
        value={title}
        aria-label="相册的名字"
        placeholder="给这本相册起个名字，比如「一起看过的海」"
        onChange={(e) => setTitle(e.target.value)}
      />
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      <div className={s.actions}>
        <Button type="submit" disabled={!title.trim()}>
          建好，去挑照片
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          算了
        </Button>
      </div>
    </LetterSheet>
  );
}

function Shelf() {
  const { index } = useAtlas();
  const [creating, setCreating] = useState(false);
  const timeline = useMemo(() => mediaTimeline(index), [index]);
  const albums = useMemo(() => Object.values(index.albums).sort((a, b) => compareIso(b.updatedAt, a.updatedAt)), [index.albums]);

  if (!timeline.length && !albums.length) {
    return (
      <div className={s.page}>
        <PageTitle>照片墙</PageTitle>
        <EmptyState
          size="page"
          illustration="postcards"
          title="还没有照片"
          action={
            <Button variant="primary" href="#/new">
              写一段回忆
            </Button>
          }
        >
          写一段回忆时放几张照片，它们会按时间排在这里，也能收进相册。
        </EmptyState>
      </div>
    );
  }

  return (
    <div className={s.page}>
      {/* 抽屉标题与入口（「…」里的「照片墙」）同名，不和下面的「相册」一节重复。 */}
      <PageTitle>照片墙</PageTitle>
      <section aria-labelledby="albums-shelf">
        <h2 id="albums-shelf" className={s.heading}>
          相册
        </h2>
        <ul className={s.shelf}>
          {albums.map((album) => (
            <li key={album.id}>
              <AlbumCard album={album} />
            </li>
          ))}
          {timeline.length > 0 && (
            <li>
              <button type="button" className={s.newAlbum} aria-expanded={creating} onClick={() => setCreating(true)}>
                <Plus size={20} aria-hidden="true" />
                新建相册
              </button>
            </li>
          )}
        </ul>
        {creating && <NewAlbum onCancel={() => setCreating(false)} />}
      </section>
      {timeline.length > 0 ? (
        <section aria-labelledby="albums-wall">
          <h2 id="albums-wall" className={s.heading}>
            全部照片
          </h2>
          <PhotoWall groups={timeline} />
        </section>
      ) : (
        <p className={s.say}>回忆册里的照片都不在了。写一段新的回忆，放几张照片进去。</p>
      )}
    </div>
  );
}
