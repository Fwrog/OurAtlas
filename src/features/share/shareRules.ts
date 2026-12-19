/**
 * 分享管理里不依赖界面的部分：预选参数、默认的隐私范围、组装 Share、发出前对计划的最后处理、
 * 「这份分享没有带出…」清单，以及列表上每份分享的说法。
 *
 * 清单一律拿生成出来的分享包（plan.manifest）和库里的原始记录对比得出，不写死：
 * 选项变了、redact 的规则变了，清单跟着变。
 */
import { minDisclosure } from '@/model/geo';
import { precisionOf } from '@/model/fuzzyDate';
import { compareIso } from '@/model/clock';
import { coverOf, experienceTime, experiencesInYear, visitTime, visitsAtPlace, voicesOf } from '@/model/queries';
import { reviewOf } from '@/model/stories';
import type {
  AtlasIndex, DatePrecision, DateDisclosure, FuzzyDate, FuzzyTime, ID, LocationDisclosure, Media, Share,
  SharedMedia, SharedPlace, ShareManifest, Visit,
} from '@/model/types';
import type { SharePlan } from '@/share/redact';

export type ShareItems = Share['items'];

export const EMPTY_ITEMS: ShareItems = { experienceIds: [], albumIds: [], mediaIds: [] };

/* ───────────── 预选：?e= ?p= ?album= ?review= ?m= ───────────── */

export type PreselectOrigin =
  | { kind: 'place'; placeId: ID }
  | { kind: 'review'; year: number }
  | { kind: 'album'; albumId: ID };

export interface Preselection {
  items: ShareItems;
  /** 从地方、年度回顾、相册带进来时，记下出处（用来写「在某地的几段回忆」）。 */
  origin?: PreselectOrigin;
}

function unique(ids: Iterable<ID>): ID[] {
  return [...new Set(ids)];
}

/** 一个地方（连同它下面的小地方）的全部回忆，按时间排。 */
export function experiencesAtPlace(index: AtlasIndex, placeId: ID): ID[] {
  return unique(visitsAtPlace(index, placeId, { includeDescendants: true }).map((x) => x.experience.id));
}

/**
 * 一年的回顾：两个人挑进小册的回忆，加上挑进小册的地方在这一年的回忆；什么都没挑时，就是这一年的全部回忆。
 */
export function experiencesOfReview(index: AtlasIndex, year: number): ID[] {
  const view = reviewOf(index, year);
  const inYear = new Set(experiencesInYear(index, year).map((e) => e.id));
  const ids: ID[] = [];
  for (const pick of view.picks) {
    if (pick.kind === 'experience') ids.push(pick.experience.id);
    else ids.push(...experiencesAtPlace(index, pick.place.id).filter((id) => inYear.has(id)));
  }
  return ids.length ? unique(ids) : [...inYear];
}

/** 读 /shares/new 的预选参数。不存在的编号直接丢掉；几种参数同时给时合在一起。 */
export function parsePreselect(params: URLSearchParams, index: AtlasIndex): Preselection {
  const experienceIds: ID[] = [];
  const albumIds: ID[] = [];
  const mediaIds: ID[] = [];
  let origin: PreselectOrigin | undefined;

  for (const raw of params.getAll('e')) {
    for (const id of raw.split(',')) if (index.experiences[id]) experienceIds.push(id);
  }
  const placeId = params.get('p');
  if (placeId && index.places[placeId]) {
    experienceIds.push(...experiencesAtPlace(index, placeId));
    origin = { kind: 'place', placeId };
  }
  const review = params.get('review');
  if (review && /^\d{4}$/.test(review)) {
    const year = Number(review);
    const ids = experiencesOfReview(index, year);
    if (ids.length) {
      experienceIds.push(...ids);
      origin ??= { kind: 'review', year };
    }
  }
  const albumId = params.get('album');
  if (albumId && index.albums[albumId]) {
    albumIds.push(albumId);
    origin ??= { kind: 'album', albumId };
  }
  for (const id of params.getAll('m')) if (index.media[id]) mediaIds.push(id);

  const items = { experienceIds: unique(experienceIds), albumIds: unique(albumIds), mediaIds: unique(mediaIds) };
  return origin ? { items, origin } : { items };
}

export function isEmptyItems(items: ShareItems): boolean {
  return !items.experienceIds.length && !items.albumIds.length && !items.mediaIds.length;
}

/* ───────────── 隐私范围 ───────────── */

export const LOCATION_TEXT: Record<LocationDisclosure, string> = {
  hidden: '不写地点',
  country: '只写国家',
  region: '只写省份',
  city: '只写城市',
  district: '写到街区',
  exact: '精确位置',
};

