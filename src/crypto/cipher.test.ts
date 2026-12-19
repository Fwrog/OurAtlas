import { gunzipSync, gzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  CIPHER_OVERHEAD,
  decryptBytes,
  decryptJson,
  encryptBytes,
  encryptJson,
  generateShareKey,
  gunzip,
  gzip,
  importShareKey,
} from './cipher';
import { b64urlDecode, b64urlEncode, fromUtf8, utf8 } from './encoding';
import { DecryptError } from './errors';
import { randomBytes } from './random';

async function freshKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function reasonOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(DecryptError);
    expect((err as DecryptError).name).toBe('DecryptError');
    return (err as DecryptError).reason;
  }
  throw new Error('本应解密失败');
}

describe('encryptBytes / decryptBytes', () => {
  let key: CryptoKey;
  beforeAll(async () => {
    key = await freshKey();
  });

  it('往返', async () => {
    const plain = utf8('第一次一起躲雨的屋檐');
    const sealed = await encryptBytes(key, plain, 'blob:abc');
    expect(await decryptBytes(key, sealed, 'blob:abc')).toEqual(plain);
  });

  it('文件格式： "OA1" + 0x01 + 12 字节 IV + 密文与 16 字节标签', async () => {
    const plain = randomBytes(100);
    const sealed = await encryptBytes(key, plain, 'index');
    expect(fromUtf8(sealed.subarray(0, 3))).toBe('OA1');
    expect(sealed[3]).toBe(0x01);
    expect(sealed.length).toBe(3 + 1 + 12 + 100 + 16);
    expect(CIPHER_OVERHEAD).toBe(32);
    // 密文部分不等于明文
    expect(Buffer.from(sealed.subarray(16, 116)).equals(Buffer.from(plain))).toBe(false);
  });

  it('空内容也能加密', async () => {
    const sealed = await encryptBytes(key, new Uint8Array(0), 'x');
    expect(sealed.length).toBe(CIPHER_OVERHEAD);
    expect((await decryptBytes(key, sealed, 'x')).length).toBe(0);
  });

  it('同样的内容每次加密结果不同（IV 随机）', async () => {
    const plain = utf8('same');
    const a = await encryptBytes(key, plain, 'x');
    const b = await encryptBytes(key, plain, 'x');
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
    expect(Buffer.from(a.subarray(4, 16)).equals(Buffer.from(b.subarray(4, 16)))).toBe(false);
  });

  it('AAD 不一致必须失败', async () => {
    const sealed = await encryptBytes(key, utf8('secret'), 'blob:aaaa');
    expect(await reasonOf(decryptBytes(key, sealed, 'blob:bbbb'))).toBe('auth');
    expect(await reasonOf(decryptBytes(key, sealed, ''))).toBe('auth');
    expect(await reasonOf(decryptBytes(key, sealed, 'blob:aaaa '))).toBe('auth');
  });

  it('密钥不对必须失败', async () => {
    const sealed = await encryptBytes(key, utf8('secret'), 'x');
    expect(await reasonOf(decryptBytes(await freshKey(), sealed, 'x'))).toBe('auth');
  });

  it('改动密文、标签或 IV 的任何一位都会失败', async () => {
    const sealed = await encryptBytes(key, utf8('不许调包'), 'x');
    for (const at of [4, 15, 16, sealed.length - 17, sealed.length - 16, sealed.length - 1]) {
      const tampered = sealed.slice();
      tampered[at]! ^= 0x01;
      expect(await reasonOf(decryptBytes(key, tampered, 'x'))).toBe('auth');
    }
    // 没改动的原件仍然能解开
    expect(fromUtf8(await decryptBytes(key, sealed, 'x'))).toBe('不许调包');
  });

  it('截掉或多出字节都会失败', async () => {
    const sealed = await encryptBytes(key, utf8('0123456789'), 'x');
    expect(await reasonOf(decryptBytes(key, sealed.subarray(0, sealed.length - 1), 'x'))).toBe('auth');
    const longer = new Uint8Array(sealed.length + 1);
    longer.set(sealed);
    expect(await reasonOf(decryptBytes(key, longer, 'x'))).toBe('auth');
  });

  it('文件头、版本或长度不对时报格式错误', async () => {
    const sealed = await encryptBytes(key, utf8('hello'), 'x');
    const badMagic = sealed.slice();
    badMagic[0] = 0x58;
    expect(await reasonOf(decryptBytes(key, badMagic, 'x'))).toBe('format');
    const badVersion = sealed.slice();
    badVersion[3] = 0x02;
    expect(await reasonOf(decryptBytes(key, badVersion, 'x'))).toBe('format');
    expect(await reasonOf(decryptBytes(key, sealed.subarray(0, 31), 'x'))).toBe('format');
    expect(await reasonOf(decryptBytes(key, new Uint8Array(0), 'x'))).toBe('format');
    expect(await reasonOf(decryptBytes(key, utf8('<!doctype html><html>404 not found</html>'), 'x'))).toBe('format');
  });

  it('输入可以是大缓冲区里的一段视图', async () => {
    const sealed = await encryptBytes(key, utf8('view'), 'x');
    const big = new Uint8Array(sealed.length + 20);
    big.set(sealed, 7);
    expect(fromUtf8(await decryptBytes(key, big.subarray(7, 7 + sealed.length), 'x'))).toBe('view');
    const plainView = utf8('__inner__').subarray(2, 7);
    expect(fromUtf8(await decryptBytes(key, await encryptBytes(key, plainView, 'y'), 'y'))).toBe('inner');
  });

  it('AAD 可以包含中文', async () => {
    const sealed = await encryptBytes(key, utf8('token'), 'device:客厅的电脑');
    expect(fromUtf8(await decryptBytes(key, sealed, 'device:客厅的电脑'))).toBe('token');
    expect(await reasonOf(decryptBytes(key, sealed, 'device:卧室的电脑'))).toBe('auth');
  });

  it('几 MB 的内容', async () => {
    const plain = randomBytes(4 * 1024 * 1024);
    const sealed = await encryptBytes(key, plain, 'blob:big');
    const back = await decryptBytes(key, sealed, 'blob:big');
    expect(Buffer.from(back).equals(Buffer.from(plain))).toBe(true);
  });
});

