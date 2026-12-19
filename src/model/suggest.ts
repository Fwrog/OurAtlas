/**
 * 「先放照片，再识别」的建议：把一批照片切成几段到访草稿、给照片找可能的地方、
 * 从文件名里读日期、给草稿一个占位标题。
 *
 * 全部是纯函数，在浏览器里算，不联网。这里给出的只是建议，要两个人点一下才由调用方写进库：
 *  - 不按上传时间或文件修改时间猜拍摄时间；
 *  - 没有定位的照片只会得到「可能是这个地方」，不会得到坐标；
 *  - 照片的先后不等于走过的路线，这里不生成路线。
 */
import {
  compareFuzzyDate,
  compareFuzzyTime,
  formatFuzzyDate,
  formatFuzzyTime,
  fuzzyDateFromParts,
  fuzzyDateParts,
  intervalOf,
  storyDay,
  timeFromMedia,
} from './fuzzyDate';
import { distanceM, isValidGeoPoint, medianPoint, precisionRadiusM } from './geo';
import { recentPlaces } from './stories';
import type { AreaLabel, AtlasIndex, FuzzyDate, FuzzyTime, GeoPoint, GeoPrecision, ID, Place } from './types';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** 相邻两张照片相隔超过这么多小时，就算两个时刻。 */
export const GROUP_GAP_HOURS = 6;
/** 相邻两张有定位的照片相距超过这么多米，就算两个地方。 */
export const GROUP_SPLIT_DISTANCE_M = 2_000;
/** 照片落在一个地方的精度范围乘以这个倍数之内，就问「是这里吗」。 */
export const NEARBY_RADIUS_FACTOR = 1.5;
/** 再精确的地方也给 150 米的余量：手机定位本身就会飘。 */
export const NEARBY_MIN_RADIUS_M = 150;
/** 没有定位的照片，参考前后这么多小时内有地点的照片。 */
export const NEIGHBOR_WINDOW_HOURS = 36;
/** 名字相似度低于这个值就不当作候选。 */
const NAME_MATCH_MIN = 0.4;
/** 没有更好的候选时，给几个最近去过的地方。 */
const RECENT_FALLBACK = 3;

/* ───────────────────────────── 切分到访草稿 ───────────────────────────── */

export interface IngestDraftItem {
  takenAt?: FuzzyDate;
  geo?: GeoPoint;
}

export interface IngestGroup {
  /** 在输入数组里的下标，按时间先后。 */
  indices: number[];
  /** 由组内照片的时间推出，保留各自的精度；整组都没有时间时缺省。 */
  time?: FuzzyTime;
  /** 组内定位的中位点；没有任何定位时缺省。 */
  center?: GeoPoint;
}

export interface GroupOptions {
  gapHours?: number;
  distanceM?: number;
}

/**
 * 把一批照片切成几段到访草稿，按时间排序，没有时间的一组放在最后。
 *
 * 精确到分钟的照片按时间排好后逐张看，遇到下面任一情况就另起一段：
 *  - 属于不同的一天（凌晨 4 点前算前一天）；
 *  - 和上一张相隔超过 gapHours（默认 6 小时）；
 *  - 和这一段里上一张有定位的照片相距超过 distanceM（默认 2 公里）。
 * 只精确到日的照片按日归组：那天恰好只有一段时，并进那一段，否则自成一段。
 * 只记得月份或年份的，同月（同年）的放在一起。没有时间的照片放在一起成为最后一组，不按上传顺序拆分，也不猜。
 */
