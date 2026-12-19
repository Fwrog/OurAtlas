/**
 * 年度小册的纯计算：有哪些年份、还没亲手挑过时推荐哪几段、每张明信片上放什么。
 * 不读全局状态，测试直接喂索引。时间保持原有精度，地点没有就空着。
 */
import { compareFuzzyTime, yearsSpanned } from '@/model/fuzzyDate';
import type { ReviewPick } from '@/model/ops';
import { coverOf, experienceTime, mediaOfExperience, visitTime, visitsOfExperience, yearsWithMemories } from '@/model/queries';
import { coverOfVisit, storyCard, type ReviewView } from '@/model/stories';
import type { AtlasIndex, BlobRef, FuzzyTime, ID, Media, PersonId, Place } from '@/model/types';

/** 自动挑的上限：一叠小册五到十二张最好读，自动的留一点余地给两个人自己加。 */
export const AUTO_PICK_LIMIT = 9;
/** 明信片上「一句话」最多几个字；更长的去故事页读全文。 */
export const CARD_LINE_CHARS = 60;

/** 有回忆的年份，从早到晚。 */
export function reviewYears(index: AtlasIndex): number[] {
  return yearsWithMemories(index);
}

/** 没给年份时去哪一年：最近一个有回忆的年份；一段回忆都没有时 undefined。 */
export function latestReviewYear(index: AtlasIndex): number | undefined {
  return reviewYears(index).at(-1);
}

/** 只在有回忆的年份之间翻：前一个、后一个。 */
export function neighbourYears(years: readonly number[], year: number): { prev?: number; next?: number } {
  const out: { prev?: number; next?: number } = {};
  for (const y of years) {
    if (y < year && (out.prev === undefined || y > out.prev)) out.prev = y;
    if (y > year && (out.next === undefined || y < out.next)) out.next = y;
  }
  return out;
}

/** 路由里的年份：只认四位数的公元年份。 */
export function parseReviewYear(raw: string | undefined): number | undefined {
  if (!raw || !/^\d{4}$/.test(raw)) return undefined;
  const year = Number(raw);
  return year >= 1 ? year : undefined;
}

interface Ranked {
  id: ID;
  /** 在 candidates.experiences 里的位置（已按时间排好），选完以后按它恢复时间顺序。 */
  order: number;
  score: number;
}

/**
 * 这一年里每段回忆的推荐分：重要时刻最先，其次是去了「今年第一次去的地方」的，再看照片多少。
 * 分数只用来排先后，不给人看。
 */
function rankExperiences(index: AtlasIndex, view: ReviewView): Ranked[] {
  const firstTime = new Set(view.candidates.firstTimePlaces.map((p) => p.id));
  return view.candidates.experiences.map((experience, order) => {
    const photos = mediaOfExperience(index, experience.id).length;
    const touchesFirst = visitsOfExperience(index, experience.id).some(
      (v) => v.placeId !== undefined && firstTime.has(v.placeId) && yearsSpanned(visitTime(index, v)).includes(view.year),
    );
    // 照片封顶 50 张：一次拍了几百张的出游不该把重要时刻挤下去。
    const score = (experience.moment ? 1000 : 0) + (touchesFirst ? 100 : 0) + Math.min(photos, 50);
    return { id: experience.id, order, score };
  });
}

function byScore(a: Ranked, b: Ranked): number {
  return b.score - a.score || a.order - b.order;
}

/**
 * 还没亲手挑过时的推荐：按推荐分取前 limit 段，再按时间先后排，读起来是一年的顺序。
 * 只挑经历；「今年第一次去的地方」另有一张集邮插条，不重复占明信片。
 */
export function autoPicks(index: AtlasIndex, view: ReviewView, limit = AUTO_PICK_LIMIT): ReviewPick[] {
  return rankExperiences(index, view)
    .sort(byScore)
    .slice(0, Math.max(0, limit))
    .sort((a, b) => a.order - b.order)
    .map(({ id }) => ({ kind: 'experience', id }));
}

/** 两个人挑过的（已经不在的记录 reviewOf 已经跳过）。 */
export function savedPicks(view: ReviewView): ReviewPick[] {
  return view.picks.map((p) => {
    const id = p.kind === 'place' ? p.place.id : p.experience.id;
    return p.note ? { kind: p.kind, id, note: p.note } : { kind: p.kind, id };
  });
}

/** 小册里实际放的：亲手挑过就用挑的；一个都没有（还没挑或挑的都被删了）就用推荐，并标明是自动挑的。 */
export function bookPicks(index: AtlasIndex, view: ReviewView): { picks: ReviewPick[]; auto: boolean } {
  const saved = savedPicks(view);
  return saved.length ? { picks: saved, auto: false } : { picks: autoPicks(index, view), auto: true };
}

export interface ReviewCardData {
  /** 'experience:<id>' 或 'place:<id>'。 */
  key: string;
  kind: ReviewPick['kind'];
  id: ID;
  /** 原样；经历没有标题时由界面写「没有名字的回忆」。 */
  title: string;
  /** 去哪里读全文（路由路径，不带 #）。 */
  to: string;
  time?: FuzzyTime;
  /** 经历去过的地方；地方卡就是它自己。 */
  places: Place[];
  photo?: Media;
  /** 挑选时写的那句话。 */
  note?: string;
  /** 没写挑选理由时，取一个人写在这段回忆上的第一句。 */
  voice?: { author: PersonId; text: string };
  moment?: { label?: string };
  /** 地方卡：这一年不止去过一次。 */
  again?: boolean;
}

