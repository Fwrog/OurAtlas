import { del, delMany, get, getMany, keys as storeKeys, set, type UseStore } from 'idb-keyval';
import { freeze, produce } from 'immer';
import {
  DecryptError, decryptBytes, decryptJson, encryptBytes, encryptJson, randomHex, type VaultKeys,
} from '../crypto';
import { mergeIndex } from '../model/merge';
import { compareIso, nowIso } from '../model/clock';
import { blobRefsOf } from '../model/queries';
import type { AtlasIndex, BlobRef, ISODateTime, PersonId } from '../model/types';
import type { DraftInfo, SyncState } from '../state/types';
import {
  blobPath, ConflictError, VAULT_INDEX_PATH as INDEX, type FileChange, type StorageBackend,
} from '../storage/types';
import { UrlCache } from './urlCache';

interface Checkpoint {
  cipher: Uint8Array;
  dirty: boolean;
  /** 被索引引用、还没上传的文件。以暂存清单为准；旧版本只记了这一项，打开时并进清单。 */
  pending: string[];
}

/** 暂存清单：只在这台设备上、还没上传的密文文件 → 放进来的时间。 */
type Staged = Record<string, ISODateTime>;

interface Draft {
  updatedAt: ISODateTime;
  value: unknown;
}

type Notify = (index: AtlasIndex, sync: SyncState) => void;

/** 暂存文件既不被索引、也不被任何草稿引用，放了这么久之后清理。 */
export const STAGED_TTL_MS = 14 * 24 * 3_600_000;

const DRAFT_KEY = /^[\w:.-]{1,160}$/;
const BLOB_ID = /^[0-9a-f]{32}$/;
const lostDraft = '这份草稿已经损坏，读不出来了。已经把它清掉，可以重新写一份。';

/** 草稿里凡是长得像 BlobRef 的对象都算引用，调用方不必另外声明。 */
function blobIdsIn(value: unknown, out: Set<string>, depth = 0) {
  if (depth > 64 || !value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) blobIdsIn(item, out, depth + 1);
    return;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.id === 'string' && BLOB_ID.test(record.id) && typeof record.mime === 'string') out.add(record.id);
  for (const item of Object.values(record)) blobIdsIn(item, out, depth + 1);
}

function assertPlain(value: unknown, depth = 0) {
  if (depth > 64 || !value || typeof value !== 'object') return;
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer || (typeof Blob !== 'undefined' && value instanceof Blob)) {
    throw new TypeError('草稿里不能直接放文件。先用 putBlob 存好，再把返回的引用放进草稿。');
  }
  for (const item of Object.values(value)) assertPlain(item, depth + 1);
}

export async function readIndex(keys: VaultKeys, data: Uint8Array | null): Promise<AtlasIndex> {
  if (!data) throw new Error('找不到回忆索引，请确认库已完整发布');
  const index = await decryptJson<AtlasIndex>(keys.index, data, 'index');
  if (index.schema !== 1) throw new Error('请先更新 OurAtlas 再打开这个库');
  return index;
}

/**
 * 一个解锁周期。索引和对象 URL 只在内存中，IndexedDB 中只有密文和随机文件编号。
 *
 * 本机存放（都按库隔离，vault 是库的第一个密钥槽编号）：
 *   index:<vault>                  加密的索引快照（检查点）
 *   staged:<vault>                 暂存清单
 *   draft:<vault>:<person>:<key>   加密的草稿。按人分开：共用一台设备时，一个人写了一半的话
 *                                  不会出现在另一个人的编辑器里、被当成对方的话保存
 *   blobs/xx/<id>.enc              密文文件：暂存的，以及从仓库读过的缓存
 */
export class VaultSession {
  private timer?: ReturnType<typeof setTimeout>;
  private writing = Promise.resolve();
  private stagingWrites = Promise.resolve();
  private draftWrites = Promise.resolve();
  private syncing?: Promise<void>;
  private closed = false;
  private dirty = false;
  private staged = new Map<string, ISODateTime>();
  private uploading = new Set<string>();
  private urls = new UrlCache();
  private loading = new Map<string, Promise<string>>();
  private lastSyncedAt?: string;
  private error?: string;
  private busy = false;
  private failures = 0;
  private readonly at: { checkpoint: string; staged: string; drafts: string; mine: string };
  index!: AtlasIndex;