export function groupIngested(items: readonly IngestDraftItem[], opts?: GroupOptions): IngestGroup[] {
  const gapMs = (opts?.gapHours ?? GROUP_GAP_HOURS) * HOUR_MS;
  const maxDist = opts?.distanceM ?? GROUP_SPLIT_DISTANCE_M;

  type Fine = { i: number; ms: number; day: string; geo?: GeoPoint };
  const fine: Fine[] = [];
  const dayOnly = new Map<string, number[]>();
  const coarse = new Map<string, number[]>();
  const undated: number[] = [];
  items.forEach((item, i) => {
    const d = item?.takenAt;
    const p = fuzzyDateParts(d);
    if (!d || !p) undated.push(i);
    else if (p.hour !== undefined) {
      const f: Fine = { i, ms: intervalOf(d)[0], day: storyDay(d) ?? d.value.slice(0, 10) };
      if (isValidGeoPoint(item.geo)) f.geo = item.geo;
      fine.push(f);
    } else if (p.day !== undefined) push(dayOnly, d.value.slice(0, 10), i);
    else push(coarse, `${d.value}|${p.month === undefined ? (d.season ?? '') : ''}`, i);
  });

  fine.sort((a, b) => a.ms - b.ms || a.i - b.i);
  const runs: { day: string; indices: number[] }[] = [];
  let cur: { day: string; indices: number[]; lastMs: number; lastGeo?: GeoPoint } | undefined;
  for (const f of fine) {
    const split =
      !cur ||
      f.day !== cur.day ||
      f.ms - cur.lastMs > gapMs ||
      (!!f.geo && !!cur.lastGeo && distanceM(f.geo, cur.lastGeo) > maxDist);
    if (split) {
      cur = { day: f.day, indices: [], lastMs: f.ms };
      runs.push(cur);
    }
    cur!.indices.push(f.i);
    cur!.lastMs = f.ms;
    if (f.geo) cur!.lastGeo = f.geo;
  }

  const groups: number[][] = runs.map((r) => r.indices);
  for (const [day, indices] of dayOnly) {
    const same = runs.filter((r) => r.day === day);
    if (same.length === 1) same[0]!.indices.push(...indices);
    else groups.push(indices);
  }
  groups.push(...coarse.values());

  const built = groups.map((indices) => buildGroup(items, indices));
  built.sort((a, b) => compareFuzzyTime(a.time, b.time) || a.indices[0]! - b.indices[0]!);
  if (undated.length) built.push(buildGroup(items, undated));
  return built;
}

function push<K>(map: Map<K, number[]>, key: K, i: number): void {
  const list = map.get(key);
  if (list) list.push(i);
  else map.set(key, [i]);
}

function buildGroup(items: readonly IngestDraftItem[], indices: number[]): IngestGroup {
  const sorted = [...indices].sort((a, b) => compareFuzzyDate(items[a]?.takenAt, items[b]?.takenAt) || a - b);
  const group: IngestGroup = { indices: sorted };
  const dates = sorted.map((i) => items[i]?.takenAt).filter((d): d is FuzzyDate => !!fuzzyDateParts(d));
  const time = timeFromMedia(dates);
  if (time) group.time = time;
  const center = medianPoint(sorted.map((i) => items[i]?.geo));
  if (center) group.center = center;
  return group;
}

/* ───────────────────────────── 可能的地方 ───────────────────────────── */

export type PlaceSuggestionReason = 'nearby' | 'name' | 'recent';

export interface PlaceSuggestion {
  place: Place;
  /** nearby = 照片的位置落在这个地方的范围里；name = 名字相近；recent = 最近去过（没有更好的候选时）。 */
  reason: PlaceSuggestionReason;
  /** 与给定位置的距离（米），只在 nearby 时有。 */
  distanceM?: number;
}

/** 一个点落在这个精度的地方「附近」的半径（米）。 */
export function placeMatchRadiusM(precision: GeoPrecision): number {
  return Math.max(precisionRadiusM(precision) * NEARBY_RADIUS_FACTOR, NEARBY_MIN_RADIUS_M);
}

