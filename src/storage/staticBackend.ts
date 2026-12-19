import { storePath } from './paths';
import { ReadOnlyError, type Area, type FileChange, type ReadOptions, type StorageBackend } from './types';

export class StaticBackend implements StorageBackend {
  readonly kind: StorageBackend['kind'] = 'static';
  readonly writable: boolean = false;

  constructor(private readonly base = './') {}

  async read(area: Area, path: string, opts?: ReadOptions): Promise<Uint8Array | null> {
    const response = await fetch(this.base + storePath(area, path), {
      cache: opts?.fresh ? 'no-store' : 'no-cache',
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`读取文件失败（${response.status}），请检查站点连接`);
    return new Uint8Array(await response.arrayBuffer());
  }

  async commit(_changes: FileChange[], _message: string): Promise<void> {
    throw new ReadOnlyError();
  }
}
