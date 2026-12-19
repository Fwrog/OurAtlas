/**
 * 口令页与初次设置里不依赖界面的那部分：解锁后去哪里、这台设备上次是谁、
 * 「在一起的日子」怎么交给 createVault、仓库地址怎么读。
 */
import type { FuzzyDate, PersonId } from '@/model/types';

/** Gate 自己的几个地址：解锁或建好以后不再停在这里。 */
const ACCESS_PATHS = new Set(['/', '/unlock', '/setup']);

/**
 * 解锁成功后去哪里：从口令页、设置页来的去地图；从某个深链接跳来解锁的，回到那个深链接（带上查询参数）。
 * 页面跳转时一律带 state.from = 'unlock'，外壳据此播一次到达动画。
 */
export function arrivalTarget(pathname: string, search = ''): string {
  if (!pathname || ACCESS_PATHS.has(pathname)) return '/atlas';
  return pathname + (search && search !== '?' ? (search.startsWith('?') ? search : `?${search}`) : '');
}

export function isAccessPath(pathname: string): boolean {
  return pathname === '/unlock' || pathname === '/setup';
}

/* ───────────── 这台设备上次是谁 ───────────── */

type Store = Pick<Storage, 'getItem' | 'setItem'>;

// 只记 a 或 b，不记名字：名字在加密库里，明文里不留。
function personKey(): string {
  const scope = typeof location === 'undefined' ? '/' : new URL('.', location.href).pathname;
  return `ouratlas:${scope}:last-person`;
}

export function localStore(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readLastPerson(storage: Store | null): PersonId | undefined {
  try {
    const value = storage?.getItem(personKey());
    return value === 'a' || value === 'b' ? value : undefined;
  } catch {
    return undefined;
  }
}

export function writeLastPerson(storage: Store | null, person: PersonId): void {
  try {
    storage?.setItem(personKey(), person);
  } catch {
    // 记不住只是下次要再点一下名字。
  }
}

/* ───────────── 在一起的日子 ───────────── */

const SEASON_WORD = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' } as const;

/**
 * createVault 收的是一段文字（由 parseFuzzyDate 读），这里把邮编格填出的日期写回去：
 * 精度原样保留，季节和「大约」一并带上。设置页不收「我们自己的说法」，所以不写 note。
 */
export function sinceText(date: FuzzyDate | undefined): string | undefined {
  if (!date?.value) return undefined;
  const parts = [date.value];
  if (date.season && /^\d{4}$/.test(date.value)) parts.push(SEASON_WORD[date.season]);
  if (date.approx) parts.push('大约');
  return parts.join(' ');
}

/* ───────────── 仓库 ───────────── */

export interface RepoRef {
  owner: string;
  repo: string;
}

const NAME = /^[A-Za-z0-9_.-]+$/;

/** 读「owner/repo」或 GitHub 上的仓库网址（含 .git、/tree/… 都可以）。读不懂返回 null。 */
export function parseRepoInput(text: string): RepoRef | null {
  let s = text.trim();
  if (!s) return null;
  s = s.replace(/^git@github\.com:/i, '').replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '');
  const [owner, rawRepo] = s.split(/[/#?]/).filter(Boolean);
  const repo = rawRepo?.replace(/\.git$/i, '');
  if (!owner || !repo || !NAME.test(owner) || !NAME.test(repo)) return null;
  return { owner, repo };
}

/**
 * 从网站地址猜仓库：GitHub Pages 的 <owner>.github.io/<repo>/ 或 <owner>.github.io（仓库名就是域名）。
 * 自定义域名猜不出来，返回 null。
 */
export function inferRepo(url: string): RepoRef | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  const match = /^([a-z0-9-]+)\.github\.io$/.exec(host);
  if (!match?.[1]) return null;
  const first = parsed.pathname.split('/').filter(Boolean)[0];
  const repo = first && NAME.test(first) && !/\.html?$/i.test(first) ? first : host;
  return { owner: match[1], repo };
}

/* ───────────── 解锁失败怎么说 ───────────── */

/**
 * 口令不对时说清楚怎么办：检查输入；忘了就请另一个人解锁后在设置里帮着换一个（setPassphraseFor）。
 * names 是公开的称呼（可能没有），who 是这次点选的人。其他错误原样给出（已经是人话）。
 */
export function unlockErrorText(error: unknown, names?: readonly [string, string], who?: PersonId): string {
  const e = error as { name?: string; message?: string } | undefined;
  if (e?.name === 'WrongPassphraseError') {
    const other = names && who ? names[who === 'a' ? 1 : 0] : '另一个人';
    return `口令不对。看看大小写、空格和输入法，再写一次。忘了的话，请${other}解锁后在设置里帮你换一个新口令。`;
  }
  return e?.message?.trim() || '没能打开回忆册。检查网络后再试一次。';
}
