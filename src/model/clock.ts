/**
 * 「记录是什么时候写下的」用的时钟。
 *
 * ops 里所有时间戳都从这里取，测试可以换成假的时钟。
 * 这里的时间只表示记录被写下/修改的时刻，与「事情发生在什么时候」（FuzzyDate）无关。
 */
import type { ISODateTime } from './types';

let override: (() => ISODateTime) | null = null;

/** 当前时刻，完整的 ISO-8601 UTC 时间戳（毫秒精度）。 */
export function nowIso(): ISODateTime {
  return override ? override() : new Date().toISOString();
}

/** 仅供测试：传入函数则由它提供「现在」，传 null 恢复真实时钟。 */
export function setClockForTests(fn: (() => ISODateTime) | null): void {
  override = fn;
}

/** 把时间戳换算成毫秒；无法解析时返回 NaN。 */
export function isoMs(iso: ISODateTime | undefined): number {
  return iso ? Date.parse(iso) : NaN;
}

/**
 * 比较两个时间戳的先后（按实际时刻比较，不受写法差异影响）。
 * 无法解析的时间戳视为最早。
 */
export function compareIso(a: ISODateTime | undefined, b: ISODateTime | undefined): number {
  const ma = isoMs(a);
  const mb = isoMs(b);
  const va = Number.isNaN(ma) ? -Infinity : ma;
  const vb = Number.isNaN(mb) ? -Infinity : mb;
  return va < vb ? -1 : va > vb ? 1 : 0;
}

/** 两个时间戳里较晚的那个；都缺省时返回 undefined。 */
export function maxIso(a: ISODateTime | undefined, b: ISODateTime | undefined): ISODateTime | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  return compareIso(a, b) >= 0 ? a : b;
}

/** 某个时间戳之后 1 毫秒。 */
export function justAfter(iso: ISODateTime): ISODateTime {
  const ms = isoMs(iso);
  return Number.isNaN(ms) ? iso : new Date(ms + 1).toISOString();
}

/**
 * 给一条记录盖新的 updatedAt，保证比旧值晚：
 * 设备时钟回拨（now <= 旧值）时取「旧值 + 1 毫秒」，否则「后写为准」会把刚做的修改判成旧的。
 */
export function nextStamp(previous: ISODateTime | undefined, now: ISODateTime = nowIso()): ISODateTime {
  if (previous === undefined) return now;
  const prevMs = isoMs(previous);
  if (Number.isNaN(prevMs)) return now;
  const nowMs = isoMs(now);
  if (!Number.isNaN(nowMs) && nowMs > prevMs) return now;
  return new Date(prevMs + 1).toISOString();
}
