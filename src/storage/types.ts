/**
 * 契约文件：存储后端。实现见 staticBackend / githubBackend / devBackend / memoryBackend。
 *
 * 两个「区域」对应两处存放位置：
 *   vault  → main 分支的 vault/ 目录（保留历史；内容全部是密文，除 vault.json / public.json）
 *   shares → 独立的 shares 分支（每次提交都是无父提交并强制更新，不保留历史，撤销才算数）
 * 站点上它们分别位于 <base>vault/… 与 <base>shares/…。
 */

export type Area = 'vault' | 'shares';

export interface FileChange {
  area: Area;
  /** 区域内的相对路径，例如 "index.enc"、"blobs/ab/ab12….enc"、"<shareId>/manifest.enc" */
  path: string;
  /** null = 删除 */
  data: Uint8Array | null;
}

export interface ReadOptions {
  /** true = 绕过 CDN / 浏览器缓存，尽量读到最新（GitHub 后端走 API）。 */
  fresh?: boolean;
}

/** 写入前核对本次编辑所依据的 vault 文件。null 表示创建时必须不存在。 */
export type ExpectedVault = Record<string, Uint8Array | null>;

export interface StorageBackend {
  readonly kind: 'static' | 'github' | 'dev' | 'memory';
  readonly writable: boolean;
  /** 找不到返回 null；其他错误抛出。 */
  read(area: Area, path: string, opts?: ReadOptions): Promise<Uint8Array | null>;
  /**
   * 原子提交一组改动（同一区域内原子；跨区域按 vault → shares 的顺序分别提交）。
   * vault 区域：若远端在此期间前进了，抛出 ConflictError，调用方应重新读取、合并后重试。
   * 提交说明必须是不含内容的通用文字（仓库可能是公开的）。
   */
  commit(changes: FileChange[], message: string, expectedVault?: ExpectedVault): Promise<void>;
  /** 列出某区域下的文件（用于容量统计与清理）；不支持时可不实现。 */
  list?(area: Area, prefix?: string): Promise<{ path: string; size: number }[]>;
}

export class ConflictError extends Error {
  constructor(message = '远端已有更新') {
    super(message);
    this.name = 'ConflictError';
  }
}

export class ReadOnlyError extends Error {
  constructor(message = '当前无法保存：还没有连接可写入的仓库') {
    super(message);
    this.name = 'ReadOnlyError';
  }
}

export function blobPath(blobId: string): string {
  return `blobs/${blobId.slice(0, 2)}/${blobId}.enc`;
}

export const VAULT_HEADER_PATH = 'vault.json';
export const VAULT_INDEX_PATH = 'index.enc';
export const PUBLIC_CONFIG_PATH = 'public.json';
