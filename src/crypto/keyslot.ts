/**
 * 密钥槽与密钥派生。
 *
 *   口令 ──PBKDF2-SHA256(60 万次, 每槽独立 salt)──> KEK ──AES-256-GCM 解包──> 主密钥 MK（32 字节随机）
 *   MK ──HKDF-SHA256(info)──> indexKey / blobKey / deviceKey
 *
 * vault.json 是明文，谁都能读到。一个密钥槽只包含解锁所需的参数和被包裹的主密钥，
 * 安全性完全取决于口令的强度与 PBKDF2 的迭代次数。
 */
import type { Keyslot, PersonId, VaultHeader } from '../model/types';
import { b64decode, b64encode, toBytes, utf8 } from './encoding';
import type { Bytes } from './encoding';
import { DecryptError, WrongPassphraseError } from './errors';
import { randomBytes, randomId } from './random';

/** PBKDF2-SHA256 的默认迭代次数。 */
export const DEFAULT_PBKDF2_ITERATIONS = 600_000;

const MASTER_BYTES = 32;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** 打开密钥槽时接受的迭代次数上限：防止被改坏的 vault.json 让浏览器算上几个小时。 */
const MAX_ITERATIONS = 20_000_000;

const HKDF_INFO = {
  index: 'ouratlas/index/v1',
  blob: 'ouratlas/blob/v1',
  device: 'ouratlas/device/v1',
} as const;

/** 由主密钥派生出的三把工作密钥，全部不可导出。 */
export interface VaultKeys {
  /** 加密索引（index.enc） */
  index: CryptoKey;
  /** 加密照片、视频及其缩略图（blobs/…） */
  blob: CryptoKey;
  /** 加密只保存在这台设备上的东西（例如 GitHub 令牌） */
  device: CryptoKey;
}

const subtle = (): SubtleCrypto => globalThis.crypto.subtle;

/**
 * 口令在派生前的规范化：NFKC（全角字符、兼容字符归一）后去掉首尾空白。
 * 这样同一个口令在不同输入法、不同设备上打出来的结果一致。大小写保持不变。
 */
export function normalizePassphrase(passphrase: string): string {
  return passphrase.normalize('NFKC').trim();
}

/** 把主密钥字节清零。主密钥用完（派生出工作密钥、包进密钥槽）后应立刻调用。 */
export function wipe(bytes: Uint8Array): void {
  bytes.fill(0);
}

/** 生成一把新的主密钥：32 个随机字节。 */
export function generateMasterKey(): Bytes {
  return randomBytes(MASTER_BYTES);
}

/** 包裹主密钥时绑定的附加数据：槽 id 与身份。改掉 vault.json 里的 person 会导致解包失败。 */
function slotAad(id: string, person: PersonId): Bytes {
  return utf8(`keyslot:${id}:${person}`);
}

async function deriveKek(passphrase: string, salt: Bytes, iterations: number): Promise<CryptoKey> {
  const material = utf8(passphrase);
  try {
    const base = await subtle().importKey('raw', material, 'PBKDF2', false, ['deriveKey']);
    return await subtle().deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  } finally {
    material.fill(0);
  }
}

function assertMaster(master: Uint8Array): void {
  if (master.byteLength !== MASTER_BYTES) throw new RangeError('主密钥必须是 32 字节');
}

function assertIterations(iterations: number): void {
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > MAX_ITERATIONS) {
    throw new RangeError('PBKDF2 迭代次数必须是 1 到 2000 万之间的整数');
  }
}

async function sealSlot(
  id: string,
  master: Uint8Array,
  passphrase: string,
  person: PersonId,
  iterations: number,
): Promise<Keyslot> {
  assertMaster(master);
  assertIterations(iterations);
  const normalized = normalizePassphrase(passphrase);
  if (normalized.length === 0) throw new Error('口令不能是空的');

  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const kek = await deriveKek(normalized, salt, iterations);
  const ct = await subtle().encrypt(
    { name: 'AES-GCM', iv, additionalData: slotAad(id, person), tagLength: TAG_BYTES * 8 },
    kek,
    toBytes(master),
  );
  return {
    id,
    person,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: b64encode(salt) },
    wrap: { iv: b64encode(iv), ct: b64encode(new Uint8Array(ct)) },
  };
}

