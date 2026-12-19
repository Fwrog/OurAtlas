/**
 * 文件加解密。
 *
 * 密文格式： "OA1"(3 字节) + 版本 0x01 + 12 字节随机 IV + AES-256-GCM 密文与 16 字节标签。
 * 每个文件加密时绑定一段附加数据（AAD，传入字符串的 UTF-8），例如 "index"、"blob:<blobId>"。
 * 解密时 AAD 必须一致，所以把一个文件的密文换到另一个位置是解不开的。
 *
 * IV 每次随机生成。96 位随机 IV 在同一把密钥下加密 2^32 次以内是安全的，
 * 一个两人相册的文件数离这个上限非常远。
 */
import { b64urlDecode, b64urlEncode, concatBytes, fromUtf8, toBytes, utf8, type Bytes } from './encoding.ts';
import { DecryptError } from './errors.ts';
import { randomBytes } from './random.ts';

const MAGIC = [0x4f, 0x41, 0x31] as const; // "OA1"
const VERSION = 0x01;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + 1 + IV_BYTES;
const KEY_BYTES = 32;

/** 密文比明文多出的字节数（文件头 + IV + 认证标签）。 */
export const CIPHER_OVERHEAD = HEADER_BYTES + TAG_BYTES;

const subtle = (): SubtleCrypto => globalThis.crypto.subtle;

/** 加密一段字节。`aad` 说明这段密文是什么（例如 "blob:<id>"），解密时必须给出同样的值。 */
export async function encryptBytes(key: CryptoKey, plain: Uint8Array, aad: string): Promise<Bytes> {
  const iv = randomBytes(IV_BYTES);
  const sealed = await subtle().encrypt(
    { name: 'AES-GCM', iv, additionalData: utf8(aad), tagLength: TAG_BYTES * 8 },
    key,
    toBytes(plain),
  );
  const out = new Uint8Array(HEADER_BYTES + sealed.byteLength);
  out.set(MAGIC, 0);
  out[MAGIC.length] = VERSION;
  out.set(iv, MAGIC.length + 1);
  out.set(new Uint8Array(sealed), HEADER_BYTES);
  return out;
}

/** 写入与发布前识别误放的明文；只有成功解密才验证了完整性。 */
export function assertCipherHeader(data: Uint8Array): void {
  if (data.byteLength < HEADER_BYTES + TAG_BYTES) throw new DecryptError('format');
  for (let i = 0; i < MAGIC.length; i++) {
    if (data[i] !== MAGIC[i]) throw new DecryptError('format');
  }
  if (data[MAGIC.length] !== VERSION) {
    throw new DecryptError('format', '这个文件是用更新的格式加密的。刷新页面，用最新版的 OurAtlas 再试');
  }
}

/** 密钥不对、AAD 不一致或密文被改动抛 DecryptError('auth')。 */
export async function decryptBytes(key: CryptoKey, data: Uint8Array, aad: string): Promise<Bytes> {
  assertCipherHeader(data);
  const iv = toBytes(data.subarray(MAGIC.length + 1, HEADER_BYTES));
  const sealed = toBytes(data.subarray(HEADER_BYTES));
  let plain: ArrayBuffer;
  try {
    plain = await subtle().decrypt(
      { name: 'AES-GCM', iv, additionalData: utf8(aad), tagLength: TAG_BYTES * 8 },
      key,
      sealed,
    );
  } catch {
    // WebCrypto 对认证失败只给一个笼统的 OperationError，这里统一成可辨认的错误。
    throw new DecryptError('auth');
  }
  return new Uint8Array(plain);
}

/* ───────────────────────────── gzip ───────────────────────────── */

async function pump(
  input: Uint8Array,
  stream: { readonly readable: ReadableStream<Uint8Array>; readonly writable: WritableStream<BufferSource> },
): Promise<Bytes> {
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  // 一边写一边读：只写不读会被背压卡住。
  const writing = (async () => {
    await writer.write(toBytes(input));
    await writer.close();
  })();
  // 数据损坏时读写两头都会报错；先挂一个空处理，免得写的那头成为「未处理的拒绝」。
  writing.catch(() => undefined);

  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  await writing;
  return concatBytes(...chunks);
}

/** gzip 压缩（CompressionStream，现代浏览器与 Node 18+ 都有）。 */
export function gzip(bytes: Uint8Array): Promise<Bytes> {
  return pump(bytes, new CompressionStream('gzip'));
}

/** gzip 解压。数据不是合法的 gzip 时抛错。 */
export function gunzip(bytes: Uint8Array): Promise<Bytes> {
  return pump(bytes, new DecompressionStream('gzip'));
}

/** JSON → gzip → 加密。用于索引和分享包的清单。 */
export async function encryptJson(key: CryptoKey, value: unknown, aad: string): Promise<Bytes> {
  const text = JSON.stringify(value);
  if (text === undefined) throw new TypeError('这个值不能保存成 JSON');
  return encryptBytes(key, await gzip(utf8(text)), aad);
}

/**
 * 解密 → gunzip → JSON。
 * 解密本身失败时抛 DecryptError('format' | 'auth')；
 * 解开了但不是压缩过的 JSON 时抛 DecryptError('payload')。
 */
export async function decryptJson<T>(key: CryptoKey, data: Uint8Array, aad: string): Promise<T> {
  const packed = await decryptBytes(key, data, aad);
  try {
    return JSON.parse(fromUtf8(await gunzip(packed))) as T;
  } catch {
    throw new DecryptError('payload');
  }
}

/* ───────────────────────────── 分享密钥 ───────────────────────────── */

/**
 * 生成一把分享密钥：32 个随机字节的 base64url（43 个字符）。
 * 它与主密钥没有任何关系，只出现在分享链接的 # 片段和加密库内的 Share 记录里。
 */
export function generateShareKey(): string {
  const raw = randomBytes(KEY_BYTES);
  const text = b64urlEncode(raw);
  raw.fill(0);
  return text;
}

/** 把分享密钥文本变成可用的 AES-GCM 密钥（不可导出）。文本不合法时抛 DecryptError('key')。 */
export async function importShareKey(b64url: string): Promise<CryptoKey> {
  let raw: Bytes;
  try {
    raw = b64urlDecode(b64url);
  } catch {
    throw new DecryptError('key');
  }
  if (raw.byteLength !== KEY_BYTES) {
    raw.fill(0);
    throw new DecryptError('key');
  }
  try {
    return await subtle().importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  } finally {
    raw.fill(0);
  }
}
