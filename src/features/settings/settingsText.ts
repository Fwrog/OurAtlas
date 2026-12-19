/**
 * 设置页的白话与校验：瓦片地址、仓库占用的说法、墨水色、导出文件名、公开首页上的日子。
 * 纯函数，测试直接调用。
 */
import type { LocalDay } from '@/model/stories';
import type { FuzzyDate, PersonId } from '@/model/types';
import { isReadableInk } from '@/ui';

export type TileUrlCheck = { ok: true; url: string; warning?: string } | { ok: false; error: string };

const SECRET_PARAM = /[?&](?:key|apikey|api_key|token|access_token|tk)=/i;

/**
 * 自定义地图瓦片地址。不用 URL.canParse：iOS 16 等旧 Safari 没有它，保存时会直接抛错、毫无反应。
 */
export function checkTileUrl(raw: string): TileUrlCheck {
  const url = raw.trim();
  if (!url) return { ok: false, error: '先填上地图瓦片的地址。' };
  if (url.includes('{s}')) return { ok: false, error: '地址里不能有 {s}，换成其中一个子域名，比如 a。' };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, error: '这个地址读不出来。检查一下开头是不是 https://，中间有没有多余的空格。' };
  }
  if (parsed.protocol !== 'https:') return { ok: false, error: '只能用 https:// 开头的地址，网页才能加载它。' };
  if (!['{z}', '{x}', '{y}'].every((part) => url.includes(part))) {
    return { ok: false, error: '地址里要有 {z}、{x}、{y} 三处占位，地图才知道每一块从哪里取。' };
  }
  return SECRET_PARAM.test(url)
    ? { ok: true, url, warning: '地址里带着密钥。它会以明文存在这台设备的浏览器里，用这台设备的人都看得到。' }
    : { ok: true, url };
}

const MB = 1024 * 1024;
const GB = 1024 * MB;
/** GitHub 建议一个仓库最好不超过 1 GB。 */
export const REPO_SOFT_LIMIT = GB;

function trimmed(n: number): string {
  return n.toFixed(1).replace(/\.0$/, '');
}

/** 「约 120 MB」「约 1.2 GB」「不到 1 MB」。 */
export function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < MB) return '不到 1 MB';
  if (bytes < GB) return `约 ${bytes < 10 * MB ? trimmed(bytes / MB) : Math.round(bytes / MB)} MB`;
  return `约 ${trimmed(bytes / GB)} GB`;
}

/** 占用之后的一句话：离 GitHub 建议的上限还有多远、快到了怎么办。 */
export function usageNote(bytes: number): string {
  if (bytes < REPO_SOFT_LIMIT * 0.8) return 'GitHub 建议一个仓库最好不超过 1 GB，现在还宽裕。';
  if (bytes < REPO_SOFT_LIMIT) {
    return '快到 GitHub 建议的 1 GB 了。之后导入的照片可以不留原件（在「这台设备」里关掉），能省下不少地方。';
  }
  return '已经超过 GitHub 建议的 1 GB。仓库还能用，但同步和发布会变慢。之后导入的照片可以不留原件（在「这台设备」里关掉）。';
}

export interface InkChoice {
  name: string;
  hex: string;
}

/** 两个人可以选的墨水：都写在卡纸白上读得清（≥ 4.5:1），不用酒红，酒红留给邮戳。 */
export const INK_CHOICES: readonly InkChoice[] = [
  { name: '蓝黑', hex: '#284a72' },
  { name: '乌贼墨', hex: '#6b4430' },
  { name: '墨绿', hex: '#2f5d50' },
  { name: '黛紫', hex: '#54406e' },
  { name: '青灰', hex: '#3e5662' },
  { name: '松烟', hex: '#333b47' },
].filter((ink) => isReadableInk(ink.hex));

/** 两个人默认的墨水（与 tokens 的 --person-a / --person-b 一致）。选回默认时不存颜色。 */
export const DEFAULT_INK: Record<PersonId, string> = { a: '#284a72', b: '#6b4430' };

/** 现在用的是哪支墨水：没设过、或设的颜色读不清时都是默认的那支。 */
export function inkOf(id: PersonId, color: string | undefined): string {
  const hex = color?.toLowerCase();
  return hex && isReadableInk(hex) ? hex : DEFAULT_INK[id];
}

/** 选了一支墨水后要存的值：选回默认就清空。 */
export function inkToStore(id: PersonId, hex: string): string | undefined {
  return hex.toLowerCase() === DEFAULT_INK[id] ? undefined : hex.toLowerCase();
}

/** 导出的文件名，带上本机日历上的今天。 */
export function archiveFileName(today: LocalDay): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `OurAtlas-回忆册-${today.year}-${pad(today.month)}-${pad(today.day)}.zip`;
}

/**
 * 公开首页上印的「在一起的日子」：只取到日（不带几点几分），只知道年或年月的保持原样，不补全。
 * 「大约」「我们自己的说法」不公开。
 */
export function publicSince(since: FuzzyDate | undefined): string | undefined {
  const value = since?.value.slice(0, 10);
  return value && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(value) ? value : undefined;
}