/**
 * 用口令包裹主密钥，生成一个密钥槽。
 * 这里不检查口令强度——界面与命令行应先用 passphraseStrength 把关。
 * `iterations` 只应在测试里调小；正式使用一律用默认的 60 万次。
 */
export function createKeyslot(
  master: Uint8Array,
  passphrase: string,
  person: PersonId,
  iterations: number = DEFAULT_PBKDF2_ITERATIONS,
): Promise<Keyslot> {
  return sealSlot(randomId(), master, passphrase, person, iterations);
}

interface ParsedSlot {
  slot: Keyslot;
  salt: Bytes;
  iv: Bytes;
  ct: Bytes;
}

/** 检查一个密钥槽的结构；有任何不对就返回 null（当作不可用的槽跳过）。 */
function parseSlot(slot: Keyslot): ParsedSlot | null {
  try {
    if (typeof slot?.id !== 'string' || slot.id.length === 0) return null;
    if (slot.person !== 'a' && slot.person !== 'b') return null;
    const { kdf, wrap } = slot;
    if (kdf?.name !== 'PBKDF2' || kdf.hash !== 'SHA-256') return null;
    if (!Number.isInteger(kdf.iterations) || kdf.iterations < 1 || kdf.iterations > MAX_ITERATIONS) return null;
    if (typeof kdf.salt !== 'string' || typeof wrap?.iv !== 'string' || typeof wrap.ct !== 'string') return null;
    const salt = b64decode(kdf.salt);
    const iv = b64decode(wrap.iv);
    const ct = b64decode(wrap.ct);
    if (salt.byteLength < 8 || iv.byteLength !== IV_BYTES || ct.byteLength !== MASTER_BYTES + TAG_BYTES) return null;
    return { slot, salt, iv, ct };
  } catch {
    return null;
  }
}

async function tryOpen(parsed: ParsedSlot, passphrase: string): Promise<Bytes | null> {
  const { slot, salt, iv, ct } = parsed;
  try {
    const kek = await deriveKek(passphrase, salt, slot.kdf.iterations);
    const plain = await subtle().decrypt(
      { name: 'AES-GCM', iv, additionalData: slotAad(slot.id, slot.person), tagLength: TAG_BYTES * 8 },
      kek,
      ct,
    );
    return new Uint8Array(plain);
  } catch {
    // 口令不对、槽被改动过，表现都是认证失败。
    return null;
  }
}

/**
 * 用口令逐个尝试 vault.json 里的密钥槽。
 * 哪个槽解开了，就知道解锁的是谁。全部解不开抛 WrongPassphraseError；
 * vault.json 里根本没有可用的槽（文件残缺）抛 DecryptError('format')。
 *
 * 各个槽同时派生（PBKDF2 在浏览器里不占主线程），所以排在后面的人不用多等一倍时间。
 * 返回的 `master` 是主密钥的原始字节：派生出工作密钥后请立刻 `wipe`，不要保存。
 */
