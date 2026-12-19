/**
 * 设计变量的对比度护栏：解析 src/styles/tokens.css，逐对校验文字与背景的 WCAG 2.x 对比度。
 * 正文 ≥ 4.5:1；图形与控件边界 ≥ 3:1。改色时先在这里改组合，再改 tokens.css。
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('../styles/tokens.css', import.meta.url)), 'utf8');

/** 只取第一个 :root 块（媒体查询里的覆盖只改字号与尺寸，不改颜色）。 */
function rootDeclarations(source: string): Map<string, string> {
  const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const start = withoutComments.indexOf(':root');
  const open = withoutComments.indexOf('{', start);
  let depth = 0;
  let end = open;
  for (let i = open; i < withoutComments.length; i++) {
    if (withoutComments[i] === '{') depth++;
    else if (withoutComments[i] === '}' && --depth === 0) {
      end = i;
      break;
    }
  }
  const body = withoutComments.slice(open + 1, end);
  const out = new Map<string, string>();
  // 值里可能有括号里的分号（data URI 没有，但稳妥起见按括号深度切分）。
  let depthParen = 0;
  let current = '';
  for (const ch of body) {
    if (ch === '(') depthParen++;
    if (ch === ')') depthParen--;
    if (ch === ';' && depthParen === 0) {
      const m = /^\s*(--[\w-]+)\s*:\s*([\s\S]*)$/.exec(current);
      if (m) out.set(m[1]!, m[2]!.trim());
      current = '';
    } else current += ch;
  }
  return out;
}

const vars = rootDeclarations(css);

function resolve(name: string, seen = new Set<string>()): string {
  if (seen.has(name)) throw new Error(`变量循环引用：${name}`);
  seen.add(name);
  const raw = vars.get(name);
  if (raw === undefined) throw new Error(`tokens.css 里没有 ${name}`);
  const ref = /^var\((--[\w-]+)\)$/.exec(raw);
  return ref ? resolve(ref[1]!, seen) : raw;
}

type RGBA = [number, number, number, number];

function parseColor(value: string): RGBA {
  const v = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]{6})$/.exec(v);
  if (hex) {
    const n = parseInt(hex[1]!, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const rgb = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)(?:\s*\/\s*([\d.]+))?\s*\)$/.exec(v);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])];
  throw new Error(`读不懂的颜色：${value}`);
}

function color(token: string): RGBA {
  return token.startsWith('#') ? parseColor(token) : parseColor(resolve(token));
}

/** 半透明的前景先叠到背景上再算。 */
function over(fg: RGBA, bg: RGBA): RGBA {
  const a = fg[3];
  return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
}

