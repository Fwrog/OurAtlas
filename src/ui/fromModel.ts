/**
 * 把 model 的查询结果接到展示组件上。两边是分开写的：Media.kind 是 'image'，暗房要 'photo'；
 * stories.storyCard 给的是记录，StoryCard 组件要的是可直接展示的字段。页面统一用这里的转换，
 * 免得每一页各写一份、各自出错。
 */
import { formatFuzzyDate, truncateFuzzyDate } from '@/model/fuzzyDate';
import type { StoryCard as StoryCardView, YearMonths } from '@/model/stories';
import type { Media, Person, PersonId, SharedMedia } from '@/model/types';
import type { DarkroomItem } from './Darkroom';
import type { StoryCardProps, StoryPhoto } from './StoryCard';

/** 卡片、明信片上的小图：缩略图，带上原图宽高（画框按它算比例）。视频用的是封面帧缩略图。 */
export function storyPhotoOf(media: Media): StoryPhoto {
  const { id, mime } = media.variants.thumb;
  return { id, mime, width: media.width, height: media.height };
}

/** 库里的一张照片或一段视频 → 暗房里的一项。说明文字当作读屏描述。 */
export function darkroomItemOf(media: Media): DarkroomItem {
  const { thumb, view, poster } = media.variants;
  const item: DarkroomItem = {
    id: media.id,
    kind: media.kind === 'video' ? 'video' : 'photo',
    view,
    thumb,
    width: media.width,
    height: media.height,
  };
  if (media.kind === 'video' && poster) item.poster = poster;
  const alt = media.caption?.trim();
  if (alt) item.alt = alt;
  return item;
}

/**
 * 分享包里的一项 → 暗房里的一项。分享包里只有文件编号，类型按打包时的规则补上：
 * 缩略图与封面帧都是 JPEG，view 的类型就是 SharedMedia.mime。
 */
export function darkroomItemOfShared(media: SharedMedia): DarkroomItem {
  const item: DarkroomItem = {
    id: media.id,
    kind: media.kind === 'video' ? 'video' : 'photo',
    view: { id: media.view, mime: media.mime },
    thumb: { id: media.thumb, mime: 'image/jpeg' },
    width: media.width,
    height: media.height,
  };
  if (media.kind === 'video' && media.poster) item.poster = { id: media.poster, mime: 'image/jpeg' };
  const alt = media.caption?.trim();
  if (alt) item.alt = alt;
  return item;
}

export type StoryCardData = Pick<
  StoryCardProps,
  'id' | 'title' | 'time' | 'places' | 'cover' | 'extraPhotos' | 'moreCount' | 'voices' | 'moment' | 'revisitNote' | 'variant'
>;

/**
 * 「第 2 次来这里，第一次是 2019 年 6 月 14 日」。第一次的时间常由照片推出、带着几点几分，
 * 这里只写到日；原本只到月或年的保持原样，不补全。
 */
export function revisitNoteOf(card: Pick<StoryCardView, 'revisit' | 'places'>): string | undefined {
  const r = card.revisit;
  if (!r) return undefined;
  const where = card.places.length > 1 ? r.place.name : '这里';
  const first = r.first.time?.start ?? r.first.time?.end;
  const day = first && truncateFuzzyDate(first, 'day');
  return day ? `第 ${r.nth} 次来${where}，第一次是 ${formatFuzzyDate(day)}` : `第 ${r.nth} 次来${where}`;
}

/**
 * stories.storyCard 的结果 → StoryCard 组件的展示字段（href / onClick / className 由页面自己加）。
 * 标题原样传：没有标题时组件自己写「没有名字的回忆」。不要拿 titleHint 填进标题以外的地方。
 * 没有照片时用信纸样式（variant 'text'）。
 */
export function storyCardPropsOf(card: StoryCardView, people: Record<PersonId, Person>): StoryCardData {
  const cover = card.cover && storyPhotoOf(card.cover);
  const extras = card.media.filter((m) => m.id !== card.cover?.id).map(storyPhotoOf);
  const data: StoryCardData = {
    id: card.experience.id,
    title: card.experience.title,
    time: card.time,
    places: card.places.map(({ id, name }) => ({ id, name })),
    cover,
    extraPhotos: extras,
    moreCount: Math.max(0, card.mediaCount - (cover ? 1 : 0) - extras.length),
    voices: card.voices.flatMap((v) => (people[v.author] ? [{ person: people[v.author], text: v.text }] : [])),
    variant: cover ? 'photo' : 'text',
  };
  if (card.moment) data.moment = card.moment;
  const note = revisitNoteOf(card);
  if (note) data.revisitNote = note;
  return data;
}

/** stories.yearMonths 的结果 → YearDial 的 months：只记得年份的那一年多一个 'unknown'。 */
export function yearDialMonths(list: readonly YearMonths[]): Record<number, (number | 'unknown')[]> {
  const out: Record<number, (number | 'unknown')[]> = {};
  for (const { year, months, monthUnknown } of list) {
    out[year] = monthUnknown ? [...months, 'unknown'] : [...months];
  }
  return out;
}
