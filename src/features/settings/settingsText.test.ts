import { afterEach, describe, expect, it } from 'vitest';
import { isReadableInk } from '@/ui';
import {
  DEFAULT_INK,
  INK_CHOICES,
  archiveFileName,
  checkTileUrl,
  formatSize,
  inkOf,
  inkToStore,
  publicSince,
  usageNote,
} from './settingsText';

describe('自定义瓦片地址', () => {
  const canParse = Object.getOwnPropertyDescriptor(URL, 'canParse');
  afterEach(() => {
    if (canParse) Object.defineProperty(URL, 'canParse', canParse);
  });

  it('旧 Safari 没有 URL.canParse 时照样能校验', () => {
    // iOS 16 的 Safari：URL.canParse 不存在。
    Reflect.deleteProperty(URL, 'canParse');
    expect('canParse' in URL).toBe(false);
    expect(checkTileUrl(' https://tiles.example.com/{z}/{x}/{y}.png ')).toEqual({ ok: true, url: 'https://tiles.example.com/{z}/{x}/{y}.png' });
    expect(checkTileUrl('不是地址')).toMatchObject({ ok: false });
  });

  it('只收 https，要有 {z}{x}{y}，不认 {s}', () => {
    expect(checkTileUrl('')).toEqual({ ok: false, error: '先填上地图瓦片的地址。' });
    expect(checkTileUrl('http://tiles.example.com/{z}/{x}/{y}.png')).toMatchObject({ ok: false, error: expect.stringContaining('https://') });
    expect(checkTileUrl('https://tiles.example.com/{z}/{x}.png')).toMatchObject({ ok: false, error: expect.stringContaining('{y}') });
    expect(checkTileUrl('https://{s}.tile.example.com/{z}/{x}/{y}.png')).toMatchObject({ ok: false, error: expect.stringContaining('{s}') });
    expect(checkTileUrl('https://exa mple.com/{z}/{x}/{y}')).toMatchObject({ ok: false });
  });

  it('地址里带密钥时提醒，但不拦着', () => {
    const check = checkTileUrl('https://api.example.com/{z}/{x}/{y}.png?key=abc');
    expect(check.ok).toBe(true);
    expect(check.ok && check.warning).toContain('密钥');
  });
});

describe('仓库占用的说法', () => {
  it('写成「约 120 MB」这样的大概数', () => {
    expect(formatSize(0)).toBe('不到 1 MB');
    expect(formatSize(3.46 * 1024 * 1024)).toBe('约 3.5 MB');
    expect(formatSize(120.4 * 1024 * 1024)).toBe('约 120 MB');
    expect(formatSize(1.24 * 1024 ** 3)).toBe('约 1.2 GB');
    expect(formatSize(2 * 1024 ** 3)).toBe('约 2 GB');
  });

  it('离 GitHub 建议的 1 GB 越近，提醒越具体', () => {
    expect(usageNote(100 * 1024 * 1024)).toContain('宽裕');
    expect(usageNote(900 * 1024 * 1024)).toContain('快到');
    expect(usageNote(1.5 * 1024 ** 3)).toContain('已经超过');
  });
});

describe('墨水', () => {
  it('可选的墨水都在卡纸白上读得清，选回默认就不存颜色', () => {
    expect(INK_CHOICES.length).toBeGreaterThan(3);
    expect(INK_CHOICES.every((ink) => isReadableInk(ink.hex))).toBe(true);
    expect(inkToStore('a', DEFAULT_INK.a)).toBeUndefined();
    expect(inkToStore('b', DEFAULT_INK.a)).toBe(DEFAULT_INK.a);
    expect(inkOf('b', undefined)).toBe(DEFAULT_INK.b);
    // 读不清的颜色（以前存进去的浅黄）按默认处理。
    expect(inkOf('a', '#f5e9a0')).toBe(DEFAULT_INK.a);
  });
});

describe('其他', () => {
  it('导出的文件名带上本机的今天', () => {
    expect(archiveFileName({ year: 2026, month: 3, day: 7 })).toBe('OurAtlas-回忆册-2026-03-07.zip');
  });

  it('公开的在一起的日子只到记得的那一级，不带时刻', () => {
    expect(publicSince({ value: '2019-05-20T18:30' })).toBe('2019-05-20');
    expect(publicSince({ value: '2019-05' })).toBe('2019-05');
    expect(publicSince({ value: '2019', season: 'summer' })).toBe('2019');
    expect(publicSince(undefined)).toBeUndefined();
  });
});
