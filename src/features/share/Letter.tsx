import { lazy, Suspense, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { Play } from 'lucide-react';
import type { MapMarker } from '@/map/types';
import type { SharedExperience, SharedMedia, SharedVisit, ShareManifest } from '@/model/types';
import {
  Darkroom, FuzzyDateText, FuzzyTimeText, MosaicPhoto, PhotoMosaic, Postcard, PostcardImage, Postmark, Wordmark,
  cx, darkroomItemOfShared, mediaTransitionName,
} from '@/ui';
import { allSharedMedia, sharedPlaceText, sharedPoints, sharedThumb, sortedStories, storyTime } from './manifest';
import v from './Viewer.module.css';

const MapCanvas = lazy(() => import('@/map/MapCanvas'));

/** 「2027 年 1 月 1 日 14:03」：本机时区。只用来写有效期。 */
export function formatExpiry(iso: string): string {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return '';
  const hh = String(t.getHours()).padStart(2, '0');
  const mm = String(t.getMinutes()).padStart(2, '0');
  return `${t.getFullYear()} 年 ${t.getMonth() + 1} 月 ${t.getDate()} 日 ${hh}:${mm}`;
}

/** 页脚那一行：谁寄的、什么时候以后打不开。 */
export function footerLines(manifest: Pick<ShareManifest, 'from' | 'expiresAt'>): string[] {
  const from = manifest.from?.trim();
  const lines = [from ? `这是${from}分享给你的回忆。` : '这是两个人分享给你的回忆。'];
  const until = manifest.expiresAt && formatExpiry(manifest.expiresAt);
  if (until) lines.push(`这封信 ${until} 以后就打不开了。`);
  return lines;
}

/**
 * 分享包里的 author 目前总是空的（生成分享时不带出是谁写的），这时用正文墨色；
 * 包里写成 a / b 时（两个人选择署名），按各自的墨水上色。
 */
function inkOf(author: string): string | undefined {
  return author === 'a' || author === 'b' ? `var(--person-${author})` : undefined;
}

function SharedVoices({ voices }: { voices: SharedExperience['voices'] }) {
  const written = voices.filter((x) => x.text.trim());
  if (!written.length) return null;
  return (
    <div className={v.voices}>
      {written.map((voice, i) => {
        const ink = inkOf(voice.author);
        return (
          <blockquote key={i} className={v.voice} style={ink ? ({ '--ink-author': ink } as CSSProperties) : undefined}>
            <p>{voice.text.trim()}</p>
          </blockquote>
        );
      })}
    </div>
  );
}

type Open = (media: SharedMedia) => void;

function Mosaic({ media, seed, onOpen, label }: { media: SharedMedia[]; seed: string; onOpen: Open; label: string }) {
  if (!media.length) return null;
  return (
    <PhotoMosaic
      items={media}
      seed={seed}
      aria-label={label}
      renderItem={(m) => (
        <MosaicPhoto
          photo={sharedThumb(m)}
          alt={m.caption?.trim() || (m.kind === 'video' ? '视频' : '照片')}
          kind={m.kind}
          onClick={() => onOpen(m)}
          viewTransitionName={mediaTransitionName(m.id)}
        />
      )}
    />
  );
}

/** 大照片：明信片正面那样四周留白，不倾斜。点开进暗房。 */
function Hero({ media, onOpen }: { media: SharedMedia; onOpen: Open }) {
  const video = media.kind === 'video';
  const photo = video ? sharedThumb(media) : { id: media.view, mime: media.mime };
  return (
    <button type="button" className={v.hero} onClick={() => onOpen(media)} aria-label={video ? '播放这段视频' : '看大图'}>
      <PostcardImage photo={photo} width={media.width} height={media.height} alt={media.caption?.trim() || ''} lazy={false}
        minAspect={3 / 4} maxAspect={16 / 10} viewTransitionName={mediaTransitionName(media.id)} />
      {video && (
        <span className={v.play} aria-hidden="true">
          <Play size={22} fill="currentColor" />
        </span>
      )}
    </button>
  );
}

function placesOf(story: SharedExperience): string[] {
  return [...new Set(story.visits.map((x) => sharedPlaceText(x.place)).filter(Boolean))];
}

function Visits({ story, skip, onOpen, H }: { story: SharedExperience; skip?: string; onOpen: Open; H: 'h3' | 'h5' }) {
  // 只有一次到访、又没有自己的文字时，照片直接跟在故事后面。
  const plain = story.visits.length === 1 && !story.visits[0]!.title && !story.visits[0]!.note;
  if (plain) {
    const media = story.visits[0]!.media.filter((m) => m.id !== skip);
    return <Mosaic media={media} seed={story.title + media[0]?.id} onOpen={onOpen} label="这段回忆的照片" />;
  }
  return (
    <ol className={v.stops}>
      {story.visits.map((visit: SharedVisit, i) => {
        const where = sharedPlaceText(visit.place);
        const media = visit.media.filter((m) => m.id !== skip);
        const date = visit.time?.start ?? visit.time?.end;
        return (
          <li key={i} className={v.stop}>
            <div className={v.stopHead}>
              <Postmark size={44} date={date} label={where || undefined} decorative />
              <div className={v.stopText}>
                {visit.title && <H className={v.stopTitle}>{visit.title}</H>}
                {where && <p className={v.place}>{where}</p>}
                {visit.time && <FuzzyTimeText time={visit.time} className={v.meta} />}
              </div>
            </div>
            {visit.note && <p className={v.note}>{visit.note}</p>}
            <Mosaic media={media} seed={`${i}${media[0]?.id ?? ''}`} onOpen={onOpen} label={where ? `在${where}的照片` : '这一站的照片'} />
          </li>
        );
      })}
    </ol>
  );
}

/** 只有一段回忆：一张大明信片，照片在上，标题、时间、地点、两个人的话在下面。 */
function SingleStory({ story, onOpen, preview }: { story: SharedExperience; onOpen: Open; preview: boolean }) {
  const all = story.visits.flatMap((x) => x.media);
  const cover = all[0];
  const time = storyTime(story);
  const places = placesOf(story);
  const H2 = preview ? 'h4' : 'h2';
  return (
    <section className={v.single}>
      {cover && <Hero media={cover} onOpen={onOpen} />}
      <div className={v.card}>
        <div className={v.cardText}>
          <H2 className={v.storyTitle}>{story.title || '一段回忆'}</H2>
          <p className={v.meta}>
            <FuzzyTimeText time={time} />
          </p>
          {places.length > 0 && <p className={v.place}>{places.join('、')}</p>}
          <SharedVoices voices={story.voices} />
        </div>
        <Postmark size={72} date={time?.start ?? time?.end} label={places[0]} className={v.cardMark} decorative />
      </div>
      {story.visits.length > 1 && !story.orderConfirmed && <p className={v.order}>先后顺序，不是走过的路。</p>}
      <Visits story={story} skip={cover?.id} onOpen={onOpen} H={preview ? 'h5' : 'h3'} />
    </section>
  );
}

/** 几段回忆：按时间排开的一叠明信片，每张下面是这一趟的几站。 */
function StoryStack({ stories, onOpen, preview }: { stories: SharedExperience[]; onOpen: Open; preview: boolean }) {
  const H2 = preview ? 'h4' : 'h2';
  return (
    <ol className={v.stack}>
      {stories.map((story, i) => {
        const all = story.visits.flatMap((x) => x.media);
        const cover = all[0];
        const time = storyTime(story);
        const places = placesOf(story);
        return (
          <li key={i} className={v.storyItem}>
            <Postcard
              id={cover?.id ?? `story-${i}`}
              photo={
                cover ? (
                  <button type="button" className={v.coverButton} onClick={() => onOpen(cover)} aria-label="看大图">
                    <PostcardImage photo={sharedThumb(cover)} width={cover.width} height={cover.height} alt=""
                      viewTransitionName={mediaTransitionName(cover.id)} />
                  </button>
                ) : undefined
              }
              postmark={<Postmark size={56} date={time?.start ?? time?.end} label={places[0]} decorative />}
              className={v.postcard}
            >
              <H2 className={v.storyTitle}>{story.title || '一段回忆'}</H2>
              <p className={v.meta}>
                <FuzzyTimeText time={time} />
              </p>
              {places.length > 0 && <p className={v.place}>{places.join('、')}</p>}
            </Postcard>
            <SharedVoices voices={story.voices} />
            {story.visits.length > 1 && !story.orderConfirmed && <p className={v.order}>先后顺序，不是走过的路。</p>}
            <Visits story={story} skip={cover?.id} onOpen={onOpen} H={preview ? 'h5' : 'h3'} />
          </li>
        );
      })}
    </ol>
  );
}

function ShareMap({ manifest }: { manifest: ShareManifest }) {
  const places = useMemo(() => sharedPoints(manifest), [manifest]);
  const markers = useMemo<MapMarker[]>(
    () =>
      places.map((p, i) => ({
        id: String(i),
        kind: 'place',
        point: p.point!,
        precision: p.level === 'hidden' ? 'country' : p.level,
        label: sharedPlaceText(p) || undefined,
      })),
    [places],
  );
  if (!markers.length) return null;
  const rough = places.some((p) => p.level !== 'exact');
  return (
    <figure className={v.map}>
      <div className={v.mapFrame}>
        <Suspense fallback={null}>
          <MapCanvas markers={markers} basemap="paper" interactive={false} controls={false} />
        </Suspense>
      </div>
      {rough && <figcaption className={v.mapNote}>地图上画的是大概的范围，不是精确的位置。</figcaption>}
    </figure>
  );
}

export interface ShareLetterProps {
  manifest: ShareManifest;
  /** 发出前的预览：放在别的页面里，标题降两级，不画页脚以外的外框。 */
  preview?: boolean;
}

/**
 * 访客看到的整封信。只读分享包：地名是包里写好的文字，地图只用纸面底图，照片从分享包解密
 * （调用方用 BlobSourceProvider 指定来源）。
 */
export function ShareLetter({ manifest, preview = false }: ShareLetterProps) {
  const stories = useMemo(() => sortedStories(manifest), [manifest]);
  const media = useMemo(() => allSharedMedia(manifest, stories), [manifest, stories]);
  const items = useMemo(() => media.map(darkroomItemOfShared), [media]);
  const byId = useMemo(() => new Map(media.map((m, i) => [m.id, i])), [media]);
  const places = useMemo(() => {
    const out = new Map<string, string>();
    for (const s of stories) for (const x of s.visits) for (const m of x.media) out.set(m.id, sharedPlaceText(x.place));
    for (const l of manifest.loose) out.set(l.media.id, sharedPlaceText(l.place));
    return out;
  }, [manifest, stories]);
  const [open, setOpen] = useState<number | null>(null);
  const onOpen: Open = (m) => setOpen(byId.get(m.id) ?? null);
  const H1 = preview ? 'h3' : 'h1';
  const H2 = preview ? 'h4' : 'h2';
  const single = stories.length === 1 && !manifest.loose.length;

  return (
    <article className={cx(v.letter, preview && v.preview)}>
      <header className={v.head}>
        <Wordmark size={preview ? 16 : 20} className={v.mark} />
        <H1 className={v.title}>{manifest.title?.trim() || '一封时空情书'}</H1>
        {manifest.from?.trim() && <p className={v.from}>{manifest.from.trim()} 寄</p>}
        {manifest.message?.trim() && <p className={v.message}>{manifest.message.trim()}</p>}
      </header>
      <ShareMap manifest={manifest} />
      {single ? (
        <SingleStory story={stories[0]!} onOpen={onOpen} preview={preview} />
      ) : (
        stories.length > 0 && <StoryStack stories={stories} onOpen={onOpen} preview={preview} />
      )}
      {manifest.loose.length > 0 && (
        <section className={v.loose}>
          {stories.length > 0 && <H2 className={v.sectionTitle}>还有几张照片</H2>}
          <Mosaic media={manifest.loose.map((l) => l.media)} seed={manifest.createdAt} onOpen={onOpen} label="照片" />
        </section>
      )}
      <footer className={v.footer}>
        {footerLines(manifest).map((line) => (
          <p key={line}>{line}</p>
        ))}
      </footer>
      {open !== null && items[open] && (
        <Darkroom
          items={items}
          index={open}
          onIndexChange={setOpen}
          onClose={() => setOpen(null)}
          aria-label="看照片"
          caption={(item) => {
            const m = media[byId.get(item.id) ?? -1];
            if (!m) return null;
            const where = places.get(m.id);
            return (
              <div className={v.caption}>
                {m.caption?.trim() && <p className={v.captionText}>{m.caption.trim()}</p>}
                {(where || m.takenAt) && (
                  <p className={v.captionMeta}>
                    {where}
                    {where && m.takenAt && '，'}
                    {m.takenAt && <FuzzyDateText date={m.takenAt} />}
                  </p>
                )}
              </div>
            );
          }}
        />
      )}
    </article>
  );
}
