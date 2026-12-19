/**
 * 一个地方的页面要的纯数据：每次到访的明信片、可以拿来对照的年份、合并和删除前要说明的后果。
 */
import { coverOfVisit, excerpt } from '@/model/stories';
import type { PlaceVisitEntry, PlaceYear, ThenAndNowSide } from '@/model/stories';
import type { AtlasIndex, ID, Media, Person, PersonId, Place } from '@/model/types';
// 直接从 fromModel 取：这里是纯函数，不需要把整套组件拉进来。
import { storyPhotoOf } from '@/ui/fromModel';
import type { StoryCardData } from '@/ui/fromModel';

/** 明信片下面最多再摆几张小图（与 StoryCard 一致）。 */
const EXTRA_PHOTOS = 3;

/**
 * 一次到访 → 一张明信片（StoryCard 的展示字段）：那次的封面、时间、标题、两个人的话。
 * 标题用整段回忆的标题；没有时用这一站自己的标题，都没有就留空（卡片会写「没有名字的回忆」）。
 * 来过不止一次时，最早那张写上「第一次来这里」。
 */
export function visitCardData(
  index: AtlasIndex,
  entry: PlaceVisitEntry,
  people: Record<PersonId, Person>,
  opts?: { first?: boolean },
): StoryCardData {
  const cover = coverOfVisit(index, entry.visit.id);
  const rest = entry.media.filter((m) => m.id !== cover?.id);
  const extras = cover ? rest.slice(0, EXTRA_PHOTOS).map(storyPhotoOf) : [];
  const seen = new Set<PersonId>();
  const voices: StoryCardData['voices'] = [];
  for (const voice of entry.voices) {
    const person = people[voice.author];
    if (!person || seen.has(voice.author) || !voice.text.trim()) continue;
    seen.add(voice.author);
    voices.push({ person, text: excerpt(voice.text) });
  }
  const data: StoryCardData = {
    id: entry.visit.id,
    title: entry.experience.title.trim() || entry.visit.title?.trim() || '',
    time: entry.time,
    places: [{ id: entry.place.id, name: entry.place.name }],
    extraPhotos: extras,
    moreCount: Math.max(0, rest.length - extras.length),
    voices,
    variant: cover ? 'photo' : 'text',
  };
  if (cover) data.cover = storyPhotoOf(cover);
  if (entry.experience.moment) data.moment = entry.experience.moment;
  if (opts?.first) data.revisitNote = '第一次来这里';
  return data;
}

/** 最早的那次到访（有年份的最早一年里的第一次）。只有一次到访时不算「第一次」。 */
export function firstVisitId(years: readonly PlaceYear[]): ID | undefined {
  const total = years.reduce((n, y) => n + y.visits.length, 0);
  if (total < 2) return undefined;
  return years.find((y) => y.year !== null)?.visits[0]?.visit.id;
}

/** 可以拿来对照的一年：这一年第一次和最后一次有照片的到访。 */
export interface PhotoYear {
  year: number;
  first: ThenAndNowSide;
  last: ThenAndNowSide;
}

export function photoYears(index: AtlasIndex, years: readonly PlaceYear[]): PhotoYear[] {
  const out: PhotoYear[] = [];
  for (const { year, visits } of years) {
    if (year === null) continue;
    const sides: ThenAndNowSide[] = [];
    for (const entry of visits) {
      const media = coverOfVisit(index, entry.visit.id);
      if (!media) continue;
      const side: ThenAndNowSide = { year, visit: entry.visit, experience: entry.experience, media };
      if (entry.time) side.time = entry.time;
      sides.push(side);
    }
    if (sides.length) out.push({ year, first: sides[0]!, last: sides[sides.length - 1]! });
  }
  return out;
}

/** 对照滑块里显示的图：照片用大图，视频用封面帧（没有时用缩略图）。 */
export function compareImage(media: Media) {
  return media.kind === 'video' ? (media.variants.poster ?? media.variants.thumb) : media.variants.view;
}

/** 一个地方身上挂着的东西：合并、删除前要说清楚它们会怎样。 */
export interface PlaceImpact {
  visits: number;
  wishes: number;
  voices: number;
  children: number;
}

export function placeImpact(index: AtlasIndex, placeId: ID): PlaceImpact {
  const count = <T>(list: Record<string, T>, hit: (item: T) => boolean) => Object.values(list).filter(hit).length;
  return {
    visits: count(index.visits, (v) => v.placeId === placeId && !!index.experiences[v.experienceId]),
    wishes: count(index.wishes, (w) => w.placeId === placeId),
    voices: count(index.voices, (v) => v.target.kind === 'place' && v.target.id === placeId),
    children: count(index.places, (p) => p.parentId === placeId),
  };
}

/** 汉字后面接数字时留一个空格（「这里有 3 次到访」），与别处的写法一致。只用在自己拼的说法上，不动地名。 */
const gap = (text: string) => (/^\d/.test(text) ? ` ${text}` : text);

/** 「3 次到访、1 个心愿和写给这里的话」：只列出有的。 */
function listImpact(impact: PlaceImpact): string {
  const parts: string[] = [];
  if (impact.visits) parts.push(`${impact.visits} 次到访`);
  if (impact.wishes) parts.push(`${impact.wishes} 个心愿`);
  if (impact.children) parts.push(`${impact.children} 个下面的地方`);
  if (impact.voices) parts.push('写给这里的话');
  if (parts.length < 2) return parts.join('');
  return `${parts.slice(0, -1).join('、')}和${gap(parts[parts.length - 1]!)}`;
}

export function mergeDescription(place: Pick<Place, 'name'>, target: Pick<Place, 'name'>, impact: PlaceImpact): string {
  const moved = listImpact(impact);
  const head = moved ? `「${place.name}」的${gap(moved)}都会挪到「${target.name}」。` : `「${place.name}」还没有回忆和心愿。`;
  return `${head}「${place.name}」这个称呼会留作「${target.name}」的别名。合并之后不能再拆开。`;
}

export function deleteDescription(place: Pick<Place, 'name'>, impact: PlaceImpact): string {
  const parts: string[] = [];
  if (impact.visits) {
    parts.push(`这里有 ${impact.visits} 次到访，删掉后它们会变成「地点待补」，照片和文字都还在。`);
  }
  if (impact.wishes) parts.push(`有 ${impact.wishes} 个心愿会不再关联地点。`);
  if (impact.children) parts.push(`下面的 ${impact.children} 个地方会变成独立的地方。`);
  if (impact.voices) parts.push('写给这里的话会一起删掉。');
  if (impact.visits) parts.push(`如果「${place.name}」和别的地方其实是同一处，用「合并到另一个地方」更好。`);
  else parts.push('删掉后不能恢复。');
  return parts.join('');
}
