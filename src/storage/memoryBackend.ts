import { checkBase } from './paths';
import { ConflictError } from './types';
import type { Area, ExpectedVault, FileChange, ReadOptions, StorageBackend } from './types';

export class MemoryBackend implements StorageBackend {
  readonly kind = 'memory';
  readonly writable = true;
  private files = new Map<string, Uint8Array>();

  async read(area: Area, path: string, _opts?: ReadOptions) {
    return this.files.get(`${area}/${path}`)?.slice() ?? null;
  }

  async commit(changes: FileChange[], _message: string, expected?: ExpectedVault) {
    const snapshot = this.files;
    if (expected) await checkBase(expected, path => this.read('vault', path));
    if (this.files !== snapshot) throw new ConflictError();
    const next = new Map(snapshot);
    for (const { area, path, data } of changes) {
      const key = `${area}/${path}`;
      if (data) next.set(key, data.slice());
      else next.delete(key);
    }
    this.files = next;
  }

  async list(area: Area, prefix = '') {
    return Array.from(this.files)
      .filter(([key]) => key.startsWith(`${area}/${prefix}`))
      .map(([key, data]) => ({ path: key.slice(area.length + 1), size: data.length }));
  }
}
