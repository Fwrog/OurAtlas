import { clear, del, get as read, set as write } from 'idb-keyval';
import { create } from 'zustand';
import {
  createKeyslot, deriveVaultKeys, encryptJson, fromUtf8, generateMasterKey, normalizePassphrase,
  openKeyslots, passphraseStrength, upsertKeyslotFor, utf8, wipe, WrongPassphraseError, type VaultKeys,
} from '../crypto';
import { nowIso } from '../model/clock';
import { parseFuzzyDate } from '../model/fuzzyDate';
import { addMedia } from '../model/ops';
import { emptyIndex, type PersonId, type PublicConfig, type VaultHeader } from '../model/types';
import { DevBackend } from '../storage/devBackend';
import { GitHubBackend } from '../storage/githubBackend';
import { StaticBackend } from '../storage/staticBackend';
import {
  PUBLIC_CONFIG_PATH as PUBLIC, ReadOnlyError, VAULT_HEADER_PATH as HEADER,
  VAULT_INDEX_PATH as INDEX, type StorageBackend,
} from '../storage/types';
import { prepareMedia } from '../vault/media';
import { readIndex, VaultSession } from '../vault/session';
import {
  clearConnection, clearLocal, defaults, deviceDb as db, loadConnection, loadSettings, saveConnection, saveSettings,
} from './device';
import type { AppState, GitHubConnection } from './types';

interface Remembered {
  keys: VaultKeys;
  person: PersonId;
  slot: string;
}

interface AtlasState extends AppState {
  listShareFiles(id: string): Promise<string[]>;
}

const encode = (data: unknown) => utf8(JSON.stringify(data));
const decode = <T>(bytes: Uint8Array): T => JSON.parse(fromUtf8(bytes));

function strong(passphrase: string) {
  const result = passphraseStrength(passphrase);
  if (!result.ok) throw new Error(result.hint);
}

function repository(conn: GitHubConnection | null) {
  if (!conn) return null;
  const { owner, repo, branch } = conn;
  return { owner, repo, branch };
}