export const DATE_TEXT: Record<DateDisclosure, string> = {
  hidden: '不写时间',
  year: '只写年份',
  month: '写到月',
  day: '写到哪一天',
  full: '照原样',
};

/** 这份分享牵涉到的地方 id（回忆的到访、相册和单张照片所在的到访）。 */
export function placesOfItems(index: AtlasIndex, items: ShareItems): ID[] {
  const ids: ID[] = [];
  for (const eid of items.experienceIds) {
    for (const vid of index.experiences[eid]?.visitIds ?? []) {
      const placeId = index.visits[vid]?.placeId;
      if (placeId) ids.push(placeId);
    }
  }
  const media = [...items.albumIds.flatMap((id) => index.albums[id]?.mediaIds ?? []), ...items.mediaIds];
  for (const mid of media) {
    const visit = index.media[mid] && index.visits[index.media[mid]!.visitId];
    if (visit?.placeId) ids.push(visit.placeId);
  }
  return unique(ids).filter((id) => !!index.places[id]);
}

/**
 * 默认的位置档：最多写到城市；牵涉到的地方里有人设得更保守（只写省份、只写国家），就取最保守的那一档。
 * 设成「隐去位置」的地方（家、公司）不参与：无论选哪一档都不会写出它们在哪（在那里的照片和话仍跟着回忆带出）。
 */
export function defaultLocation(index: AtlasIndex, items: ShareItems): LocationDisclosure {
  let level: LocationDisclosure = 'city';
  for (const id of placesOfItems(index, items)) {
    const cap = index.places[id]!.shareCap ?? 'city';
    if (cap !== 'hidden') level = minDisclosure(level, cap);
  }
  return level;
}

/* ───────────── 组装 ───────────── */

export type ExpiryChoice = 'day' | 'week' | 'month' | 'forever';

export const EXPIRY: { value: ExpiryChoice; label: string; days: number }[] = [
  { value: 'day', label: '一天', days: 1 },
  { value: 'week', label: '一周', days: 7 },
  { value: 'month', label: '一个月', days: 30 },
  { value: 'forever', label: '一直有效', days: 0 },
];

export interface ShareChoices {
  items: ShareItems;
  location: LocationDisclosure;
  date: DateDisclosure;
  includeText: boolean;
  includeCaptions: boolean;
  /** 带出两个人给地方起的名字（不写地点时没有意义）。 */
  placeNames: boolean;
  expiry: ExpiryChoice;
  home: boolean;
  title?: string;
  message?: string;
}

/** 用选择拼出一条 Share 记录。now 来自 nowIso()，到期时间从它往后数。 */
export function buildShare(choices: ShareChoices, ids: { id: string; key: string }, now: string): Share {
  const days = EXPIRY.find((x) => x.value === choices.expiry)?.days ?? 7;
  const share: Share = {
    id: ids.id,
    key: ids.key,
    createdAt: now,
    updatedAt: now,
    audience: choices.home ? 'home' : 'link',
    options: {
      location: choices.location,
      date: choices.date,
      includeText: choices.includeText,
      includeCaptions: choices.includeCaptions,
      showPlaceNames: choices.location !== 'hidden' && choices.placeNames,
    },
    items: {
      experienceIds: [...choices.items.experienceIds],
      albumIds: [...choices.items.albumIds],
      mediaIds: [...choices.items.mediaIds],
    },
  };
  const title = choices.title?.trim();
  const message = choices.message?.trim();
  if (title) share.title = title;
  if (message) share.message = message;
  if (days) share.expiresAt = new Date(Date.parse(now) + days * 86_400_000).toISOString();
  return share;
}

/**
 * 发出前对计划的最后处理（只会减少带出的东西，或加上两个人主动选的署名）：
 * - smallPhotos：照片只带小图，大图那一份不打包；视频没有小的版本，照常带。
 * - from：两个人选择署名时写在信上的「小 A 和 小 B」。
 * - title / message：信封上的字（单独传，改字时不用重新生成整份计划）。
 */