/** 取一句话：第一句（到句号、问号、叹号或换行为止），太长就截断。 */
export function firstLine(text: string, max = CARD_LINE_CHARS): string {
  const flat = text.trim();
  const sentence = /^[^。！？!?\n]*[。！？!?]?/.exec(flat)?.[0]?.trim() || flat;
  const chars = [...sentence];
  return chars.length > max ? `${chars.slice(0, max).join('').trimEnd()}…` : sentence;
}

function experienceCard(index: AtlasIndex, pick: ReviewPick): ReviewCardData | undefined {
  const card = storyCard(index, pick.id);
  if (!card) return undefined;
  const out: ReviewCardData = {
    key: `experience:${pick.id}`,
    kind: 'experience',
    id: pick.id,
    title: card.experience.title,
    to: `/e/${pick.id}`,
    places: card.places,
  };
  if (card.time) out.time = card.time;
  if (card.cover) out.photo = card.cover;
  if (card.moment) out.moment = card.moment;
  const note = pick.note?.trim();
  if (note) out.note = note;
  else {
    const first = card.voices[0];
    if (first) out.voice = { author: first.author, text: firstLine(first.voice.text) };
  }
  return out;
}

function placeCard(index: AtlasIndex, view: ReviewView, pick: ReviewPick): ReviewCardData | undefined {
  const place = index.places[pick.id];
  if (!place) return undefined;
  const visits = view.candidates.places.find((p) => p.place.id === pick.id)?.visits ?? [];
  const out: ReviewCardData = { key: `place:${pick.id}`, kind: 'place', id: pick.id, title: place.name, to: `/p/${pick.id}`, places: [place] };
  const first = visits[0];
  const time = first && visitTime(index, first);
  if (time) out.time = time;
  for (const visit of visits) {
    const cover = coverOfVisit(index, visit.id);
    if (cover) {
      out.photo = cover;
      break;
    }
  }
  if (visits.length > 1) out.again = true;
  const note = pick.note?.trim() || place.note?.trim();
  if (note) out.note = firstLine(note, 120);
  return out;
}

/** 每张明信片要放的东西，按挑选顺序；已经不在的跳过。 */
export function reviewCards(index: AtlasIndex, view: ReviewView, picks: readonly ReviewPick[]): ReviewCardData[] {
  const out: ReviewCardData[] = [];
  for (const pick of picks) {
    const card = pick.kind === 'place' ? placeCard(index, view, pick) : experienceCard(index, pick);
    if (card) out.push(card);
  }
  return out;
}

/**
 * 封面照片：挑进小册的第一张有照片的；都没有照片时，从这一年推荐分最高、有照片的回忆里取。
 * 图片优先于视频封面。
 */
export function coverPhoto(index: AtlasIndex, view: ReviewView, cards: readonly ReviewCardData[]): Media | undefined {
  const fromCards = cards.find((c) => c.photo?.kind === 'image')?.photo ?? cards.find((c) => c.photo)?.photo;
  if (fromCards) return fromCards;
  let video: Media | undefined;
  for (const { id } of rankExperiences(index, view).sort(byScore)) {
    const cover = coverOf(index, id);
    if (cover?.kind === 'image') return cover;
    video ??= cover;
  }
  return video;
}

/** 一张照片的静态画面：图片用 large ? 大图 : 缩略图；视频用封面帧（没有就用缩略图）。 */
export function stillOf(media: Media, large: boolean): BlobRef {
  if (media.kind === 'video') return media.variants.poster ?? media.variants.thumb;
  return large ? media.variants.view : media.variants.thumb;
}

export interface FirstPlaceStamp {
  place: Place;
  time?: FuzzyTime;
  photo?: Media;
}

/** 「今年第一次去的地方」的邮票：这一年第一次到访的时间和那次的照片。 */
export function firstPlaceStamps(index: AtlasIndex, view: ReviewView): FirstPlaceStamp[] {
  return view.candidates.firstTimePlaces.map((place) => {
    const visits = view.candidates.places.find((p) => p.place.id === place.id)?.visits ?? [];
    const stamp: FirstPlaceStamp = { place };
    const first = visits[0];
    const time = first && visitTime(index, first);
    if (time) stamp.time = time;
    for (const visit of visits) {
      const cover = coverOfVisit(index, visit.id);
      if (cover) {
        stamp.photo = cover;
        break;
      }
    }
    return stamp;
  });
}

/** 一段经历在挑选列表里的样子：标题、时间、一张小图。 */
export function candidateOf(index: AtlasIndex, id: ID): { title: string; time?: FuzzyTime; photo?: Media } | undefined {
  const experience = index.experiences[id];
  if (!experience) return undefined;
  const out: { title: string; time?: FuzzyTime; photo?: Media } = { title: experience.title };
  const time = experienceTime(index, experience);
  if (time) out.time = time;
  const cover = coverOf(index, id);
  if (cover) out.photo = cover;
  return out;
}

/** 两个挑选是不是同一个（不比较那句话）。 */
export function samePick(a: Pick<ReviewPick, 'kind' | 'id'>, b: Pick<ReviewPick, 'kind' | 'id'>): boolean {
  return a.kind === b.kind && a.id === b.id;
}

/** 按时间先后比较两张卡（挑选时「按时间排」用）。时间待补的排最后。 */
export function compareCardTime(a: Pick<ReviewCardData, 'time'>, b: Pick<ReviewCardData, 'time'>): number {
  return compareFuzzyTime(a.time, b.time);
}