function luminance([r, g, b]: RGBA): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(fgToken: string, bgToken: string): number {
  const bg = color(bgToken);
  const fg = over(color(fgToken), bg);
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** [前景, 背景] —— 正文（≥ 4.5:1） */
const TEXT: [string, string][] = [
  ['--ink', '--card'],
  ['--ink', '--rice'],
  ['--ink', '--sea'],
  ['--ink', '--rice-deep'],
  ['--ink', '--wine-wash'],
  ['--ink-soft', '--card'],
  ['--ink-soft', '--rice'],
  ['--ink-soft', '--sea'],
  ['--ink-soft', '--rice-deep'],
  ['--ink-soft', '--wine-wash'],
  ['--ink-faint', '--card'],
  ['--ink-faint', '--rice'],
  ['--blue', '--card'],
  ['--blue', '--rice'],
  ['--blue', '--sea'],
  ['--blue', '--rice-deep'],
  ['--wine', '--card'],
  ['--wine', '--rice'],
  ['--wine', '--sea'],
  ['--wine', '--rice-deep'],
  ['--wine', '--wine-wash'],
  ['--on-wine', '--wine'],
  ['--on-wine', '--wine-press'],
  ['--on-blue', '--blue'],
  ['--card', '--ink'],
  ['--person-a', '--card'],
  ['--person-a', '--rice'],
  ['--person-a', '--wine-wash'],
  ['--person-b', '--card'],
  ['--person-b', '--rice'],
  ['--person-b', '--wine-wash'],
  ['--darkroom-text', '--darkroom'],
  ['--darkroom-soft', '--darkroom'],
  ['--wine-on-dark', '--darkroom'],
  ['--focus-on-dark', '--darkroom'],
  ['--wine-approx-on-dark', '--darkroom'],
  ['--danger', '--card'],
  ['--danger', '--rice'],
  ['--danger', '--danger-wash'],
  ['--card', '--danger'],
  ['--success', '--card'],
  // 旧名：现有页面靠它们排字
  ['--text', '--surface'],
  ['--text-secondary', '--surface-page'],
  ['--text-tertiary', '--surface'],
  ['--text-tertiary', '--surface-page'],
  ['--text-link', '--surface'],
  ['--text-on-stamp', '--stamp'],
  ['--text-on-stamp', '--stamp-hover'],
  ['--text-on-stamp', '--stamp-active'],
  ['--wish-ink', '--surface'],
  ['--stamp', '--stamp-soft'],
];

/** [前景, 背景] —— 图形、控件边界、焦点环（≥ 3:1） */
const GRAPHIC: [string, string][] = [
  ['--blue-line', '--card'],
  ['--blue-line', '--rice'],
  ['--blue-line', '--sea'],
  ['--blue-line', '--rice-deep'],
  ['--blue-line', '--wine-wash'],
  ['--blue-line', '--darkroom'],
  ['--wine-approx', '--card'],
  ['--wine-approx', '--rice'],
  ['--wine-approx', '--sea'],
  ['--wine-approx', '--wine-wash'],
  ['--focus', '--card'],
  ['--focus', '--rice'],
  ['--focus', '--sea'],
  ['--focus-on-dark', '--darkroom'],
  ['--wine', '--sea'],
  ['--border-control', '--surface'],
  ['--border-control', '--surface-page'],
];

/** 文档里写明「禁止」的组合：确认它们确实不达标，免得说明与事实不符。 */
const FORBIDDEN_TEXT: [string, string][] = [
  ['--ink-faint', '--sea'],
  ['--ink-faint', '--rice-deep'],
  ['--ink-faint', '--wine-wash'],
  ['--wine', '--darkroom'],
];

describe('tokens.css 的对比度', () => {
  it.each(TEXT)('正文 %s 在 %s 上 ≥ 4.5:1', (fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(GRAPHIC)('图形 %s 在 %s 上 ≥ 3:1', (fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(3);
  });

  it.each(FORBIDDEN_TEXT)('%s 在 %s 上不达标，文档里禁止这样用', (fg, bg) => {
    expect(contrast(fg, bg)).toBeLessThan(4.5);
  });

  it('两支墨水靠色相区分：亮度比接近 1，所以界面必须同时用署名与段首笔画', () => {
    expect(contrast('--person-a', '--person-b')).toBeLessThan(1.5);
  });

  it('旧名都还在，并且指向新色板', () => {
    for (const legacy of ['--paper-sea', '--paper-land', '--stamp', '--mist', '--wish', '--text', '--surface']) {
      expect(() => resolve(legacy)).not.toThrow();
    }
    expect(resolve('--paper-land')).toBe(resolve('--card'));
    expect(resolve('--stamp')).toBe(resolve('--wine'));
    expect(resolve('--surface-page')).toBe(resolve('--rice'));
  });

  it('动效时长都写进了变量', () => {
    for (const name of ['--dur-press', '--dur-fade', '--dur-slide', '--dur-turn', '--dur-stamp']) {
      expect(resolve(name)).toMatch(/^\d+ms$/);
    }
    for (const name of ['--ease-paper', '--ease-turn', '--ease-stamp']) {
      expect(resolve(name)).toMatch(/^cubic-bezier\(/);
    }
  });
});
