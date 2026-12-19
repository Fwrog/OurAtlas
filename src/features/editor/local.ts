/**
 * 只记在这台设备上的小事（关掉的提示、待整理里「先放着」的条目），不进库、不同步。
 * 存的只有 id 和开关，没有任何内容。localStorage 不可用（无痕模式）时当作没记过。
 */
const scope = 'ouratlas:' + (typeof location === 'undefined' ? '/' : new URL('.', location.href).pathname);

export function readLocal<T>(name: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`${scope}:${name}`);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function writeLocal(name: string, value: unknown): void {
  try {
    if (value === undefined) localStorage.removeItem(`${scope}:${name}`);
    else localStorage.setItem(`${scope}:${name}`, JSON.stringify(value));
  } catch {
    // 记不住就算了：下次再提示一次。
  }
}

/** iPhone、iPad（iPadOS 默认报成 Mac，但有触屏）。 */
export function isIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}