/** 统一全角半角与大小写，去掉空白、标点和符号。 */
function foldName(text: string): string {
  return text
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

function bigrams(chars: string[]): Set<string> {
  if (chars.length < 2) return new Set(chars);
  const out = new Set<string>();
  for (let i = 0; i < chars.length - 1; i++) out.add(chars[i]! + chars[i + 1]!);
  return out;
}

/**
 * 两个称呼有多像（0–1），对中文友好：先去掉空格标点、统一全半角，
 * 相同为 1；一个包含另一个（较短的至少两个字）为 0.6–1；否则是相邻两字组合的 Jaccard 相似度。
 */
export function nameSimilarity(a: string, b: string): number {
  const x = foldName(a ?? '');
  const y = foldName(b ?? '');
  if (!x || !y) return 0;
  if (x === y) return 1;
  const cx = [...x];
  const cy = [...y];
  const [short, long] = cx.length <= cy.length ? [x, y] : [y, x];
  const shortLen = Math.min(cx.length, cy.length);
  const longLen = Math.max(cx.length, cy.length);
  if (shortLen >= 2 && long.includes(short)) return 0.6 + (0.4 * shortLen) / longLen;
  const bx = bigrams(cx);
  const by = bigrams(cy);
  let both = 0;
  for (const g of bx) if (by.has(g)) both++;
  return both / (bx.size + by.size - both);
}

/** 落在照片位置附近的地方：范围小的在前（长椅、公园、城市），同样大小的近的在前。 */
function nearbyCandidates(index: AtlasIndex, point: GeoPoint): { place: Place; radius: number; dist: number }[] {
  const hits: { place: Place; radius: number; dist: number }[] = [];
  for (const place of Object.values(index.places)) {
    const geo = place.geo;
    if (!geo || !isValidGeoPoint(geo.point)) continue;
    const radius = placeMatchRadiusM(geo.precision);
    const dist = distanceM(point, geo.point);
    if (dist <= radius) hits.push({ place, radius, dist });
  }
  return hits.sort(
    (a, b) => a.radius - b.radius || a.dist - b.dist || a.place.name.localeCompare(b.place.name, 'zh-Hans-CN'),
  );
}

/**
 * 给一张照片、一段草稿或一次输入找可能的地方，最多 limit 个（默认 5），不重复。
 * 有文字时名字相近的排在前面，其次是照片位置附近的；两样都没有结果时，给最近去过的两三个地方。
 */
export function suggestPlaces(
  index: AtlasIndex,
  query: { point?: GeoPoint; text?: string; limit?: number },
): PlaceSuggestion[] {
  const limit = Math.max(1, Math.trunc(query.limit ?? 5));
  const out: PlaceSuggestion[] = [];
  const seen = new Set<ID>();
  const add = (s: PlaceSuggestion): void => {
    if (out.length >= limit || seen.has(s.place.id)) return;
    seen.add(s.place.id);
    out.push(s);
  };

  const text = query.text?.trim() ?? '';
  if (foldName(text)) {
    const scored: { place: Place; score: number }[] = [];
    for (const place of Object.values(index.places)) {
      const score = Math.max(
        ...[place.name, place.officialName, ...(place.aliases ?? [])].map((n) => (n ? nameSimilarity(text, n) : 0)),
      );
      if (score >= NAME_MATCH_MIN) scored.push({ place, score });
    }
    scored
      .sort((a, b) => b.score - a.score || a.place.name.localeCompare(b.place.name, 'zh-Hans-CN'))
      .forEach(({ place }) => add({ place, reason: 'name' }));
  }

  if (isValidGeoPoint(query.point)) {
    for (const hit of nearbyCandidates(index, query.point)) {
      add({ place: hit.place, reason: 'nearby', distanceM: Math.round(hit.dist) });
    }
  }

  if (!out.length) {
    for (const r of recentPlaces(index, Math.min(RECENT_FALLBACK, limit))) add({ place: r.place, reason: 'recent' });
  }
  return out;
}

export interface NeighborItem {
  takenAt?: FuzzyDate;
  geo?: GeoPoint;
  /** 这张照片已经选定的地方（同一批里刚确认过的）。 */
  placeId?: ID;
}

export interface NeighborGuess {
  place: Place;
  /** 与最近那张参考照片相隔多少分钟。 */
  gapMinutes: number;
  /** 参考照片来自同一批（batch）还是库里（library）。 */
  from: 'batch' | 'library';
  /** likely = 前后 3 小时内、时间都是确切的；否则 maybe。界面用「很可能」「也许」，不显示百分比。 */
  confidence: 'likely' | 'maybe';
}

const LIKELY_GAP_MINUTES = 180;
const MAX_NEIGHBOR_GUESSES = 3;

/** 精确到分钟的时间对应的毫秒数；精度不够或写法无效时 undefined。 */
function minuteMs(d: FuzzyDate | undefined): number | undefined {
  const p = fuzzyDateParts(d);
  return p && p.hour !== undefined ? intervalOf(d!)[0] : undefined;
}

/**
 * 没有定位、但时间精确到分钟的照片：在同一批和库里前后 36 小时内找有地点（或定位能对上某个地方）的照片，
 * 给出可能的地方，离得近的在前，最多 3 个。只是建议，要人点一下才归进去，绝不推算出坐标。
 */
export function guessPlaceFromNeighbors(
  index: AtlasIndex,
  takenAt: FuzzyDate | undefined,
  batch?: readonly NeighborItem[],
): NeighborGuess[] {
  const t = minuteMs(takenAt);
  if (t === undefined) return [];
  const window = NEIGHBOR_WINDOW_HOURS * HOUR_MS;
  const placeAt = (geo: GeoPoint | undefined): Place | undefined =>
    isValidGeoPoint(geo) ? nearbyCandidates(index, geo)[0]?.place : undefined;

  const hits: { place: Place; gap: number; from: NeighborGuess['from']; approx: boolean }[] = [];
  const consider = (
    d: FuzzyDate | undefined,
    from: NeighborGuess['from'],
    resolve: () => Place | undefined,
  ): void => {
    const ms = minuteMs(d);
    if (ms === undefined) return;
    const gap = Math.abs(ms - t);
    if (gap > window) return;
    const place = resolve();
    if (place) hits.push({ place, gap, from, approx: !!d?.approx });
  };

  for (const item of batch ?? []) {
    consider(item?.takenAt, 'batch', () =>
      item.placeId !== undefined && index.places[item.placeId] ? index.places[item.placeId] : placeAt(item.geo),
    );
  }
  for (const media of Object.values(index.media)) {
    consider(media.takenAt, 'library', () => {
      const placeId = index.visits[media.visitId]?.placeId;
      return (placeId !== undefined ? index.places[placeId] : undefined) ?? placeAt(media.originalGeo);
    });
  }

  hits.sort((a, b) => a.gap - b.gap || (a.from === b.from ? 0 : a.from === 'batch' ? -1 : 1));
  const out: NeighborGuess[] = [];
  const seen = new Set<ID>();
  for (const hit of hits) {
    if (seen.has(hit.place.id)) continue;
    seen.add(hit.place.id);
    const gapMinutes = Math.round(hit.gap / 60_000);
    const sure = gapMinutes <= LIKELY_GAP_MINUTES && !takenAt?.approx && !hit.approx;
    out.push({ place: hit.place, gapMinutes, from: hit.from, confidence: sure ? 'likely' : 'maybe' });
    if (out.length >= MAX_NEIGHBOR_GUESSES) break;
  }
  return out;
}

/* ───────────────────────────── 从文件名读日期 ───────────────────────────── */

export interface FileNameDate {
  /** 一律带 approx：文件名不是拍摄记录。 */
  date: FuzzyDate;
  /**
   * camera = 相机或系统按拍摄（截屏）时刻命名，精确到分钟；
   * saved = 聊天软件保存或导出时命名，记的是保存时间而不是拍摄时间，只到日，
   * 只能作为要人点一下才采纳的弱建议，绝不能自动写成拍摄时间。
   */
  kind: 'camera' | 'saved';
}

/** 合理的年份范围：早于数码相机、晚于本世纪的数字多半不是日期。 */
const MIN_YEAR = 1990;
const MAX_YEAR = 2100;

const SAVED_DATETIME: RegExp[] = [
  // 微信图片_20210520183012、微信图片_20261212000959_123_456、QQ图片20210520183012
  /^(?:微信图片|微信视频|QQ图片|QQ视频|QQ录屏|TIM图片)[_\s-]?(\d{4})(\d{2})(\d{2})(?:\d{2}\d{2}\d{2})?(?!\d)/i,
  // WhatsApp：IMG-20210520-WA0001、VID-20210520-WA0001
  /^(?:IMG|VID|AUD|PTT|STK|DOC)-(\d{4})(\d{2})(\d{2})-WA\d+/i,
  // WhatsApp Image 2021-05-20 at 18.30.12
  /^WhatsApp (?:Image|Video) (\d{4})-(\d{2})-(\d{2})/i,
  // signal-2021-05-20-183012
  /^signal-(\d{4})-(\d{2})-(\d{2})/i,
  // Telegram 导出：photo_2021-05-20_18-30-12
  /^(?:photo|video)_(\d{4})-(\d{2})-(\d{2})_\d{2}-\d{2}-\d{2}/i,
];

/** 微信等导出、下载时用的 13 位毫秒时间戳：mmexport1621506612345、wx_camera_1621506612345、1621506612345。 */
const SAVED_EPOCH = /^(?:mmexport|wx_camera_|microMsg\.)?(1\d{12})(?!\d)/i;

const CAMERA_PREFIX =
  '(?:IMG|VID|PXL|MVIMG|PANO|BURST\\d*|DJI|Screenshot|Screen ?Shot|Screen ?Recording|Screenrecorder|ScreenRecord|屏幕截图|屏幕录制|截屏|录屏|Photo|Video|Movie)?';
const CAMERA_DATETIME: RegExp[] = [
  // IMG_20210520_183012、VID_20210520_183012、PXL_20210520_183012345、IMG20210520183012、20210520_183012
  new RegExp(`^${CAMERA_PREFIX}[_\\s-]*(\\d{4})(\\d{2})(\\d{2})[_\\s-]?(\\d{2})(\\d{2})(\\d{2})(?:\\d{1,3})?(?!\\d)`, 'i'),
  // Screenshot_2021-05-20-18-30-12、2021-05-20 18.30.12、Screen Shot 2021-05-20 at 18.30.12、屏幕截图 2021-05-20 183012
  new RegExp(
    `^${CAMERA_PREFIX}[_\\s-]*(\\d{4})-(\\d{2})-(\\d{2})(?:[_\\sT-]|\\s+at\\s+)(\\d{2})[-_.:]?(\\d{2})[-_.:]?(\\d{2})(?!\\d)`,
    'i',
  ),
];

function validDate(y: number, mo: number, d: number, hh?: number, mm?: number): FuzzyDate | null {
  if (y < MIN_YEAR || y > MAX_YEAR) return null;
  try {
    return { ...fuzzyDateFromParts(y, mo, d, hh, mm), approx: true };
  } catch {
    return null;
  }
}

/**
 * 从文件名读日期（路径部分会被去掉）：
 *  - 相机、系统截屏的命名 → 精确到分钟、标「大约」，kind = 'camera'；
 *  - 聊天软件保存或导出的命名（微信图片_…、mmexport…）→ 只到日、标「大约」，kind = 'saved'；
 *  - 其他命名，或数字凑不成真实的日期 → null。
 * 毫秒时间戳按 utcOffsetMinutes 换成当地日期，缺省用本机在那个时刻的时区。
 */
export function parseFileNameDate(name: string, opts?: { utcOffsetMinutes?: number }): FileNameDate | null {
  if (typeof name !== 'string') return null;
  const base = name.normalize('NFKC').split(/[\\/]/).pop()?.trim() ?? '';
  if (!base) return null;

  for (const re of SAVED_DATETIME) {
    const m = re.exec(base);
    if (!m) continue;
    const date = validDate(Number(m[1]), Number(m[2]), Number(m[3]));
    return date ? { date, kind: 'saved' } : null;
  }
  const epoch = SAVED_EPOCH.exec(base);
  if (epoch) {
    const ms = Number(epoch[1]);
    const offset = opts?.utcOffsetMinutes ?? -new Date(ms).getTimezoneOffset();
    const local = new Date(ms + offset * 60_000);
    const date = validDate(local.getUTCFullYear(), local.getUTCMonth() + 1, local.getUTCDate());
    return date ? { date, kind: 'saved' } : null;
  }
  for (const re of CAMERA_DATETIME) {
    const m = re.exec(base);
    if (!m) continue;
    const [y, mo, d, hh, mm, ss] = m.slice(1, 7).map(Number) as [number, number, number, number, number, number];
    if (ss > 59) return null;
    const date = validDate(y, mo, d, hh, mm);
    return date ? { date, kind: 'camera' } : null;
  }
  return null;
}

/* ───────────────────────────── 占位标题 ───────────────────────────── */

export interface TitleHintInput {
  time?: FuzzyTime;
  /** 草稿里的地方（已有的地方，或刚起的称呼、反查到的城市），按记录顺序。 */
  places?: readonly { name?: string; area?: AreaLabel }[];
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;
const COUNT_WORDS = ['', '一', '两', '三', '四', '五', '六', '七', '八', '九', '十'] as const;

/** 一天里的时段；凌晨 4 点前算前一天的「深夜」。 */
function periodOf(hour: number): string {
  if (hour < 4) return '深夜';
  if (hour < 8) return '清晨';
  if (hour < 11) return '上午';
  if (hour < 13) return '中午';
  if (hour < 17) return '下午';
  if (hour < 19) return '傍晚';
  return '晚上';
}

function weekdayOf(day: string): number {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d);
  return t.getUTCDay();
}

function dayIndex(day: string): number {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d);
  t.setUTCHours(0, 0, 0, 0);
  return Math.round(t.getTime() / DAY_MS);
}

