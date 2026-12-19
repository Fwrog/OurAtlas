/**
 * 字节与文本之间的编码。全部自己实现，不依赖 Buffer / atob / btoa，
 * 浏览器与 Node 行为一致，几百 MB 的数组也不会因为参数展开而栈溢出。
 */

/**
 * 背后一定是普通 ArrayBuffer 的字节数组。
 * 新版 TypeScript 里 Uint8Array 默认是 Uint8Array<ArrayBufferLike>（可能背靠 SharedArrayBuffer），
 * 而 WebCrypto、Blob 等接口只接受背靠 ArrayBuffer 的视图。本模块返回的字节一律是这个类型。
 */
export type Bytes = Uint8Array<ArrayBuffer>;

/**
 * 把任意 Uint8Array 变成可以交给 WebCrypto / Blob 的字节数组。
 * 已经背靠 ArrayBuffer 的原样返回（不复制，大文件不翻倍占内存）；
 * 背靠 SharedArrayBuffer 或来自别的 realm 的，复制一份。
 */
export function toBytes(data: Uint8Array): Bytes {
  if (data.buffer instanceof ArrayBuffer) return data as Bytes;
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  return copy;
}

/** 依次拼接若干段字节，返回新数组。 */
export function concatBytes(...parts: readonly Uint8Array[]): Bytes {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

/* ───────────────────────────── UTF-8 ───────────────────────────── */

const encoder = new TextEncoder();
// fatal：遇到不合法的 UTF-8 直接报错，而不是悄悄换成 U+FFFD；ignoreBOM：不吞掉开头的 BOM，保证往返一致。
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** 字符串 → UTF-8 字节。 */
export function utf8(text: string): Bytes {
  return toBytes(encoder.encode(text));
}

/** UTF-8 字节 → 字符串。字节不是合法的 UTF-8 时抛 TypeError。 */
export function fromUtf8(bytes: Uint8Array): string {
  return decoder.decode(toBytes(bytes));
}

/* ───────────────────────────── base64 ───────────────────────────── */

const STD_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const PAD = 0x3d; // '='
const INVALID = 0xff;
const SKIP = 0xfe;

function encodeTable(alphabet: string): Uint8Array {
  const table = new Uint8Array(64);
  for (let i = 0; i < 64; i++) table[i] = alphabet.charCodeAt(i);
  return table;
}

function decodeTable(alphabet: string, skipWhitespace: boolean): Uint8Array {
  const table = new Uint8Array(128).fill(INVALID);
  for (let i = 0; i < 64; i++) table[alphabet.charCodeAt(i)] = i;
  if (skipWhitespace) {
    for (const code of [0x09, 0x0a, 0x0c, 0x0d, 0x20]) table[code] = SKIP;
  }
  return table;
}

const STD_ENC = encodeTable(STD_ALPHABET);
const URL_ENC = encodeTable(URL_ALPHABET);
// 标准 base64 常带换行（例如 GitHub API 返回的内容每 60 个字符一行），解码时跳过空白。
const STD_DEC = decodeTable(STD_ALPHABET, true);
// base64url 出现在链接和 id 里，不应含空白，严格处理。
const URL_DEC = decodeTable(URL_ALPHABET, false);

// 先把结果写成 ASCII 字节，再一次性解码成字符串：比逐字符拼接快得多，也没有参数个数上限的问题。
const asciiDecoder = new TextDecoder('utf-8');

function encode(bytes: Uint8Array, table: Uint8Array, pad: boolean): string {
  const n = bytes.byteLength;
  const full = Math.floor(n / 3);
  const rest = n - full * 3;
  const outLen = pad ? Math.ceil(n / 3) * 4 : full * 4 + (rest === 0 ? 0 : rest + 1);
  const out = new Uint8Array(outLen);
  let i = 0;
  let o = 0;
  for (let k = 0; k < full; k++) {
    const x = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    i += 3;
    out[o++] = table[x >>> 18]!;
    out[o++] = table[(x >>> 12) & 63]!;
    out[o++] = table[(x >>> 6) & 63]!;
    out[o++] = table[x & 63]!;
  }
  if (rest === 1) {
    const x = bytes[i]!;
    out[o++] = table[x >>> 2]!;
    out[o++] = table[(x << 4) & 63]!;
    if (pad) {
      out[o++] = PAD;
      out[o++] = PAD;
    }
  } else if (rest === 2) {
    const x = (bytes[i]! << 8) | bytes[i + 1]!;
    out[o++] = table[x >>> 10]!;
    out[o++] = table[(x >>> 4) & 63]!;
    out[o++] = table[(x << 2) & 63]!;
    if (pad) out[o++] = PAD;
  }
  return asciiDecoder.decode(out);
}

function decode(text: string, table: Uint8Array, what: string): Bytes {
  const bad = (): Error => new Error(`这不是有效的 ${what} 文本`);
  const len = text.length;
  // 输出最多 3/4 个输入长度；实际长度以写入的字节数为准。
  const out = new Uint8Array(Math.floor((len * 3) / 4) + 3);
  let o = 0;
  let acc = 0;
  let bits = 0;
  let symbols = 0;
  let pads = 0;
  for (let i = 0; i < len; i++) {
    const code = text.charCodeAt(i);
    if (code === PAD) {
      pads++;
      continue;
    }
    const v = code < 128 ? table[code]! : INVALID;
    if (v === SKIP) continue;
    // 填充符之后不允许再出现数据。
    if (v === INVALID || pads > 0) throw bad();
    acc = (acc << 6) | v;
    bits += 6;
    symbols++;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >>> bits) & 0xff;
      acc &= (1 << bits) - 1;
    }
  }
  const tail = symbols % 4;
  // 4 个字符一组，剩 1 个字符凑不出一个字节。
  if (tail === 1) throw bad();
  // 填充符可以省略；写了就必须写对。
  if (pads > 0 && pads !== (4 - tail) % 4) throw bad();
  return out.slice(0, o);
}

/** 字节 → 标准 base64（带 = 填充）。 */
export function b64encode(bytes: Uint8Array): string {
  return encode(bytes, STD_ENC, true);
}

/** 标准 base64 → 字节。忽略空白，填充符可省略；含有其他字符时抛错。 */
export function b64decode(text: string): Bytes {
  return decode(text, STD_DEC, 'base64');
}

/** 字节 → base64url（- 和 _，不带填充），可以直接放进链接和文件名。 */
export function b64urlEncode(bytes: Uint8Array): string {
  return encode(bytes, URL_ENC, false);
}

/** base64url → 字节。不接受空白与 + /；填充符可有可无。 */
export function b64urlDecode(text: string): Bytes {
  return decode(text, URL_DEC, 'base64url');
}

/* ───────────────────────────── 十六进制 ───────────────────────────── */

const HEX = '0123456789abcdef';

/** 字节 → 小写十六进制。 */
export function hexEncode(bytes: Uint8Array): string {
  const out = new Uint8Array(bytes.byteLength * 2);
  for (let i = 0; i < bytes.byteLength; i++) {
    const b = bytes[i]!;
    out[i * 2] = HEX.charCodeAt(b >>> 4);
    out[i * 2 + 1] = HEX.charCodeAt(b & 15);
  }
  return asciiDecoder.decode(out);
}
