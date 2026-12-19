/**
 * 心愿页要的数据：排好的心愿、实现它的那几段回忆、挑「已经写过的那段回忆」时的候选。纯函数。
 */
import { compareIso } from '@/model/clock';
import { compareFuzzyTime } from '@/model/fuzzyDate';
import { experienceTime, placesOfExperience } from '@/model/queries';
import { storyCard } from '@/model/stories';
import type { StoryCard as StoryCardView } from '@/model/stories';
import type { AtlasIndex, Experience, FuzzyTime, ID, Place, Wish } from '@/model/types';
import { matchesQuery } from '../places/placeText';

/** 实现了：至少挂着一段还在库里的回忆（另一台设备刚删掉的那段不算）。 */
export const isFulfilled = (index: AtlasIndex, wish: Wish): boolean =>
  !!wish.fulfilledBy?.some((id) => !!index.experiences[id]);

/** 心愿页的顺序：还没实现的在前；各自最近许下的在前。 */
export function sortWishes(index: AtlasIndex, wishes: readonly Wish[]): Wish[] {
  return wishes
    .slice()
    .sort(
      (a, b) =>
        Number(isFulfilled(index, a)) - Number(isFulfilled(index, b)) ||
        compareIso(b.createdAt, a.createdAt) ||
        (a.id < b.id ? -1 : 1),
    );
}

/** 实现这个心愿的回忆（还在库里的），按发生的先后。 */
export function fulfilledStories(index: AtlasIndex, wish: Wish): StoryCardView[] {
  const cards: StoryCardView[] = [];
  for (const id of wish.fulfilledBy ?? []) {
    const card = storyCard(index, id);
    if (card) cards.push(card);
  }
  return cards.sort((a, b) => compareFuzzyTime(a.time, b.time));
}

export interface ExperienceChoice {
  experience: Experience;
  time?: FuzzyTime;
  places: Place[];
  /** 这段回忆去过心愿里的那个地方。 */
  atPlace: boolean;
}

/**
 * 「已经写过那段回忆」的候选：去过心愿那个地方的排在前面，其余按时间从新到旧（时间待补的最后）；
 * 已经挂在这个心愿上的不再列出。query 按标题、到访标题和地方的称呼过滤。
 */
export function experienceChoices(index: AtlasIndex, wish: Pick<Wish, 'placeId' | 'fulfilledBy'>, query = ''): ExperienceChoice[] {
  const taken = new Set<ID>(wish.fulfilledBy ?? []);
  const rows: ExperienceChoice[] = [];
  for (const experience of Object.values(index.experiences)) {
    if (taken.has(experience.id)) continue;
    const places = placesOfExperience(index, experience.id);
    const visitTitles = experience.visitIds.map((id) => index.visits[id]?.title);
    if (!matchesQuery([experience.title, ...visitTitles, ...places.flatMap((p) => [p.name, ...(p.aliases ?? [])])], query)) {
      continue;
    }
    const row: ExperienceChoice = {
      experience,
      places,
      atPlace: wish.placeId !== undefined && places.some((p) => p.id === wish.placeId),
    };
    const time = experienceTime(index, experience);
    if (time) row.time = time;
    rows.push(row);
  }
  return rows.sort((a, b) => {
    if (a.atPlace !== b.atPlace) return a.atPlace ? -1 : 1;
    if (!!a.time !== !!b.time) return a.time ? -1 : 1;
    return compareFuzzyTime(b.time, a.time) || compareIso(b.experience.createdAt, a.experience.createdAt);
  });
}
