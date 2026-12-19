/**
 * 拆信动画的节奏与「每次会话只播一次」的判断。
 *
 * 只有第一次点开信封才完整播放：翻到背面、封舌打开、信纸抽出。同一会话里再回到首页、
 * 已经解锁的人、要求减少动态效果的设备，都只用一次淡出直接进去。
 */

export type OpeningMode = 'full' | 'fade';

/** 时间线（毫秒），与 Envelope.module.css 里的 transition-delay 一一对应。 */
export const OPENING = {
  /** 信封上浮、翻到背面 */
  turn: 80,
  /** 封舌翻开 */
  flap: 600,
  /** 信纸抽出 */
  letter: 900,
  /** 信封退场 */
  exit: 1100,
  /** 进入口令信纸 */
  done: 1460,
} as const;

/** 淡出直接进入的时长。 */
export const FADE_MS = 180;

type Reader = Pick<Storage, 'getItem'>;
type Writer = Pick<Storage, 'setItem'>;

// 同一域名下放着几个 Pages 子路径时，各自记各自的。
function key(): string {
  const scope = typeof location === 'undefined' ? '/' : new URL('.', location.href).pathname;
  return `ouratlas:${scope}:envelope-opened`;
}

/** 本标签页的 sessionStorage；隐私模式下可能读不到，读不到就当没播过。 */
export function sessionStore(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

export function openingMode(
  storage: Reader | null,
  opts: { reducedMotion: boolean; unlocked: boolean },
): OpeningMode {
  if (opts.unlocked || opts.reducedMotion) return 'fade';
  try {
    if (storage?.getItem(key()) === '1') return 'fade';
  } catch {
    // 存储不可用时照常播一次。
  }
  return 'full';
}

export function markOpened(storage: Writer | null): void {
  try {
    storage?.setItem(key(), '1');
  } catch {
    // 记不住只意味着下次还会再播一次。
  }
}

/*
 * 「这个标签页里已经解开了库」：解开以后再回到首页，点信封直接淡出回到地图。
 * 首页不直接引入状态模块（它带着解密和同步，首屏用不到），由守门的 Gate 在它的代码载入时登记一个查询；
 * Gate 没载入过，说明这个标签页里还没解开过。查询读的是此刻的状态，锁上以后自然变回 false。
 */
let unlockedCheck: (() => boolean) | null = null;

export function registerUnlockedCheck(check: () => boolean): void {
  unlockedCheck = check;
}

export function isUnlockedNow(): boolean {
  return unlockedCheck?.() ?? false;
}