export function finishPlan(
  plan: SharePlan,
  opts: { smallPhotos: boolean; from?: string; title?: string; message?: string },
): SharePlan {
  const dropped = new Set<string>();
  const shrink = (m: SharedMedia): SharedMedia => {
    if (!opts.smallPhotos || m.kind !== 'image' || m.view === m.thumb) return m;
    dropped.add(m.view);
    return { ...m, view: m.thumb, mime: 'image/jpeg' };
  };
  const manifest: ShareManifest = {
    ...plan.manifest,
    experiences: plan.manifest.experiences.map((e) => ({
      ...e,
      visits: e.visits.map((v) => ({ ...v, media: v.media.map(shrink) })),
    })),
    loose: plan.manifest.loose.map((l) => ({ ...l, media: shrink(l.media) })),
  };
  delete manifest.title;
  delete manifest.message;
  delete manifest.from;
  const title = opts.title?.trim();
  const message = opts.message?.trim();
  const from = opts.from?.trim();
  if (title) manifest.title = title;
  if (message) manifest.message = message;
  if (from) manifest.from = from;
  return { manifest, blobs: plan.blobs.filter((b) => !dropped.has(b.blobId)) };
}

/* ───────────── 「这份分享没有带出…」 ───────────── */

interface Source {
  placeId?: ID;
}

/** 与 redact 一致：一次到访里真正属于它的照片（父指针说了算）。 */
function mediaOfSharedVisit(index: AtlasIndex, visit: Visit): Media[] {
  return visit.mediaIds.map((id) => index.media[id]).filter((m): m is Media => m?.visitId === visit.id);
}

/** 与 redact 一致：一段回忆里属于它的到访，按记录顺序。 */
function visitsOfSharedStory(index: AtlasIndex, id: ID): Visit[] {
  return (index.experiences[id]?.visitIds ?? []).map((vid) => index.visits[vid]).filter((v): v is Visit => v?.experienceId === id);
}

/**
 * 按 redact 生成清单时同样的顺序，列出包里每一处地点对应的库内记录：
 * 先是每段回忆的到访，再是相册与单张照片里没有随回忆带出的那些。对不上时返回 null。
 */
function alignPlaces(index: AtlasIndex, share: Share, manifest: ShareManifest): (Source & { shared?: SharedPlace })[] | null {
  const out: (Source & { shared?: SharedPlace })[] = [];
  const included = new Set<ID>();
  const stories = unique(share.items.experienceIds).filter((id) => index.experiences[id]);
  if (stories.length !== manifest.experiences.length) return null;
  for (const [i, id] of stories.entries()) {
    const visits = visitsOfSharedStory(index, id);
    const shared = manifest.experiences[i]!.visits;
    if (visits.length !== shared.length) return null;
    visits.forEach((visit, j) => {
      for (const m of mediaOfSharedVisit(index, visit)) included.add(m.id);
      out.push({ placeId: visit.placeId, shared: shared[j]!.place });
    });
  }
  const loose = unique([...share.items.albumIds.flatMap((id) => index.albums[id]?.mediaIds ?? []), ...share.items.mediaIds])
    .filter((id) => index.media[id] && !included.has(id));
  if (loose.length !== manifest.loose.length) return null;
  loose.forEach((id, k) => out.push({ placeId: index.visits[index.media[id]!.visitId]?.placeId, shared: manifest.loose[k]!.place }));
  return out;
}

const LEVEL_RANK: LocationDisclosure[] = ['hidden', 'country', 'region', 'city', 'district', 'exact'];
const PRECISION_RANK: DatePrecision[] = ['year', 'month', 'day', 'minute'];
const PRECISION_TEXT: Record<DatePrecision, string> = { year: '年份', month: '月', day: '哪一天', minute: '几点几分' };

function finest(dates: (FuzzyDate | undefined)[]): DatePrecision | undefined {
  let best = -1;
  for (const d of dates) if (d) best = Math.max(best, PRECISION_RANK.indexOf(precisionOf(d)));
  return best < 0 ? undefined : PRECISION_RANK[best];
}

const timeDates = (t?: FuzzyTime) => [t?.start, t?.end];

function names(list: string[]): string {
  const shown = list.slice(0, 3).map((n) => `「${n}」`).join('');
  return list.length > 3 ? `${shown}等 ${list.length} 处` : shown;
}

export interface ShareReport {
  /** 这份分享没有带出的东西，每条一句。 */
  leftOut: string[];
  /** 需要多看一眼的：带出了精确位置、放在公开首页。 */
  cautions: string[];
}

/** 视频在打包时只清掉定位、拍摄时间这些信息，画面和声音还是原来那份文件。 */
export const VIDEO_LEFT_OUT = '没有视频里的定位和拍摄时间：视频不会重新压，带出去的是原视频，只清掉了这些信息。';

