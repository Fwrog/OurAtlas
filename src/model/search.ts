/**
 * 在库里找东西。纯函数，全部在本机内存里算。
 *
 * 搜的是两个人写下的内容：称呼、标题、文字、照片说明、时间，以及重要时刻的名字。
 * 文件名、坐标这类技术信息不参与匹配。
 * 关键词之间用空格隔开时，每个词都要对得上（「2021 杭州」= 2021 年在杭州的回忆）。
 */
import { compareIso } from './clock';
import { compareFuzzyDate, compareFuzzyTime, formatFuzzyTime } from './fuzzyDate';
import { experienceTime, placesOfExperience } from './queries';
import type { AtlasIndex, Experience, ID, Media, Place, Voice, Wish } from './types';

export interface SearchResult {
  places: Place[];
  experiences: Experience[];
  media: Media[];
  wishes: Wish[];
}

/** 搜「重要时刻」（或其中的两个字以上）时，列出全部重要时刻。 */
const MOMENT_KEYWORD = '重要时刻';

/** 统一全角半角与大小写，去掉空白，让「2021年5月」也能对上「2021 年 5 月」。 */
function fold(text: string): string {
  return text.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, '');
}

function tokensOf(query: string): string[] {
  return query
    .normalize('NFKC')
    .split(/\s+/)
    .map(fold)
    .filter(Boolean);
}

/** 把几段文字合成一份可以被搜的文本；用不会出现在关键词里的字符隔开，避免跨字段拼出假匹配。 */
function haystack(values: (string | undefined)[]): string {
  return values
    .filter((v): v is string => !!v)
    .map(fold)
    .join('\u0000');
}

function byCreated(a: { createdAt: string; id: ID }, b: { createdAt: string; id: ID }): number {
  return compareIso(a.createdAt, b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * 搜索。空关键词返回空结果。
 * 经历按时间排序（时间待补的在最后），地方按称呼，照片按拍摄时间，心愿按写下的先后。
 */
export function searchIndex(index: AtlasIndex, query: string): SearchResult {
  const tokens = tokensOf(query ?? '');
  if (!tokens.length) return { places: [], experiences: [], media: [], wishes: [] };
  const all = (text: string): boolean => tokens.every((t) => text.includes(t));
  const wantsMoments = tokens.length === 1 && tokens[0]!.length >= 2 && MOMENT_KEYWORD.includes(tokens[0]!);

  // 文字按所写的对象归拢，后面拼进各自的可搜文本。
  const voiceText = new Map<string, string[]>();
  for (const voice of Object.values(index.voices)) {
    if (!voice?.target) continue;
    const key = `${voice.target.kind}:${voice.target.id}`;
    const list = voiceText.get(key);
    if (list) list.push(voice.text);
    else voiceText.set(key, [voice.text]);
  }
  const voicesOn = (kind: Voice['target']['kind'], id: ID): string[] => voiceText.get(`${kind}:${id}`) ?? [];

  const placeText = (p: Place): string =>
    haystack([
      p.name,
      p.officialName,
      p.note,
      ...(p.aliases ?? []),
      p.area?.country,
      p.area?.region,
      p.area?.city,
      p.area?.district,
      ...voicesOn('place', p.id),
    ]);
  const places = Object.values(index.places)
    .filter((p) => all(placeText(p)))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN') || (a.id < b.id ? -1 : 1));

  const experiences = Object.values(index.experiences)
    .filter((e) => {
      if (wantsMoments && e.moment) return true;
      const time = experienceTime(index, e);
      const parts: (string | undefined)[] = [
        e.title,
        formatFuzzyTime(time),
        formatFuzzyTime(time, { short: true }),
        time?.start?.note,
        time?.end?.note,
        ...(e.tags ?? []),
        e.moment?.label,
        ...voicesOn('experience', e.id),
      ];
      for (const id of e.visitIds) {
        const v = index.visits[id];
        if (!v) continue;
        parts.push(v.title, v.note, ...voicesOn('visit', v.id));
      }
      for (const p of placesOfExperience(index, e.id)) {
        parts.push(p.name, p.officialName, ...(p.aliases ?? []), p.area?.city, p.area?.district, p.area?.region);
      }
      return all(haystack(parts));
    })
    .map((e) => ({ e, t: experienceTime(index, e) }))
    .sort((a, b) => compareFuzzyTime(a.t, b.t) || byCreated(a.e, b.e))
    .map((x) => x.e);

  const media = Object.values(index.media)
    .filter((m) => !!m.caption && all(haystack([m.caption])))
    .sort((a, b) => compareFuzzyDate(a.takenAt, b.takenAt) || byCreated(a, b));

  const wishes = Object.values(index.wishes)
    .filter((w) => {
      const place = w.placeId !== undefined ? index.places[w.placeId] : undefined;
      return all(haystack([w.title, w.note, place?.name, ...voicesOn('wish', w.id)]));
    })
    .sort(byCreated);

  return { places, experiences, media, wishes };
}