describe('gzip / gunzip', () => {
  it('往返，并与 zlib 互通', async () => {
    const plain = utf8('时空情书'.repeat(1000));
    const packed = await gzip(plain);
    expect(packed.length).toBeLessThan(plain.length / 10);
    expect(await gunzip(packed)).toEqual(plain);
    expect(new Uint8Array(gunzipSync(packed))).toEqual(plain);
    expect(await gunzip(new Uint8Array(gzipSync(plain)))).toEqual(plain);
  });

  it('空内容与不可压缩的大块内容', async () => {
    expect((await gunzip(await gzip(new Uint8Array(0)))).length).toBe(0);
    const noise = randomBytes(2 * 1024 * 1024);
    const back = await gunzip(await gzip(noise));
    expect(Buffer.from(back).equals(Buffer.from(noise))).toBe(true);
  });

  it('不是 gzip 的数据会报错', async () => {
    await expect(gunzip(utf8('这不是压缩数据'))).rejects.toThrow();
    const packed = await gzip(utf8('truncated '.repeat(100)));
    await expect(gunzip(packed.subarray(0, packed.length - 6))).rejects.toThrow();
  });
});

describe('encryptJson / decryptJson', () => {
  let key: CryptoKey;
  beforeAll(async () => {
    key = await freshKey();
  });

  it('往返，保留中文、表情与嵌套结构', async () => {
    const value = {
      schema: 1,
      title: '躲雨 ☔',
      visits: [{ place: null, time: { start: { value: '2021-05', approx: true } } }],
      emoji: '😀',
      n: [1, 2.5, -3],
    };
    const sealed = await encryptJson(key, value, 'index');
    expect(await decryptJson<typeof value>(key, sealed, 'index')).toEqual(value);
  });

  it('先压缩再加密：重复多的索引明显变小', async () => {
    const value = { places: Array.from({ length: 2000 }, (_, i) => ({ id: `p${i}`, name: '常去的小店', kind: 'spot' })) };
    const sealed = await encryptJson(key, value, 'index');
    expect(sealed.length).toBeLessThan(JSON.stringify(value).length / 4);
    expect(await decryptJson<typeof value>(key, sealed, 'index')).toEqual(value);
  });

  it('AAD 不一致、密文被改动时失败', async () => {
    const sealed = await encryptJson(key, { a: 1 }, 'share:abc:manifest');
    expect(await reasonOf(decryptJson(key, sealed, 'share:abd:manifest'))).toBe('auth');
    const tampered = sealed.slice();
    tampered[20]! ^= 0xff;
    expect(await reasonOf(decryptJson(key, tampered, 'share:abc:manifest'))).toBe('auth');
  });

  it('解开了但不是压缩 JSON 时，报内容错误', async () => {
    const notGzip = await encryptBytes(key, utf8('{"a":1}'), 'index');
    expect(await reasonOf(decryptJson(key, notGzip, 'index'))).toBe('payload');
    const notJson = await encryptBytes(key, await gzip(utf8('not json')), 'index');
    expect(await reasonOf(decryptJson(key, notJson, 'index'))).toBe('payload');
  });

  it('null、数组、字符串这些顶层值也可以', async () => {
    for (const value of [null, [], 'text', 0, false]) {
      expect(await decryptJson(key, await encryptJson(key, value, 'v'), 'v')).toEqual(value);
    }
  });

  it('不能表示成 JSON 的值被拒绝', async () => {
    await expect(encryptJson(key, undefined, 'v')).rejects.toThrow(TypeError);
    await expect(encryptJson(key, () => 1, 'v')).rejects.toThrow(TypeError);
  });
});

