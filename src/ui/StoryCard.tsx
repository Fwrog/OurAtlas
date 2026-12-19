import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import type { FuzzyTime, Person } from '@/model/types';
import type { BlobLike } from './BlobSource';
import { cx } from './cx';
import { FuzzyTimeText } from './FuzzyTimeText';
import { Postcard, PostcardImage } from './Postcard';
import { Postmark } from './Postmark';
import { BlobImage } from './Reveal';
import { useIsMobile } from './useMediaQuery';
import { personInk } from './Voice';
import styles from './StoryCard.module.css';

export interface StoryPhoto extends BlobLike {
  width: number;
  height: number;
}

export interface StoryCardProps {
  /** 这段回忆的 id：决定倾斜角度、邮戳角度与共享元素过渡名。 */
  id: string;
  /** 点了去哪里（'#/e/…' 用路由跳转）。和 onClick 二选一。 */
  href?: string;
  onClick?: () => void;
  title: string;
  /** 整段经历的时间，原样保留精度（「2019 年春天，大约」）。 */
  time?: FuzzyTime;
  /** 这段回忆去过的地方（按记录顺序）。空数组时写「地点待补」。 */
  places: { id: string; name: string }[];
  /** 封面（列表里用缩略图 variants.thumb，带上原图宽高）。 */
  cover?: StoryPhoto;
  /** 封面下面一排小图（最多显示 3 张）。 */
  extraPhotos?: StoryPhoto[];
  /** 还有多少张没显示（写成「还有 5 张」）。 */
  moreCount?: number;
  /** 两个人的摘录，每人最多 2 行。只有一个人写了就只有一段；都没写就不显示。 */
  voices: { person: Person; text: string }[];
  /** 重要时刻：邮戳换成纪念戳，印上名称。 */
  moment?: { label?: string };
  /** 一行补充，例如「这里来过 3 次」。 */
  revisitNote?: string;
  /** photo：照片明信片；text：信纸片段（没有照片时用）。 */
  variant: 'photo' | 'text';
  /** 封面的共享元素过渡名（与暗房或阅读页的大图一致时，点开会连起来过渡）。 */
  viewTransitionName?: string;
  /** 标题的层级（默认 3）。放在月份 h3 下面时传 4，标题导航才不跳级。 */
  headingLevel?: 2 | 3 | 4;
  className?: string;
  style?: CSSProperties;
}

/**
 * 故事卡片（纯展示）：照片明信片，邮戳半压在照片角上；文楷标题、地点称呼、按原精度写出的时间、
 * 两个人各两行的摘录（作者墨色加段首竖笔画加名字）。整张卡都可以点，链接本身是标题。
 */
export function StoryCard({
  id,
  href,
  onClick,
  title,
  time,
  places,
  cover,
  extraPhotos = [],
  moreCount = 0,
  voices,
  moment,
  revisitNote,
  variant,
  viewTransitionName,
  headingLevel = 3,
  className,
  style,
}: StoryCardProps) {
  const mobile = useIsMobile();
  const date = time?.start ?? time?.end;
  const showPhoto = variant === 'photo' && !!cover;
  const placeText = places.length ? places.map((p) => p.name).join('、') : '地点待补';
  const shownExtras = showPhoto ? extraPhotos.slice(0, 3) : [];
  const hidden = moreCount + Math.max(0, extraPhotos.length - shownExtras.length);
  const written = voices.filter((v) => v.text.trim());

  const postmark = moment ? (
    <Postmark variant="commemorative" date={date} label={moment.label} size={mobile ? 60 : 72} decorative />
  ) : (
    <Postmark date={date} label={places[0]?.name} size={mobile ? 48 : 56} decorative />
  );

  const Heading = `h${headingLevel}` as const;
  const titleText = <span className={styles.titleText}>{title || '没有名字的回忆'}</span>;
  const titleEl = onClick ? (
    <button type="button" className={styles.cover} onClick={onClick}>
      {titleText}
    </button>
  ) : href?.startsWith('#/') ? (
    <Link className={styles.cover} to={href.slice(1)}>
      {titleText}
    </Link>
  ) : href ? (
    <a className={styles.cover} href={href}>
      {titleText}
    </a>
  ) : (
    titleText
  );

  return (
    <Postcard
      id={id}
      className={cx(styles.card, variant === 'text' && styles.text, className)}
      style={style}
      photo={
        showPhoto && cover ? (
          <PostcardImage
            photo={cover}
            width={cover.width}
            height={cover.height}
            alt=""
            viewTransitionName={viewTransitionName}
          />
        ) : undefined
      }
      postmark={postmark}
    >
      {shownExtras.length > 0 && (
        <div className={styles.extras} aria-hidden="true">
          {shownExtras.map((p) => (
            <span key={p.id} className={styles.extra}>
              <BlobImage blob={p} alt="" />
            </span>
          ))}
          {hidden > 0 && <span className={styles.more}>还有 {hidden} 张</span>}
        </div>
      )}
      <Heading className={styles.title}>{titleEl}</Heading>
      {moment && (
        <p className={styles.moment}>
          重要时刻{moment.label?.trim() ? `：${moment.label.trim()}` : ''}
        </p>
      )}
      <p className={cx(styles.places, !places.length && styles.missing)}>{placeText}</p>
      <p className={styles.time}>
        <FuzzyTimeText time={time} showNote />
      </p>
      {revisitNote && <p className={styles.revisit}>{revisitNote}</p>}
      {written.length > 0 && (
        <div className={styles.voices}>
          {written.map(({ person, text }) => (
            <p key={person.id} className={styles.voice} style={{ ['--ink-author' as string]: personInk(person) }}>
              <span className={styles.who}>{person.name}：</span>
              {text.trim()}
            </p>
          ))}
        </div>
      )}
      {!showPhoto && hidden > 0 && <p className={styles.more}>还有 {hidden} 张照片</p>}
    </Postcard>
  );
}