  constructor(
    readonly keys: VaultKeys,
    private backend: StorageBackend,
    private db: UseStore,
    owner: { vault: string; person: PersonId },
    private notify: Notify,
  ) {
    const { vault, person } = owner;
    this.at = {
      checkpoint: 'index:' + vault, staged: 'staged:' + vault,
      drafts: `draft:${vault}:`, mine: `draft:${vault}:${person}:`,
    };
  }

  async open(created?: Uint8Array) {
    const [local, staged] = await Promise.all([
      get<Checkpoint>(this.at.checkpoint, this.db),
      get<Staged>(this.at.staged, this.db),
    ]);
    const remote = created ?? await this.backend.read('vault', INDEX).catch(error => {
      if (!local && this.backend.kind !== 'github') throw error;
      return null;
    });
    const cached = local && await readIndex(this.keys, local.cipher);
    let index = remote ? await readIndex(this.keys, remote) : cached;
    if (!index) index = await readIndex(this.keys, await this.backend.read('vault', INDEX, { fresh: true }));
    this.staged = new Map(Object.entries(staged ?? {}));
    let migrated = false;
    for (const id of local?.pending ?? []) {
      if (!this.staged.has(id)) {
        this.staged.set(id, nowIso());
        migrated = true;
      }
    }
    if (cached && local) {
      if (cached.rev >= index.rev) index = cached;
      else if (local.dirty) index = mergeIndex(cached, index);
      this.dirty = local.dirty;
    }
    this.index = freeze(index, true);
    if (migrated) await this.saveStaged();
    if (!cached || index !== cached) await this.saveCheckpoint();
  }

  private assertOpen() {
    if (this.closed) throw new Error('已锁定，请重新解锁');
  }

  /** 被这份索引引用、但还只在这台设备上的文件。没被引用的暂存文件永远不上传。 */
  private pendingIds(index = this.index) {
    if (!this.staged.size) return [];
    return blobRefsOf(index).map(ref => ref.id).filter(id => this.staged.has(id));
  }

  private publish() {
    if (this.closed) return;
    const sync: SyncState = {
      status: this.error ? 'error' : !this.backend.writable ? 'readonly' :
        this.busy ? 'syncing' : this.dirty ? 'dirty' : 'idle',
      pending: this.pendingIds().length + Number(this.dirty),
      lastSyncedAt: this.lastSyncedAt,
      error: this.error,
    };
    this.notify(this.index, sync);
  }

  private online = () => {
    if (!this.closed && (this.dirty || this.error)) void this.syncNow().catch(() => {});
  };

  start() {
    this.publish();
    globalThis.addEventListener?.('online', this.online);
    if (this.dirty) this.schedule();
    else if (this.backend.kind === 'github') void this.syncNow().catch(() => {});
    void this.collect().catch(() => {});
  }

  setBackend(backend: StorageBackend) {
    this.backend = backend;
    this.error = undefined;
    this.failures = 0;
    this.start();
  }

  private schedule() {
    clearTimeout(this.timer);
    if (this.backend.writable && !this.closed) {
      this.timer = setTimeout(() => void this.syncNow().catch(() => {}), 8000);
    }
  }

  /** 失败后隔一阵再试：15 秒、30 秒……最长 5 分钟。编辑或联网会提前触发。 */
  private retryLater() {
    clearTimeout(this.timer);
    if (!this.backend.writable || this.closed) return;
    const delay = Math.min(5 * 60_000, 15_000 * 2 ** this.failures++);
    this.timer = setTimeout(() => void this.syncNow().catch(() => {}), delay);
  }