describe('分享密钥', () => {
  it('generateShareKey 是 32 字节的 base64url', () => {
    const key = generateShareKey();
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(b64urlDecode(key).length).toBe(32);
    expect(generateShareKey()).not.toBe(key);
  });

  it('importShareKey 得到不可导出的 AES-256-GCM 密钥，同一文本导入两次可以互相解密', async () => {
    const text = generateShareKey();
    const a = await importShareKey(text);
    const b = await importShareKey(text);
    expect(a.extractable).toBe(false);
    expect(a.algorithm).toMatchObject({ name: 'AES-GCM', length: 256 });
    expect([...a.usages].sort()).toEqual(['decrypt', 'encrypt']);
    await expect(crypto.subtle.exportKey('raw', a)).rejects.toThrow();

    const sealed = await encryptJson(a, { hello: '访客' }, 'share:s1:manifest');
    expect(await decryptJson(b, sealed, 'share:s1:manifest')).toEqual({ hello: '访客' });
    // 另一把分享密钥解不开
    const other = await importShareKey(generateShareKey());
    expect(await reasonOf(decryptJson(other, sealed, 'share:s1:manifest'))).toBe('auth');
  });

  it('被截断或写错的密钥文本报「密钥不合法」', async () => {
    const text = generateShareKey();
    expect(await reasonOf(importShareKey(text.slice(0, 40)))).toBe('key');
    expect(await reasonOf(importShareKey(''))).toBe('key');
    expect(await reasonOf(importShareKey(`${text}AAAA`))).toBe('key');
    expect(await reasonOf(importShareKey(text.replace(/.$/, '*')))).toBe('key');
    expect(await reasonOf(importShareKey(b64urlEncode(randomBytes(16))))).toBe('key');
  });
});
