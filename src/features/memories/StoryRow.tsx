import { Link } from 'react-router-dom';
import type { StoryCard as StoryCardView } from '@/model/stories';
import { BlobImage, FuzzyTimeText, Postmark, cx } from '@/ui';
import { storyTitle } from './shared';
import s from './StoryRow.module.css';

/**
 * 一段回忆的紧凑一行（搜索结果）：左边一张小照片，没有照片时是一枚邮戳；右边标题、时间、地方。
 * 时间线用完整的 StoryCard，这里只要一眼认出是哪一段。
 */
export function StoryRow({ card, className }: { card: StoryCardView; className?: string }) {
  const { experience, cover, time, places, moment } = card;
  const date = time?.start ?? time?.end;
  // 视频的缩略图就是封面帧。
  const picture = cover?.variants.thumb;
  return (
    <Link to={`/e/${experience.id}`} className={cx(s.row, className)}>
      <span className={s.picture}>
        {picture ? (
          <BlobImage blob={picture} alt="" placeholder={places[0] && Array.from(places[0].name)[0]} />
        ) : (
          <Postmark date={date} size={52} variant={moment ? 'commemorative' : 'visit'} label={moment?.label} decorative />
        )}
      </span>
      <span className={s.text}>
        <span className={s.title}>{storyTitle(experience)}</span>
        <span className={s.meta}>
          <FuzzyTimeText time={time} />
        </span>
        {places.length > 0 && <span className={s.places}>{places.map((p) => p.name).join('、')}</span>}
      </span>
    </Link>
  );
}