  // 同一会话按编辑顺序写快照。异步加密结束的先后不能改变最后一版。
  private saveCheckpoint() {
    const { index, dirty } = this;
    const pending = this.pendingIds(index);
    const task = this.writing.then(async () => {
      const cipher = await encryptJson(this.keys.index, index, 'index');
      await set(this.at.checkpoint, { cipher, pending, dirty } satisfies Checkpoint, this.db);
    });
    this.writing = task.catch(() => {
      this.error = '本机暂存失败，请检查浏览器存储空间，保存成功前不要关闭页面';
      this.publish();
    });
    return task;
  }

  private saveStaged() {
    const task = this.stagingWrites.then(() => set(this.at.staged, Object.fromEntries(this.staged), this.db));
    this.stagingWrites = task.catch(() => {});
    return task;
  }

  mutate(recipe: (index: AtlasIndex) => void) {
    this.assertOpen();
    const next = produce(this.index, draft => { recipe(draft); });
    if (next === this.index) return;
    this.index = next;
    this.dirty = true;
    this.error = undefined;
    this.failures = 0;
    void this.saveCheckpoint();
    this.publish();
    this.schedule();
  }

  async putBlob(bytes: Uint8Array, mime: string): Promise<BlobRef> {
    this.assertOpen();
    const id = randomHex();
    const data = await encryptBytes(this.keys.blob, bytes, 'blob:' + id);
    this.assertOpen();
    // 先记进清单再写文件：中途断掉最多留下一条空记录（到期会被清掉），不会有清单之外的孤儿文件。
    this.staged.set(id, nowIso());
    try {
      await this.saveStaged();
      await set(blobPath(id), data, this.db);
    } catch {
      this.staged.delete(id);
      void this.saveStaged().catch(() => {});
      throw new Error('这台设备的存储空间不够，照片没能存下。清理一些空间后再放一次。');
    }
    return { id, size: bytes.byteLength, mime };
  }

  /**
   * 立刻删掉不再需要的暂存文件。只删「还没上传、不被索引引用、不被任何已保存草稿引用」的，
   * 其余的原样保留，所以多传、早传都安全；没删掉的到期后会被自动清理。
   */
  async discardBlobs(refs: readonly BlobRef[]) {
    this.assertOpen();
    if (!refs.some(ref => this.staged.has(ref.id))) return;
    const drafted = await this.draftBlobIds();
    if (!drafted || this.closed) return;
    const referenced = new Set(blobRefsOf(this.index).map(ref => ref.id));
    await this.drop(refs.map(ref => ref.id).filter(id => !referenced.has(id) && !drafted.has(id)));
  }

  /** 清理到期的暂存文件。 */
  private async collect() {
    const cutoff = Date.parse(nowIso()) - STAGED_TTL_MS;
    // 时间读不出来的记录按过期处理。
    const expired = () => [...this.staged].filter(([, at]) => !(Date.parse(at) > cutoff)).map(([id]) => id);
    if (!expired().length) return;
    const drafted = await this.draftBlobIds();
    if (!drafted || this.closed) return;
    const referenced = new Set(blobRefsOf(this.index).map(ref => ref.id));
    await this.drop(expired().filter(id => !referenced.has(id) && !drafted.has(id)));
  }

  private async drop(ids: string[]) {
    const doomed = ids.filter(id => this.staged.has(id) && !this.uploading.has(id));
    if (!doomed.length || this.closed) return;
    // 先删文件再改清单：中途断掉只会留下指向空处的记录，下次清理时一并去掉。
    await delMany(doomed.map(blobPath), this.db);
    for (const id of doomed) this.staged.delete(id);
    await this.saveStaged();
  }

  async getBlobBytes(ref: BlobRef) {
    this.assertOpen();
    const path = blobPath(ref.id);
    const cached = await get<Uint8Array>(path, this.db);
    let bytes = cached;
    if (!bytes) {
      const result = await this.backend.read('vault', path).catch(error => {
        if (this.backend.kind !== 'github') throw error;
        return null;
      });
      bytes = result ?? undefined;
      if (!bytes && this.backend.kind === 'github') {
        bytes = await this.backend.read('vault', path, { fresh: true }) ?? undefined;
      }
    }
    if (!bytes) throw new Error('文件还没发布，请稍后重试或连接仓库');
    const plain = await decryptBytes(this.keys.blob, bytes, 'blob:' + ref.id);
    this.assertOpen();
    if (!cached) void set(path, bytes, this.db).catch(() => {}); // 远端已有副本；缓存失败不影响阅读。
    return plain;
  }

