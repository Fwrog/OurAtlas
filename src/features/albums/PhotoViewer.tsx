/**
 * 在相册和照片墙里就地看照片：暗房，左右翻整面墙（或整本相册），说明层写地点、时间和「这张照片的故事」。
 */
import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAtlas } from '@/app/atlas';
import { formatFuzzyDate } from '@/model/fuzzyDate';
import { experienceOfMedia } from '@/model/queries';
import { mediaDate } from '@/model/stories';
import type { Media } from '@/model/types';
import { Darkroom, OverflowMenu, Postmark, darkroomItemOf, type MenuEntry } from '@/ui';
import s from './Albums.module.css';

function PhotoCaption({ media }: { media: Media }) {
  const { index } = useAtlas();
  const found = experienceOfMedia(index, media.id);
  const date = mediaDate(index, media);
  const caption = media.caption?.trim();
  return (
    <div className={s.caption}>
      <Postmark date={date} size={44} />
      <div>
        {caption && <p className={s.captionText}>{caption}</p>}
        <p className={s.captionMeta}>{found?.place?.name ?? '地点待补'}</p>
        <p className={s.captionMeta}>{formatFuzzyDate(date)}</p>
        {found && (
          <Link className={s.storyLink} to={`/e/${found.experience.id}`}>
            这张照片的故事
          </Link>
        )}
      </div>
    </div>
  );
}

export interface PhotoViewerProps {
  media: readonly Media[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  /** 「…」里除了「打开照片页」以外的操作（例如设为封面、拿出相册）。 */
  actions?: (media: Media) => MenuEntry[];
  'aria-label'?: string;
}

export function PhotoViewer({ media, index, onIndexChange, onClose, actions, ...rest }: PhotoViewerProps) {
  const navigate = useNavigate();
  const items = useMemo(() => media.map(darkroomItemOf), [media]);
  const byId = useMemo(() => new Map(media.map((m) => [m.id, m])), [media]);
  return (
    <Darkroom
      items={items}
      index={Math.min(index, items.length - 1)}
      onIndexChange={onIndexChange}
      onClose={onClose}
      // 缩略图还在页面上：就地打开不做共享元素过渡，免得同名冲突。
      viewTransition={false}
      aria-label={rest['aria-label']}
      caption={(item) => {
        const m = byId.get(item.id);
        return m ? <PhotoCaption media={m} /> : null;
      }}
      menu={(item) => {
        const m = byId.get(item.id);
        if (!m) return null;
        const entries: MenuEntry[] = [...(actions?.(m) ?? []), { id: 'page', label: '打开照片页', onSelect: () => navigate(`/m/${m.id}`) }];
        return <OverflowMenu variant="onDark" items={entries} label="这张照片的更多操作" />;
      }}
    />
  );
}
