/**
 * 契约文件：应用状态（zustand）。实现见 src/state/store.ts，底层会话逻辑见 src/vault/。
 * 界面只通过这里读写数据，不直接接触加密与存储。
 */
import type { AtlasIndex, BlobRef, Media, PersonId, PublicConfig } from '../model/types';
import type { IngestedMedia } from '../media/types';
import type { FileChange } from '../storage/types';

export type SessionPhase =
  /** 正在读取 vault.json / public.json */
  | 'booting'
  /** 站点上还没有库：进入初次设置 */
  | 'no-vault'
  | 'locked'
  | 'unlocked';

export interface SyncState {
  status:
    | 'idle' // 全部已保存到仓库
    | 'dirty' // 有改动只保存在这台设备上，等待同步
    | 'syncing'
    | 'error' // 同步失败：会自动隔一阵再试（最长 5 分钟一次），编辑后或重新联网时会提前再试
    | 'readonly'; // 没有可写后端：能看，改动只留在本机
  /** 等待上传的文件数（被索引引用、还只在这台设备上的照片，加上没同步的索引本身）。 */
  pending: number;
  lastSyncedAt?: string;
  error?: string;
}

const syncLabels: Record<SyncState['status'], string> = {
  dirty: '只在这台设备上',
  syncing: '正在寄往仓库',
  idle: '已收好',
  error: '没能同步，稍后会再试',
  readonly: '这台设备只能看',
};

/** 同步状态的短说法，给页面直接显示。具体原因在 SyncState.error 里。 */
export function syncLabel(status: SyncState['status']): string {
  return syncLabels[status];
}

/** 一份保存在这台设备上的草稿。 */
export interface DraftInfo {
  key: string;
  /** 最近一次保存的时间（ISO，UTC）。 */
  updatedAt: string;
}

export interface GitHubConnection {
  owner: string;
  repo: string;
  branch: string;
  /** 明文 token 只在内存里；落盘时用库密钥加密。 */
  token: string;
}

export type DetailBasemap =
  | { provider: 'openfreemap' }
  | { provider: 'osm' }
  | { provider: 'amap' }
  | { provider: 'custom'; url: string; coord: 'wgs84' | 'gcj02'; attribution?: string };

/** 只保存在这台设备上的偏好（localStorage），不进库。 */
export interface DeviceSettings {
  /** 解锁后的地图默认用哪种底图。 */
  basemap: 'paper' | 'detail';
  detail: DetailBasemap;
  /** 地名搜索服务；'off' = 不向任何第三方发送搜索词。 */
  geocoder: 'off' | 'photon' | 'nominatim';
  /** 上传时是否保留原始文件。 */
  keepOriginal: boolean;
}

export interface CreateVaultInput {
  names: [string, string];
  /** 两个人各自的口令；也可以只设一个（两人共用），此时 b 省略。 */
  passphrases: { a: string; b?: string };
  since?: string;
}

export interface AppState {
  phase: SessionPhase;
  publicConfig: PublicConfig | null;
  /** 解锁的是谁（由密钥槽决定）。 */
  me: PersonId | null;
  /** 不可变快照；每次 mutate 后替换为新对象。未解锁时为 null。 */
  index: AtlasIndex | null;
  sync: SyncState;
  /** 是否存在可写后端（dev 或已连接的 GitHub）。 */
  canWrite: boolean;
  device: DeviceSettings;
  github: Omit<GitHubConnection, 'token'> | null;

  boot(): Promise<void>;
  /** 口令错误时抛 WrongPassphraseError。 */
  unlock(passphrase: string, opts?: { remember?: boolean }): Promise<void>;
  lock(): void;
  createVault(input: CreateVaultInput): Promise<void>;