export function createAtlasStore(initialBackend: StorageBackend) {
  return create<AtlasState>((set, get) => {
    let backend = initialBackend;
    let connection: GitHubConnection | null = null;
    let header: VaultHeader | undefined;
    let session: VaultSession | undefined;
    let booting: Promise<void> | undefined;
    let closing = Promise.resolve();

    function active() {
      if (!session) throw new Error('请先解锁');
      return session;
    }

    function writable() {
      if (!backend.writable) throw new ReadOnlyError();
      return backend;
    }

    async function enter(keys: VaultKeys, person: PersonId, remember: boolean, created?: Uint8Array) {
      await closing;
      const slot = header!.keyslots.find(s => s.person === person)!;
      if (!connection) {
        connection = await loadConnection(keys.device).catch(() => null);
        if (connection) backend = new GitHubBackend(connection);
      }
      // 检查点、暂存清单、草稿都按库隔离（草稿还按人分开）：同一域名下换了库也不会串。
      const current = new VaultSession(keys, backend, db, { vault: header!.keyslots[0].id, person },
        (index, sync) => set({ index, sync }));
      await current.open(created);
      if (connection) await saveConnection(keys.device, connection);
      if (remember) await write('remember', { keys, person, slot: slot.wrap.ct } satisfies Remembered, db);
      else await del('remember', db);
      session = current;
      set({
        phase: 'unlocked', me: person, index: current.index, remembered: remember,
        canWrite: backend.writable, github: repository(connection),
      });
      current.start();
    }

    async function boot() {
      const device = loadSettings();
      const [head, config] = await Promise.all([
        backend.read('vault', HEADER).catch(async error => {
          const cache = await read<Uint8Array>(HEADER, db);
          if (!cache) throw error;
          return cache;
        }),
        backend.read('vault', PUBLIC).catch(() => null),
      ]);
      // Pages 刚初始化时，已提交的库可能还没发布。
      const bytes = head ?? (initialBackend.kind === 'static' ? await read<Uint8Array>(HEADER, db) : null);
      const publicConfig = config ? decode<PublicConfig>(config) : null;
      if (!bytes) {
        set({ phase: 'no-vault', device, publicConfig });
        return;
      }
      header = decode<VaultHeader>(bytes);
      if (header.schema !== 1 || !header.keyslots?.length) throw new Error('解锁信息不完整，请检查 vault.json');
      await write(HEADER, bytes, db);
      set({ device, publicConfig });
      const saved = await read<Remembered>('remember', db);
      if (saved && header.keyslots.some(s => s.person === saved.person && s.wrap.ct === saved.slot)) {
        await enter(saved.keys, saved.person, true);
      } else {
        if (saved) await del('remember', db);
        set({ phase: 'locked' });
      }
    }

    async function updatePublic(change: (config: PublicConfig) => PublicConfig) {
      active();
      const target = writable();
      const previous = await target.read('vault', PUBLIC, { fresh: true });
      const fresh = previous ? decode<PublicConfig>(previous) : { schema: 1 as const, featured: [] };
      const { names, since, tagline, featured, repo } = change(fresh);
      const value: PublicConfig = {
        schema: 1, names, since, tagline,
        featured: featured.map(({ id, key, title }) => ({ id, key, title })),
        repo: repo && { owner: repo.owner, name: repo.name, branch: repo.branch },
      };
      await target.commit([{ area: 'vault', path: PUBLIC, data: encode(value) }], '更新', { [PUBLIC]: previous });
      set({ publicConfig: value });
    }

    return {
      phase: 'booting', publicConfig: null, me: null, index: null, remembered: false,
      sync: { status: 'idle', pending: 0 },
      canWrite: backend.writable, device: defaults, github: null,

      boot() {
        if (get().phase !== 'booting') return Promise.resolve();
        booting ??= boot().finally(() => { booting = undefined; });
        return booting;
      },

      async unlock(passphrase, opts) {
        if (!header || get().phase !== 'locked') throw new Error('请先打开已有的库');
        const { master, person } = await openKeyslots(header, passphrase);
        let keys: VaultKeys;
        try {
          keys = await deriveVaultKeys(master);
        } finally {
          wipe(master);
        }
        await enter(keys, person, opts?.remember ?? false);
      },

      lock() {
        if (session) closing = Promise.all([session.close(), del('remember', db)]).then(() => {});
        session = undefined;
        backend = initialBackend;
        connection = null;
        set({
          phase: header ? 'locked' : 'no-vault',
          me: null, index: null, github: null, remembered: false,
          canWrite: backend.writable, sync: { status: 'idle', pending: 0 },
        });
      },

      async createVault({ names, passphrases: { a, b }, since }) {
        if (get().phase !== 'no-vault') throw new Error('这里已经有一个库，请直接解锁');
        const target = writable();
        if (!names[0].trim() || !names[1].trim()) throw new Error('请填好两个人的称呼');
        strong(a);
        if (b !== undefined) {
          strong(b);
          if (normalizePassphrase(a) === normalizePassphrase(b)) throw new Error('请分开设置口令，或只填一个共用口令');
        }
        const index = emptyIndex(nowIso(), [names[0].trim(), names[1].trim()]);
        if (since) {
          const date = parseFuzzyDate(since);
          if (!date) throw new Error('请检查在一起的日期');
          index.couple.since = date;
        }
        const master = generateMasterKey();
        let keys: VaultKeys;
        let next: VaultHeader;
        try {
          keys = await deriveVaultKeys(master);
          const keyslots = [await createKeyslot(master, a, 'a')];
          if (b) keyslots.push(await createKeyslot(master, b, 'b'));
          next = { schema: 1, keyslots };
        } finally {
          wipe(master);
        }
        const cipher = await encryptJson(keys.index, index, 'index');
        const publicConfig: PublicConfig = { schema: 1, featured: [] };
        await target.commit([
          { area: 'vault', path: HEADER, data: encode(next) },
          { area: 'vault', path: PUBLIC, data: encode(publicConfig) },
          { area: 'vault', path: INDEX, data: cipher },
        ], '更新', { [HEADER]: null, [INDEX]: null, [PUBLIC]: null });
        header = next;
        await write(HEADER, encode(header), db);
        set({ publicConfig, phase: 'locked' });
        await enter(keys, 'a', false, cipher);
      },

      mutate: recipe => active().mutate(recipe),
      putBlob: async (bytes, mime) => active().putBlob(bytes, mime),
      discardBlobs: async refs => active().discardBlobs(refs),
      getBlobBytes: async ref => active().getBlobBytes(ref),
      getBlobUrl: async ref => active().getBlobUrl(ref),
      syncNow: async () => active().syncNow(),

      saveDraft: async (key, value) => active().saveDraft(key, value),
      loadDraft: async key => active().loadDraft(key),
      clearDraft: async key => active().clearDraft(key),
      listDrafts: async () => active().listDrafts(),

      async saveIngested(ingested, visitId) {
        const current = active();
        const input = await prepareMedia(ingested, current.putBlob.bind(current));
        let id = '';
        current.mutate(draft => {
          id = addMedia(draft, { ...input, visitId }, get().me).id;
        });
        return current.index.media[id];
      },

      async commitFiles(changes) {
        active();
        await writable().commit(changes, '更新');
      },

      async listShareFiles(id) {
        active();
        const target = writable();
        if (!target.list || !/^[\w-]{22}$/.test(id)) throw new Error('请检查分享编号和仓库连接');
        return (await target.list('shares', id + '/')).map(file => file.path);
      },

      async storageUsage() {
        active();
        if (!backend.list) return null;
        const files = await backend.list('vault');
        return { files: files.length, bytes: files.reduce((sum, file) => sum + file.size, 0) };
      },

      async forgetDevice() {
        get().lock();
        clearLocal();
        set({ device: defaults });
        await closing;
        await clear(db);
      },

      setDevice(patch) {
        const device = { ...get().device, ...patch };
        saveSettings(device);
        set({ device });
      },

      async connectGitHub(conn) {
        const remote = new GitHubBackend(conn);
        const current = session;
        if (current) {
          // 先验证远端确实能用本库的密钥解密，再切换写入目标。
          await readIndex(current.keys, await remote.read('vault', INDEX, { fresh: true }));
          if (current !== session) throw new Error('请重新解锁后再连接');
          await saveConnection(current.keys.device, conn);
        } else if (get().phase !== 'no-vault') {
          throw new Error('请先解锁');
        }
        backend = remote;
        connection = conn;
        set({ github: repository(conn), canWrite: true });
        current?.setBackend(remote);
      },

      disconnectGitHub() {
        clearConnection();
        connection = null;
        backend = initialBackend;
        set({ github: null, canWrite: backend.writable });
        session?.setBackend(backend);
      },

      savePublicConfig(config) {
        return updatePublic(fresh => ({ ...config, featured: fresh.featured }));
      },

      async setFeatured(id, entry) {
        if (entry && entry.id !== id) throw new Error('首页陈列的分享编号不一致');
        await updatePublic(fresh => {
          const featured = fresh.featured.filter(item => item.id !== id);
          if (entry) featured.push(entry);
          return { ...fresh, featured };
        });
      },

      changePassphrase(current, next) {
        active();
        return get().setPassphraseFor(get().me!, current, next);
      },

      async setPassphraseFor(person, current, next) {
        const opened = active();
        const target = writable();
        strong(next);
        const previous = await target.read('vault', HEADER, { fresh: true });
        if (!previous) throw new Error('找不到解锁信息，请检查仓库');
        const old = decode<VaultHeader>(previous);
        const unlocked = await openKeyslots(old, current);
        let updated: VaultHeader;
        try {
          if (unlocked.person !== get().me || old.keyslots[0].id !== header?.keyslots[0].id) {
            throw new Error('请输入当前解锁人的口令');
          }
          // 两个密钥槽共用同一口令时，第二个人将无法用自己的身份解锁。
          const other = old.keyslots.filter(slot => slot.person !== person);
          if (other.length) {
            try {
              const duplicate = await openKeyslots({ schema: 1, keyslots: other }, next);
              wipe(duplicate.master);
              throw new Error('请选一个和对方不同的口令');
            } catch (error) {
              if (!(error instanceof WrongPassphraseError)) throw error;
            }
          }
          updated = await upsertKeyslotFor(old, person, unlocked.master, next);
        } finally {
          wipe(unlocked.master);
        }
        if (session !== opened) throw new Error('请先解锁');
        await target.commit([{ area: 'vault', path: HEADER, data: encode(updated) }], '更新', { [HEADER]: previous });
        header = updated;
        await write(HEADER, encode(updated), db);
        await del('remember', db);
        set({ remembered: false });
      },
    };
  });
}

export const useAppStore = createAtlasStore(import.meta.env.DEV ? new DevBackend() : new StaticBackend());

export function listShareFiles(id: string) {
  return useAppStore.getState().listShareFiles(id);
}
