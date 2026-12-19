/** 颜色工具：只处理 #rrggbb，用于校验两个人自己设的墨色在纸上读不读得清。 */

function channels(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance([r, g, b]: [number, number, number]): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG 2.x 对比度；任一颜色写法不对时返回 0。 */
export function contrastRatio(a: string, b: string): number {
  const ca = channels(a);
  const cb = channels(b);
  if (!ca || !cb) return 0;
  const [hi, lo] = [luminance(ca), luminance(cb)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** 卡纸白（--card）。两个人写的字都印在它上面。 */
export const CARD_HEX = '#fcfaf5';

/** 这支墨水写在卡纸白上能不能当正文读（≥ 4.5:1）。 */
export function isReadableInk(hex: string): boolean {
  return contrastRatio(hex, CARD_HEX) >= 4.5;
}
