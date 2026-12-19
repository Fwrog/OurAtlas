/**
 * OurAtlas 的加密模块：密钥槽、文件加解密、编码、随机数、口令检查与生成。
 *
 * 只使用 WebCrypto（globalThis.crypto），浏览器与 Node 通用，不引入第三方加密库。
 * 设计说明见 docs/ARCHITECTURE.md 第 4 节。
 *
 * 一次完整的解锁：
 *
 *   const { master, person, slotId } = await openKeyslots(header, passphrase);   // 口令不对抛 WrongPassphraseError
 *   const keys = await deriveVaultKeys(master);
 *   wipe(master);                                                              // 主密钥字节用完即清零
 *   const index = await decryptJson<AtlasIndex>(keys.index, bytes, 'index');
 *
 * 返回字节的函数都返回 `Bytes`（即 Uint8Array<ArrayBuffer>），可以直接交给 Blob、fetch 与 WebCrypto。
 */
export { DecryptError, WrongPassphraseError } from './errors';
export type { DecryptReason } from './errors';

export { b64decode, b64encode, b64urlDecode, b64urlEncode, concatBytes, fromUtf8, hexEncode, toBytes, utf8 } from './encoding';
export type { Bytes } from './encoding';

export { randomBytes, randomHex, randomId } from './random';

export {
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

export {
  DEFAULT_PBKDF2_ITERATIONS,
  createKeyslot,
  deriveVaultKeys,
  generateMasterKey,
  normalizePassphrase,
  openKeyslots,
  rewrapKeyslot,
  upsertKeyslotFor,
  wipe,
} from './keyslot';
export type { VaultKeys } from './keyslot';

export { generatePassphrase, passphraseStrength } from './passphrase';
export type { PassphraseStrength } from './passphrase';