/** 时间这一半：{ relative: 有地点时用的说法（周六傍晚、三天）, absolute: 没有地点时用的说法（具体日期） }。 */
function timeParts(time: FuzzyTime | undefined): { relative: string; absolute: string } | null {
  const start = fuzzyDateParts(time?.start) ? time!.start : undefined;
  const end = fuzzyDateParts(time?.end) ? time!.end : undefined;
  if (!start && !end) return null;
  const whole = formatFuzzyTime(time);
  const first = start ?? end!;
  const startDay = storyDay(first);
  // 只到月或年，或标了「大约」（星期几可能就是错的）：照原样写日期。
  if (!start || !startDay || first.approx || end?.approx) return { relative: whole, absolute: whole };
  const endDay = end ? storyDay(end) : undefined;
  // 终点只记得月份或年份：说不清跨了几天，照原样写。
  if (end && !endDay) return { relative: whole, absolute: whole };
  if (endDay && endDay !== startDay) {
    const lo = Math.min(dayIndex(startDay), dayIndex(endDay));
    const hi = Math.max(dayIndex(startDay), dayIndex(endDay));
    const days = hi - lo + 1;
    const range = formatFuzzyTime({ start: { value: startDay }, end: { value: endDay } });
    const firstWeekday = weekdayOf(lo === dayIndex(startDay) ? startDay : endDay);
    const weekend = days <= 3 && (firstWeekday === 5 || firstWeekday === 6) && (firstWeekday + days - 1) % 7 === 0;
    const count = days <= 10 ? `${COUNT_WORDS[days]}天` : `${days} 天`;
    return { relative: weekend ? '一个周末' : count, absolute: range };
  }
  const p = fuzzyDateParts(start)!;
  const weekday = WEEKDAYS[weekdayOf(startDay)];
  const relative = p.hour !== undefined ? `${weekday}${periodOf(p.hour)}` : weekday;
  return { relative, absolute: formatFuzzyDate({ value: startDay }) };
}

