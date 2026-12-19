import { describe, expect, it, vi } from 'vitest';
import {
  b64decode,
  b64encode,
  b64urlDecode,
  b64urlEncode,
  concatBytes,
  fromUtf8,
  hexEncode,
  toBytes,
  utf8,
} from './encoding';
import { randomBytes, randomHex, randomId, randomIndex } from './random';

describe('base64', () => {
  // RFC 4648 第 10 节的测试向量
  const vectors: [string, string][] = [
    ['', ''],
    ['f', 'Zg=='],
    ['fo', 'Zm8='],
    ['foo', 'Zm9v'],
    ['foob', 'Zm9vYg=='],
    ['fooba', 'Zm9vYmE='],
    ['foobar', 'Zm9vYmFy'],
  ];

  it('符合 RFC 4648 的测试向量', () => {
    for (const [plain, encoded] of vectors) {
      expect(b64encode(utf8(plain))).toBe(encoded);
      expect(fromUtf8(b64decode(encoded))).toBe(plain);
      expect(b64urlEncode(utf8(plain))).toBe(encoded.replace(/=+$/, ''));
      expect(fromUtf8(b64urlDecode(encoded.replace(/=+$/, '')))).toBe(plain);
    }
  });

  it('标准字母表用 + /，base64url 用 - _ 且不带填充', () => {
    const bytes = new Uint8Array([0xfb, 0xff, 0xfe]);
    expect(b64encode(bytes)).toBe('+//+');
    expect(b64urlEncode(bytes)).toBe('-__-');
    expect(b64encode(new Uint8Array([0xfb, 0xff]))).toBe('+/8=');
    expect(b64urlEncode(new Uint8Array([0xfb, 0xff]))).toBe('-_8');
    expect(Array.from(b64urlDecode('-_8'))).toEqual([0xfb, 0xff]);
    expect(Array.from(b64decode('+/8='))).toEqual([0xfb, 0xff]);
  });

  it('0 到 70 字节的每一种长度都能往返，并与 Node 的实现一致', () => {
    for (let n = 0; n <= 70; n++) {
      const bytes = randomBytes(n);
      const std = b64encode(bytes);
      const url = b64urlEncode(bytes);
      expect(std).toBe(Buffer.from(bytes).toString('base64'));
      expect(url).toBe(Buffer.from(bytes).toString('base64url'));
      expect(b64decode(std)).toEqual(bytes);
      expect(b64urlDecode(url)).toEqual(bytes);
    }
  });

  it('几 MB 的数组不会栈溢出', () => {
    const bytes = randomBytes(3 * 1024 * 1024 + 1);
    const text = b64encode(bytes);
    expect(text.length).toBe(Math.ceil(bytes.length / 3) * 4);
    expect(text).toBe(Buffer.from(bytes).toString('base64'));
    const back = b64decode(text);
    expect(back.length).toBe(bytes.length);
    expect(Buffer.compare(Buffer.from(back), Buffer.from(bytes))).toBe(0);
  });

  it('标准 base64 解码时跳过换行与空格，填充符可省略', () => {
    expect(fromUtf8(b64decode('Zm9v\nYmFy\r\n'))).toBe('foobar');
    expect(fromUtf8(b64decode(' Zm9v YmE= '))).toBe('fooba');
    expect(fromUtf8(b64decode('Zm9vYg'))).toBe('foob');
    expect(fromUtf8(b64urlDecode('Zm9vYg=='))).toBe('foob');
  });

  it('不合法的输入会报错', () => {
    expect(() => b64decode('Zm9v*')).toThrow(/base64/);
    expect(() => b64decode('Z')).toThrow(); // 只剩 1 个字符凑不出字节
    expect(() => b64decode('Zm9vY')).toThrow();
    expect(() => b64decode('Zg=')).toThrow(); // 填充符个数不对
    expect(() => b64decode('Zm9v=')).toThrow();
    expect(() => b64decode('Zg==Zg==')).toThrow(); // 填充符之后还有数据
    expect(() => b64decode('Zm9v中')).toThrow();
    expect(() => b64decode('-_8')).toThrow(); // base64url 字母表不能当标准 base64
  });

  it('base64url 不接受 + / 与空白', () => {
    expect(() => b64urlDecode('+/8')).toThrow(/base64url/);
    expect(() => b64urlDecode('Zm9v YmFy')).toThrow();
    expect(() => b64urlDecode('Zm9v\n')).toThrow();
    expect(b64urlDecode('')).toEqual(new Uint8Array(0));
  });

  it('可以编码一段视图（带偏移的 subarray）', () => {
    const whole = utf8('xxfoobarxx');
    expect(b64encode(whole.subarray(2, 8))).toBe('Zm9vYmFy');
  });
});