/** 对比库里的原始记录和生成出来的分享包，说清楚哪些没有带出去、哪些要多看一眼。 */
export function shareReport(index: AtlasIndex, share: Share, plan: SharePlan): ShareReport {
  const { manifest } = plan;
  const leftOut: string[] = [];
  const cautions: string[] = [];
  const stories = unique(share.items.experienceIds).map((id) => index.experiences[id]).filter((e) => !!e);
  const storyVisits = stories.flatMap((e) => visitsOfSharedStory(index, e.id));
  const sharedVisits = manifest.experiences.flatMap((e) => e.visits);
  const sharedMedia = [...sharedVisits.flatMap((v) => v.media), ...manifest.loose.map((l) => l.media)];
  const sourceMedia: Media[] = [
    ...storyVisits.flatMap((v) => mediaOfSharedVisit(index, v)),
    ...unique([...share.items.albumIds.flatMap((id) => index.albums[id]?.mediaIds ?? []), ...share.items.mediaIds])
      .map((id) => index.media[id])
      .filter((m): m is Media => !!m),
  ];

  // 地点
  const aligned = alignPlaces(index, share, manifest);
  const sharedPlaces = [...sharedVisits.map((v) => v.place), ...manifest.loose.map((l) => l.place)].filter(
    (p): p is SharedPlace => !!p && p.level !== 'hidden',
  );
  const sourcePlaced = aligned ? aligned.filter((x) => x.placeId && index.places[x.placeId]) : [];
  if (sourcePlaced.length || sharedPlaces.length) {
    if (!sharedPlaces.length) leftOut.push('没有任何地点和坐标。');
    else {
      const top = sharedPlaces.reduce((a, p) => Math.max(a, LEVEL_RANK.indexOf(p.level)), 0);
      const level = LEVEL_RANK[top]!;
      if (level === 'exact') {
        const exact = new Set(sharedPlaces.filter((p) => p.level === 'exact').map((p) => `${p.point?.lat},${p.point?.lng}`));
        cautions.push(`有 ${exact.size} 个地方会带出精确位置，访客能看到具体在哪里。`);
      } else {
        leftOut.push(`没有精确坐标：地点最细只写到${LOCATION_TEXT[level].replace(/^(只写|写到)/, '')}，地图上只画一片范围。`);
      }
      const withheld = unique(
        sourcePlaced.filter((x) => !x.shared || x.shared.level === 'hidden').map((x) => index.places[x.placeId!]!.name),
      );
      if (withheld.length) leftOut.push(`没有写出${names(withheld)}在哪：这些地方设成了隐去位置，或者这次选了不写。`);
      if (!sharedPlaces.some((p) => p.name)) leftOut.push('没有你们给地方起的名字，只写行政区。');
    }
  }

  // 时间
  const sourceTime = finest([
    ...stories.flatMap((e) => timeDates(experienceTime(index, e))),
    ...storyVisits.flatMap((v) => timeDates(visitTime(index, v))),
    ...sourceMedia.map((m) => m.takenAt),
  ]);
  const sharedTime = finest([
    ...manifest.experiences.flatMap((e) => [...timeDates(e.time), ...e.visits.flatMap((v) => timeDates(v.time))]),
    ...sharedMedia.map((m) => m.takenAt),
  ]);
  if (sourceTime && !sharedTime) leftOut.push('没有时间。');
  else if (sourceTime && sharedTime && PRECISION_RANK.indexOf(sharedTime) < PRECISION_RANK.indexOf(sourceTime)) {
    leftOut.push(`时间最细只写到${PRECISION_TEXT[sharedTime]}。`);
  }

  // 两个人写的字
  const sourceWords =
    stories.some((e) => e.title.trim() || voicesOf(index, { kind: 'experience', id: e.id }).length) ||
    storyVisits.some((v) => v.title || v.note || voicesOf(index, { kind: 'visit', id: v.id }).length);
  // 标题带没带出：包里的标题和库里的一样（且不是空的）才算带出了。
  const sharedWords =
    manifest.experiences.some((e) => e.voices.some((x) => x.text.trim())) ||
    sharedVisits.some((v) => v.title || v.note) ||
    manifest.experiences.some((e, i) => !!stories[i]?.title.trim() && e.title === stories[i]!.title);
  if (sourceWords && !sharedWords) leftOut.push('没有你们写的话和标题。');

  if (sourceMedia.some((m) => m.caption?.trim()) && !sharedMedia.some((m) => m.caption)) leftOut.push('没有照片说明。');

  // 重要时刻只存在加密库里，分享包里没有这个字段
  const moments = stories.filter((e) => e.moment);
  if (moments.length && manifest.experiences.every((e) => !('moment' in e))) {
    leftOut.push(moments.some((e) => e.moment?.label?.trim()) ? '没有重要时刻和它们的名字。' : '没有你们标的重要时刻。');
  }

  // 照片：打包时重新压过，文件里的拍摄信息不会跟着出去。视频不重新压，带出去的是清掉定位和时间以后的原视频。
  if (sharedMedia.length) {
    const images = sharedMedia.filter((m) => m.kind === 'image');
    if (images.length) leftOut.push('没有照片里的定位、相机型号和文件名：每张都会重新压一遍再加密。');
    if (sharedMedia.some((m) => m.kind === 'video')) leftOut.push(VIDEO_LEFT_OUT);
    // 只看照片的原图。导入视频时「原件」和播放用的是同一份，不算原始照片文件。
    const originals = new Set(sourceMedia.flatMap((m) => (
      m.kind === 'image' && m.variants.orig && m.variants.orig.id !== m.variants.view.id ? [m.variants.orig.id] : []
    )));
    if (originals.size && !plan.blobs.some((b) => originals.has(b.source.id))) leftOut.push('没有原始照片文件。');
    if (images.length && images.every((m) => m.view === m.thumb)) leftOut.push('没有清晰的大图，照片只带小图。');
  }

  if (!manifest.from?.trim()) leftOut.push('没有署你们的名字。');
  if (share.audience === 'home') cautions.push('会放在公开首页，任何打开网站的人都能看到。');
  return { leftOut, cautions };
}