export async function openKeyslots(
  header: VaultHeader,
  passphrase: string,
): Promise<{ master: Bytes; person: PersonId; slotId: string }> {
  const slots = Array.isArray(header?.keyslots) ? header.keyslots : [];
  const usable: ParsedSlot[] = [];
  for (const slot of slots) {
    const parsed = parseSlot(slot);
    if (parsed) usable.push(parsed);
  }
  if (usable.length === 0) {
    throw new DecryptError('format', '解锁信息（vault.json）不完整，里面没有可用的密钥槽。从仓库历史里恢复这个文件后再试');
  }

  const normalized = normalizePassphrase(passphrase);
  if (normalized.length === 0) throw new WrongPassphraseError();

  const results = await Promise.all(usable.map((parsed) => tryOpen(parsed, normalized)));
  let found: { master: Bytes; person: PersonId; slotId: string } | undefined;
  for (let i = 0; i < results.length; i++) {
    const master = results[i];
    if (!master) continue;
    if (found) {
      // 两个人共用同一个口令时会有多个槽解开：取排在前面的，其余的副本清零。
      wipe(master);
    } else {
      const { slot } = usable[i]!;
      found = { master, person: slot.person, slotId: slot.id };
    }
  }
  if (!found) throw new WrongPassphraseError();
  return found;
}

async function hkdfKey(base: CryptoKey, info: string): Promise<CryptoKey> {
  return subtle().deriveKey(
    // RFC 5869：不提供 salt 等价于 HashLen 个零字节。显式写出来，避免个别实现不接受空 salt。
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: utf8(info) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/**
 * 由主密钥派生三把工作密钥（HKDF-SHA256，info 分别为 ouratlas/index/v1、ouratlas/blob/v1、ouratlas/device/v1）。
 * 得到的 CryptoKey 全部不可导出，可以放进 IndexedDB 实现「在这台设备上记住」，而主密钥的字节从不落盘。
 */
export async function deriveVaultKeys(master: Uint8Array): Promise<VaultKeys> {
  assertMaster(master);
  const base = await subtle().importKey('raw', toBytes(master), 'HKDF', false, ['deriveKey']);
  const [index, blob, device] = await Promise.all([
    hkdfKey(base, HKDF_INFO.index),
    hkdfKey(base, HKDF_INFO.blob),
    hkdfKey(base, HKDF_INFO.device),
  ]);
  return { index, blob, device };
}

/**
 * 换口令：用新口令重新包裹主密钥，替换 `slotId` 这个槽（身份、槽 id 与位置不变，salt 与 IV 重新生成）。
 * 返回新的 header，不修改传入的对象。找不到这个槽时抛错。
 *
 * 注意：换口令不等于换密钥。旧的 vault.json 还留在仓库历史里，
 * 知道旧口令的人仍然能用它解开主密钥；怀疑口令泄露时应使用命令行的 rekey。
 */
export async function rewrapKeyslot(
  header: VaultHeader,
  slotId: string,
  master: Uint8Array,
  newPassphrase: string,
  iterations: number = DEFAULT_PBKDF2_ITERATIONS,
): Promise<VaultHeader> {
  const old = header.keyslots.find((slot) => slot.id === slotId);
  if (!old) throw new Error('找不到要更换口令的密钥槽。重新解锁后再试');
  const next = await sealSlot(old.id, master, newPassphrase, old.person, iterations);
  return { ...header, keyslots: header.keyslots.map((slot) => (slot.id === slotId ? next : slot)) };
}

/**
 * 为某个人新增或替换口令。
 * 这个人已有槽时：在原位置替换（槽 id 不变），其余属于同一个人的旧槽一并移除，旧口令从此失效；
 * 没有时：在末尾新增一个槽。返回新的 header，不修改传入的对象。
 */
export async function upsertKeyslotFor(
  header: VaultHeader,
  person: PersonId,
  master: Uint8Array,
  passphrase: string,
  iterations: number = DEFAULT_PBKDF2_ITERATIONS,
): Promise<VaultHeader> {
  const existing = header.keyslots.find((slot) => slot.person === person);
  const next = await sealSlot(existing ? existing.id : randomId(), master, passphrase, person, iterations);
  if (!existing) return { ...header, keyslots: [...header.keyslots, next] };
  const keyslots: Keyslot[] = [];
  for (const slot of header.keyslots) {
    if (slot === existing) keyslots.push(next);
    else if (slot.person !== person) keyslots.push(slot);
  }
  return { ...header, keyslots };
}