  /** 同一文件同时被要多次时只解密一次。URL 由缓存按 LRU 收回，调用方不要 revoke。 */
  async getBlobUrl(ref: BlobRef): Promise<string> {
    this.assertOpen();
    const hit = this.urls.get(ref.id);
    if (hit) return hit;
    let task = this.loading.get(ref.id);
    if (!task) {
      task = this.getBlobBytes(ref).then(bytes => {
        this.assertOpen();
        return this.urls.put(ref.id, new Blob([bytes], { type: ref.mime }));
      }).finally(() => this.loading.delete(ref.id));
      this.loading.set(ref.id, task);
    }
    return task;
  }

  /* ───────────────────────────── 草稿 ───────────────────────────── */

  private draftPath(key: string) {
    if (typeof key !== 'string' || !DRAFT_KEY.test(key)) {
      throw new TypeError('草稿的名字只能用字母、数字和 : . _ -，最长 160 个字符');
    }
    return this.at.mine + key;
  }

  // 同一会话里的草稿读写排成一队：后保存的一定覆盖先保存的，清掉之后不会被还在加密的旧版写回来。
  private queueDraft<T>(work: () => Promise<T>) {
    const task = this.draftWrites.then(work);
    this.draftWrites = task.then(() => {}, () => {});
    return task;
  }

  async saveDraft(key: string, value: unknown) {
    this.assertOpen();
    const path = this.draftPath(key);
    assertPlain(value);
    const draft: Draft = { updatedAt: nowIso(), value };
    // 先序列化一份，之后调用方再改这个对象也不影响要保存的内容。
    const snapshot: Draft = JSON.parse(JSON.stringify(draft) ?? 'null');
    return this.queueDraft(async () => {
      await set(path, await encryptJson(this.keys.index, snapshot, 'device:draft:' + key), this.db);
    });
  }

  private async readDraft(path: string, key: string, cipher: Uint8Array): Promise<Draft | undefined> {
    try {
      return await decryptJson<Draft>(this.keys.index, cipher, 'device:draft:' + key);
    } catch (error) {
      // 认证失败或内容损坏是确定的，换几次也解不开：删掉，免得它一直挡着暂存文件的清理。
      if (!(error instanceof DecryptError)) throw error;
      await del(path, this.db);
      return undefined;
    }
  }

  async loadDraft<T>(key: string): Promise<T | undefined> {
    this.assertOpen();
    const path = this.draftPath(key);
    return this.queueDraft(async () => {
      const cipher = await get<Uint8Array>(path, this.db);
      if (!cipher) return undefined;
      const draft = await this.readDraft(path, key, cipher);
      if (!draft) throw new Error(lostDraft);
      return draft.value as T;
    });
  }

  async clearDraft(key: string) {
    this.assertOpen();
    const path = this.draftPath(key);
    return this.queueDraft(() => del(path, this.db));
  }

  /** everyone = 两个人的草稿都要（清理暂存文件时），否则只要自己的。 */
  private async draftEntries(everyone: boolean) {
    const prefix = everyone ? this.at.drafts : this.at.mine;
    const paths = (await storeKeys(this.db)).filter((path): path is string =>
      typeof path === 'string' && path.startsWith(prefix));
    const values = await getMany<Uint8Array>(paths, this.db);
    // 去掉 draft:<vault>:<person>: 前缀，剩下的就是调用方起的名字。
    return paths.flatMap((path, i) => values[i]
      ? [{ path, key: path.slice(this.at.drafts.length).replace(/^[^:]*:/, ''), cipher: values[i]! }] : []);
  }