/* ───────────── 列表上的说法 ───────────── */

export type ShareState = 'active' | 'expired' | 'revoked' | 'unbuilt';

export function shareState(share: Share, now: string): ShareState {
  if (share.revokedAt) return 'revoked';
  if (share.expiresAt && compareIso(share.expiresAt, now) <= 0) return 'expired';
  if (!share.builtAt) return 'unbuilt';
  return 'active';
}

/** 分享了什么：「3 段回忆」「相册「旅行」」「12 张照片」，几样都有时用顿号连起来。 */
export function shareScope(index: AtlasIndex, items: ShareItems): string {
  const parts: string[] = [];
  const stories = unique(items.experienceIds).filter((id) => index.experiences[id]);
  if (stories.length === 1) parts.push(`「${index.experiences[stories[0]!]!.title.trim() || '没有名字的回忆'}」`);
  else if (stories.length) parts.push(`${stories.length} 段回忆`);
  for (const id of unique(items.albumIds)) if (index.albums[id]) parts.push(`相册「${index.albums[id]!.title}」`);
  const media = unique(items.mediaIds).filter((id) => index.media[id]).length;
  if (media) parts.push(`${media} 张照片`);
  return parts.join('、');
}

/** 带着出处说：「在「湖边」的 3 段回忆」「2023 年的 5 段回忆」；出处对不上时退回 shareScope。 */
export function selectionText(index: AtlasIndex, items: ShareItems, origin?: PreselectOrigin): string {
  const n = unique(items.experienceIds).filter((id) => index.experiences[id]).length;
  const onlyStories = !items.albumIds.length && !items.mediaIds.length;
  if (origin?.kind === 'place' && onlyStories && index.places[origin.placeId]) {
    const same = experiencesAtPlace(index, origin.placeId);
    if (same.length === n && same.every((id) => items.experienceIds.includes(id))) {
      return `在「${index.places[origin.placeId]!.name}」的 ${n} 段回忆`;
    }
  }
  if (origin?.kind === 'review' && onlyStories) {
    const same = experiencesOfReview(index, origin.year);
    if (same.length === n && same.every((id) => items.experienceIds.includes(id))) return `${origin.year} 年的 ${n} 段回忆`;
  }
  return shareScope(index, items);
}

/** 隐私范围的一句话：「地点只写城市，时间写到哪一天，带了你们写的话」。 */
export function privacySummary(options: Share['options']): string {
  const parts = [
    options.location === 'hidden' ? '不写地点' : `地点${LOCATION_TEXT[options.location].replace(/^精确位置$/, '写到精确位置')}`,
    options.date === 'hidden' ? '不写时间' : `时间${DATE_TEXT[options.date]}`,
  ];
  if (options.includeText) parts.push('带了你们写的话');
  if (options.includeCaptions) parts.push('带了照片说明');
  if (options.showPlaceNames) parts.push('带了地方的名字');
  return parts.join('，');
}

/** 列表上的封面：第一段回忆的封面，或者相册、单张照片的第一张。 */
export function shareCover(index: AtlasIndex, share: Share): Media | undefined {
  for (const id of share.items.experienceIds) {
    const cover = index.experiences[id] && coverOf(index, id);
    if (cover) return cover;
  }
  const first = [...share.items.albumIds.flatMap((id) => index.albums[id]?.mediaIds ?? []), ...share.items.mediaIds]
    .map((id) => index.media[id])
    .find((m) => !!m);
  return first;
}
