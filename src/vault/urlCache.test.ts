import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { UrlCache } from './urlCache';

let created = 0;
const revoked: string[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  created = 0;
  revoked.length = 0;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:' + ++created);
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(url => { revoked.push(url); });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const big = () => new Blob([new Uint8Array(2048)]);
const small = () => new Blob([new Uint8Array(16)]);

it('大图只留最近用过的几个，挤出去的过一会儿才收回，期间再要拿回同一个 URL', () => {
  const cache = new UrlCache({ smallBytes: 1024, smallLimit: 3, largeLimit: 2, revokeDelayMs: 30_000 });
  const a = cache.put('a', big());
  const b = cache.put('b', big());
  expect(cache.put('a', big())).toBe(a);
  expect(created).toBe(2);
  cache.get('a');
  const c = cache.put('c', big());
  // b 最久没用，被挤出，但还没收回。
  expect(cache.size).toEqual({ small: 0, large: 2, retiring: 1 });
  expect(revoked).toEqual([]);
  vi.advanceTimersByTime(29_000);
  expect(cache.get('b')).toBe(b);
  // 拿回 b 又把 a 挤了出去。
  expect(cache.size).toEqual({ small: 0, large: 2, retiring: 1 });
  vi.advanceTimersByTime(30_000);
  expect(revoked).toEqual([a]);
  expect(cache.get('a')).toBeUndefined();
  // 收回之后再要，是一个新的、可用的 URL。
  const again = cache.put('a', big());
  expect(again).not.toBe(a);
  expect([cache.get('b'), cache.get('c')].sort()).toEqual([b, c].sort());
});

it('缩略图和大图分开计数；待收回的太多时提前收回最早的；锁定时全部立即收回', () => {
  const cache = new UrlCache({ smallBytes: 1024, smallLimit: 3, largeLimit: 1, revokeDelayMs: 30_000 });
  const thumbs = ['t1', 't2', 't3'].map(id => cache.put(id, small()));
  const views = ['v1', 'v2', 'v3', 'v4'].map(id => cache.put(id, big()));
  expect(cache.size).toEqual({ small: 3, large: 1, retiring: 1 });
  // v1、v2 先后被挤出；待收回的大图超过上限 1，最早的 v1 不等 30 秒就收回。
  expect(revoked).toEqual([views[0], views[1]]);
  expect(cache.get('t1')).toBe(thumbs[0]);
  cache.clear();
  expect(revoked.sort()).toEqual([...thumbs, ...views].sort());
  expect(cache.size).toEqual({ small: 0, large: 0, retiring: 0 });
  vi.advanceTimersByTime(60_000);
  expect(revoked.length).toBe(7);
});