  /** 用 immer 风格修改库：改动立即生效并写入本机暂存，随后自动排队同步。 */
  mutate(recipe: (draft: AtlasIndex) => void): void;
  /**
   * 加密一个文件放进本机暂存区，返回引用。
   * 暂存的文件只有被索引引用（mutate 写进某个 Media 或头像）之后，才会在同步时上传；
   * 只被草稿引用的留在本机，等草稿写进库；既不被索引也不被任何草稿引用的，14 天后自动清理。
   */
  putBlob(bytes: Uint8Array, mime: string): Promise<BlobRef>;
  /**
   * 立刻删掉用不上的暂存文件（例如草稿里移除了一张照片）。只删「还没上传、不被索引引用、
   * 不被任何已保存草稿引用」的，其余的忽略，所以传多了也安全。草稿里移除照片时，先 saveDraft 再调用它。
   */
  discardBlobs(refs: readonly BlobRef[]): Promise<void>;
  /** 把导入管线的结果存入库并挂到某次到访上，返回新建的 Media。 */
  saveIngested(ingested: IngestedMedia, visitId: string): Promise<Media>;
  /**
   * 解密并返回 object URL。调用方不要 revoke：缓存会自己收回。
   * 缩略图这类小文件（小于约 600 KB）最多留 400 个，大图和视频只留最近用过的 12 个；
   * 挤出去的 URL 约 30 秒后才 revoke（同类待收回的超过上限时会提前），不会打断正在加载的图。
   * 同一个 ref 再调用一次总能拿到可用的 URL，所以重新挂载的组件应当重新调用，不要长期保存旧 URL；
   * 极少数情况下 <img> 报错时，再调用一次即可。锁定时全部立即 revoke。
   */
  getBlobUrl(ref: BlobRef): Promise<string>;
  getBlobBytes(ref: BlobRef): Promise<Uint8Array>;

  /**
   * 设备草稿：只存在这台设备上，用库的密钥加密后放进 IndexedDB，设备上不留明文。
   * 按库、按人隔离：共用一台设备时，各自只看得到自己解锁时写的草稿（草稿里的话保存时会算作 me 写的）。
   * 锁定不会清掉草稿，下次解锁还能接着写；「忘记这台设备」会清掉。未解锁时调用会抛错。
   *
   * key 只用字母、数字和 : . _ -（例如 "new:home"、"place:<placeId>"、"edit:<experienceId>"、"year:2021"），
   * 它以明文作为存储键，不要把标题、地名这类内容放进 key。
   * value 必须能转成 JSON；照片先 putBlob（或 prepareMedia），草稿里只放返回的 BlobRef 原样对象，
   * 这样同步和清理才认得出这张照片还在被草稿用着。直接放 File、Uint8Array 会抛错。
   * 同一个 key 的保存按调用顺序生效，后保存的覆盖先保存的。
   */
  saveDraft(key: string, value: unknown): Promise<void>;
  /** 没有这份草稿时返回 undefined；草稿已经损坏时会清掉它并抛出说明。 */
  loadDraft<T>(key: string): Promise<T | undefined>;
  clearDraft(key: string): Promise<void>;
  /** 这台设备上本库的全部草稿，最近保存的在前。 */
  listDrafts(): Promise<DraftInfo[]>;

  syncNow(): Promise<void>;

  /**
   * 直接向后端提交一组文件（分享包的发布、更新与撤销用；不经过暂存区）。
   * 没有可写后端时抛 ReadOnlyError。提交说明固定为不含内容的通用文字。
   */
  commitFiles(changes: FileChange[]): Promise<void>;
  /** 当前库占用（密文文件数与字节数）；后端不支持列举时返回 null。 */
  storageUsage(): Promise<{ files: number; bytes: number } | null>;
  /** 这台设备上是否保存了免口令解锁用的密钥。 */
  remembered: boolean;
  /** 清除这台设备上保存的密钥、令牌、设备设置、暂存区与缓存，并回到锁定状态。 */
  forgetDevice(): Promise<void>;

  setDevice(patch: Partial<DeviceSettings>): void;
  connectGitHub(conn: GitHubConnection): Promise<void>;
  disconnectGitHub(): void;
  savePublicConfig(config: PublicConfig): Promise<void>;
  /** 单独增删首页陈列，保留另一人刚修改的公开内容。 */
  setFeatured(id: string, entry?: PublicConfig['featured'][number]): Promise<void>;
  /** 需要当前口令以取得主密钥。 */
  changePassphrase(current: string, next: string): Promise<void>;
  /** 为另一个人新增/替换口令。 */
  setPassphraseFor(person: PersonId, current: string, next: string): Promise<void>;
}