/** 地点这一半：一个地方用它的称呼；几个地方同在一座城市就写城市；否则最多写两个。 */
function placePart(places: TitleHintInput['places']): string {
  const named = (places ?? [])
    .map((p) => ({ name: p?.name?.trim() ?? '', city: p?.area?.city?.trim() ?? '' }))
    .filter((p) => p.name || p.city);
  if (!named.length) return '';
  if (named.length === 1) return named[0]!.name || named[0]!.city;
  const labels: string[] = [];
  for (const p of named) {
    const label = p.city || p.name;
    if (!labels.includes(label)) labels.push(label);
  }
  if (labels.length === 1) return labels[0]!;
  if (labels.length === 2) return `${labels[0]}和${labels[1]}`;
  return `${labels[0]}、${labels[1]}等地`;
}

/**
 * 给草稿一个只用于占位显示的标题提示，例如「周六傍晚，杭州」「三天，厦门」「一个周末，第一次躲雨的屋檐」
 * 「2021 年 5 月 20 日」。只知道地点时就是地点；什么都不知道时返回空串。
 * 不要把它自动写进 Experience.title：里面可能有两个人私下的称呼，而标题会随分享带出去。
 */
export function titleHint(input: TitleHintInput): string {
  const time = timeParts(input?.time);
  const place = placePart(input?.places);
  if (time && place) return `${time.relative}，${place}`;
  if (time) return time.absolute;
  return place;
}
