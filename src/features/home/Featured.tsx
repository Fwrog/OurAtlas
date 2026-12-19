import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { FuzzyDate, PublicConfig, SharedMedia } from '@/model/types';
import { BlobSourceProvider } from '@/ui/BlobSource';
import type { BlobSource } from '@/ui/BlobSource';
import { Postcard, PostcardImage } from '@/ui/Postcard';
import { Postmark } from '@/ui/Postmark';
import { manifestCover, manifestDate, sharedThumb } from '@/features/share/manifest';
import s from './Home.module.css';

type Featured = PublicConfig['featured'][number];

interface Preview {
  state: 'waiting' | 'ready' | 'gone' | 'offline';
  title?: string;
  cover?: SharedMedia;
  date?: FuzzyDate;
  source?: BlobSource;
}

/**
 * 打开一份陈列的分享，只取封面小图、日期和标题。它本来就是公开的（钥匙写在 public.json 里），
 * 读的也只是同一站点上的分享包。滚到附近才打开，卸载时收回解密出来的地址。
 */
function useFeaturedPreview(item: Featured, near: boolean): Preview {
  const [preview, setPreview] = useState<Preview>({ state: 'waiting' });
  useEffect(() => {
    if (!near) return;
    let active = true;
    let close: (() => void) | undefined;
    import('@/share/open')
      .then(({ openShare }) => openShare(item.id, item.key))
      .then((opened) => {
        close = opened.close;
        if (!active) return opened.close();
        setPreview({
          state: 'ready',
          title: opened.manifest.title,
          cover: manifestCover(opened.manifest),
          date: manifestDate(opened.manifest),
          source: { getUrl: (ref) => opened.getUrl(ref.id, ref.mime) },
        });
      })
      .catch((error: Error) => {
        // 过期或已撤下的不再陈列；网络问题时只显示标题。
        if (active) setPreview({ state: error.name === 'ShareExpiredError' || error.name === 'ShareMissingError' || error.name === 'ShareKeyError' ? 'gone' : 'offline' });
      });
    return () => {
      active = false;
      close?.();
    };
  }, [item.id, item.key, near]);
  return preview;
}

function FeaturedCard({ item }: { item: Featured }) {
  const ref = useRef<HTMLLIElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return;
    }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setNear(true);
        io.disconnect();
      }
    }, { rootMargin: '240px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const preview = useFeaturedPreview(item, near);
  if (preview.state === 'gone') return null;
  const title = item.title?.trim() || preview.title?.trim() || '一封公开的信';
  const cover = preview.cover;
  const card = (
    <Link to={`/s/${item.id}/${item.key}`} className={s.featuredLink}>
      <Postcard
        id={item.id}
        as="div"
        photo={cover ? <PostcardImage photo={sharedThumb(cover)} width={cover.width} height={cover.height} alt="" maxAspect={4 / 3} /> : undefined}
        postmark={<Postmark size={44} date={preview.date} decorative />}
      >
        <span className={s.featuredTitle}>{title}</span>
      </Postcard>
    </Link>
  );
  return (
    <li ref={ref} className={s.featured}>
      {preview.source ? <BlobSourceProvider value={preview.source}>{card}</BlobSourceProvider> : card}
    </li>
  );
}

/** 两个人挑出来给访客看的分享：一排小明信片，手机上横向滑。 */
export function FeaturedShelf({ items }: { items: readonly Featured[] }) {
  if (!items.length) return null;
  return (
    <section className={s.shelfWrap} aria-labelledby="featured-title">
      <h2 id="featured-title" className={s.shelfTitle}>
        公开的几封信
      </h2>
      <ul className={s.shelf}>
        {items.slice(0, 8).map((item) => (
          <FeaturedCard key={item.id} item={item} />
        ))}
      </ul>
    </section>
  );
}