describe('utf8 / fromUtf8', () => {
  it('中文、表情与空字符串都能往返', () => {
    for (const text of ['', '第一次一起躲雨的屋檐', 'a😀b', '\u0000￿', 'ＡＢＣ　全角']) {
      expect(fromUtf8(utf8(text))).toBe(text);
    }
    expect(Array.from(utf8('é'))).toEqual([0xc3, 0xa9]);
  });

  it('开头的 BOM 不会被吞掉', () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x61]);
    expect(fromUtf8(bytes)).toBe('﻿a');
  });

  it('不合法的 UTF-8 会报错，而不是悄悄替换', () => {
    expect(() => fromUtf8(new Uint8Array([0xff, 0xfe, 0xfd]))).toThrow();
    expect(() => fromUtf8(new Uint8Array([0xe4, 0xb8]))).toThrow(); // 截断的多字节序列
  });
});

describe('toBytes / concatBytes / hexEncode', () => {
  it('背靠 ArrayBuffer 的数组原样返回，不复制', () => {
    const a = new Uint8Array([1, 2, 3, 4]);
    expect(toBytes(a)).toBe(a);
    const view = a.subarray(1, 3);
    expect(toBytes(view)).toBe(view);
  });

  it('背靠 SharedArrayBuffer 的数组会被复制成普通数组', () => {
    const shared = new Uint8Array(new SharedArrayBuffer(4));
    shared.set([9, 8, 7, 6]);
    const copy = toBytes(shared.subarray(1, 3));
    expect(copy.buffer).toBeInstanceOf(ArrayBuffer);
    expect(Array.from(copy)).toEqual([8, 7]);
  });

  it('拼接与十六进制', () => {
    expect(Array.from(concatBytes())).toEqual([]);
    expect(Array.from(concatBytes(new Uint8Array([1]), new Uint8Array(0), new Uint8Array([2, 3])))).toEqual([1, 2, 3]);
    expect(hexEncode(new Uint8Array([0x00, 0x0f, 0xa0, 0xff]))).toBe('000fa0ff');
    expect(hexEncode(new Uint8Array(0))).toBe('');
  });
});

describe('随机数', () => {
  it('randomHex 默认 32 位十六进制，可指定字节数', () => {
    expect(randomHex()).toMatch(/^[0-9a-f]{32}$/);
    expect(randomHex(4)).toMatch(/^[0-9a-f]{8}$/);
    expect(randomHex()).not.toBe(randomHex());
  });

  it('randomId 是 22 位 base64url，解码后 16 字节', () => {
    const id = randomId();
    expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(b64urlDecode(id).length).toBe(16);
    const ids = new Set(Array.from({ length: 500 }, () => randomId()));
    expect(ids.size).toBe(500);
  });

  it('randomBytes 可以超过 getRandomValues 的单次上限', () => {
    const bytes = randomBytes(65536 * 2 + 10);
    expect(bytes.length).toBe(65536 * 2 + 10);
    // 最后一段也被填充了（全零的概率可以忽略）
    expect(bytes.subarray(65536 * 2).some((b) => b !== 0)).toBe(true);
    expect(randomBytes(0).length).toBe(0);
    expect(() => randomBytes(-1)).toThrow(RangeError);
    expect(() => randomBytes(1.5)).toThrow(RangeError);
  });

  it('randomIndex 落在范围内，每个结果都会出现', () => {
    const counts = [0, 0, 0, 0, 0];
    for (let i = 0; i < 5000; i++) counts[randomIndex(5)]! += 1;
    expect(counts.reduce((a, b) => a + b, 0)).toBe(5000);
    // 期望各 1000 次；偏到 800 以下的概率小于 1e-10
    for (const c of counts) expect(c).toBeGreaterThan(800);
    expect(randomIndex(1)).toBe(0);
    expect(() => randomIndex(0)).toThrow(RangeError);
    expect(() => randomIndex(2.5)).toThrow(RangeError);
  });

  it('randomIndex 用拒绝采样：落在尾巴上的随机数被丢弃重取', () => {
    // n = 3 时 2^32 % 3 = 1，所以 0xFFFFFFFF 这一个值必须被拒绝。
    const feed = [0xffffffff, 0xffffffff, 5];
    const spy = vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((array) => {
      (array as Uint32Array)[0] = feed.shift()!;
      return array;
    });
    try {
      expect(randomIndex(3)).toBe(2);
      expect(spy).toHaveBeenCalledTimes(3);
    } finally {
      spy.mockRestore();
    }
  });
});
