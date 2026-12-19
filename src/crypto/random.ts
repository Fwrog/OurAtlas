import { b64urlEncode, hexEncode, type Bytes } from './encoding.ts';

/** getRandomValues 单次最多填充 65536 字节。 */
const MAX_PER_CALL = 65536;

/** 取 n 个密码学安全的随机字节。 */
export function randomBytes(n: number): Bytes {
  if (!Number.isInteger(n) || n < 0) throw new RangeError('随机字节数必须是非负整数');
  const out = new Uint8Array(n);
  for (let offset = 0; offset < n; offset += MAX_PER_CALL) {
    globalThis.crypto.getRandomValues(out.subarray(offset, Math.min(n, offset + MAX_PER_CALL)));
  }
  return out;
}

/** 随机十六进制串。默认 16 字节 → 32 位十六进制，用作 blob id。 */
export function randomHex(bytes = 16): string {
  return hexEncode(randomBytes(bytes));
}

/** 记录 id：16 个随机字节（128 位）的 base64url，共 22 个字符。 */
export function randomId(): string {
  return b64urlEncode(randomBytes(16));
}

/**
 * 在 [0, n) 里均匀地取一个整数。
 * 用拒绝采样：取一个 32 位随机数，落在「不能被 n 整除的尾巴」里就丢掉重取，
 * 这样每个结果的概率严格相等（直接取模会让小的数略微更常出现）。
 */
export function randomIndex(n: number): number {
  if (!Number.isInteger(n) || n < 1 || n > 0x1_0000_0000) {
    throw new RangeError('范围必须是 1 到 2^32 之间的整数');
  }
  const limit = 0x1_0000_0000 - (0x1_0000_0000 % n);
  const box = new Uint32Array(1);
  for (;;) {
    globalThis.crypto.getRandomValues(box);
    const x = box[0]!;
    if (x < limit) return x % n;
  }
}