  async listDrafts(): Promise<DraftInfo[]> {
    this.assertOpen();
    return this.queueDraft(async () => {
      const list: DraftInfo[] = [];
      for (const { path, key, cipher } of await this.draftEntries(false)) {
        const draft = await this.readDraft(path, key, cipher);
        if (draft) list.push({ key, updatedAt: draft.updatedAt });
      }
      return list.sort((a, b) => compareIso(b.updatedAt, a.updatedAt));
    });
  }

  /** 两个人所有已保存草稿引用的文件；读草稿时出了意外（不是损坏）返回 null，调用方应当不清理任何东西。 */
  private draftBlobIds(): Promise<Set<string> | null> {
    return this.queueDraft(async () => {
      const out = new Set<string>();
      for (const { path, key, cipher } of await this.draftEntries(true)) {
        const draft = await this.readDraft(path, key, cipher);
        if (draft) blobIdsIn(draft.value, out);
      }
      return out;
    }).catch(() => null);
  }

  /* ───────────────────────────── 同步 ───────────────────────────── */

  syncNow() {
    this.assertOpen();
    clearTimeout(this.timer);
    if (!this.syncing) {
      this.syncing = this.sync().finally(() => {
        this.syncing = undefined;
        this.busy = false;
        this.publish();
        if (this.error) this.retryLater();
        else if (this.dirty) this.schedule();
      });
    }
    return this.syncing;
  }

  private async sync() {
    const backend = this.backend;
    this.busy = true;
    this.error = undefined;
    this.publish();
    try {
      await this.writing;
      if (!backend.writable) {
        if (this.dirty) await this.saveCheckpoint();
        return;
      }
      for (let attempt = 1; ; attempt++) {
        const base = await backend.read('vault', INDEX, { fresh: true });
        const remote = await readIndex(this.keys, base);
        const snapshot = this.index;
        if (this.closed || backend !== this.backend) return;
        if (!this.dirty) {
          if (remote.rev > snapshot.rev) {
            this.index = freeze(remote, true);
            await this.saveCheckpoint();
          }
          break;
        }
        if (remote.rev < snapshot.rev) throw new Error('仓库版本比这台设备旧，请核对仓库和分支');
        const next = remote.rev > snapshot.rev ? mergeIndex(snapshot, remote) : { ...snapshot };
        next.rev++;
        // 只上传这一版索引引用到的暂存文件。草稿里的、已经删掉的照片都留在本机。
        const ids = this.pendingIds(next);
        this.uploading = new Set(ids);
        const changes: FileChange[] = [];
        for (const id of ids) {
          const path = blobPath(id);
          const data = await get<Uint8Array>(path, this.db);
          if (!data) throw new Error('有照片还没上传，但这台设备上的文件不见了。删掉这几张照片后再保存，或者重新放一次。');
          changes.push({ area: 'vault', path, data });
        }
        changes.push({ area: 'vault', path: INDEX, data: await encryptJson(this.keys.index, next, 'index') });
        if (this.closed || backend !== this.backend) return;
        try {
          await backend.commit(changes, '更新', { [INDEX]: base });
        } catch (error) {
          if (error instanceof ConflictError && attempt < 3) continue;
          throw error;
        }
        if (this.closed) return;
        // 上传期间仍可编辑。只清掉本批次文件，新编辑留到下一次。
        this.dirty = this.index !== snapshot;
        this.index = freeze(this.dirty ? mergeIndex(this.index, next) : next, true);
        for (const id of ids) this.staged.delete(id);
        await Promise.all([this.saveStaged(), this.saveCheckpoint()]);
        break;
      }
      this.lastSyncedAt = nowIso();
      this.failures = 0;
      void this.collect().catch(() => {});
    } catch (error) {
      this.error ??= error instanceof Error ? error.message : '保存失败，请检查连接后再试';
      throw error;
    } finally {
      this.uploading = new Set();
    }
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
    globalThis.removeEventListener?.('online', this.online);
    this.urls.clear();
    this.loading.clear();
    return Promise.all([this.writing, this.stagingWrites, this.draftWrites]).then(() => {});
  }
}
