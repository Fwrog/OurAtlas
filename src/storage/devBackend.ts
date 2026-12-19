import { toBytes } from '../crypto/encoding';
import { StaticBackend } from './staticBackend';
import { ConflictError, type Area, type ExpectedVault, type FileChange } from './types';

export class DevBackend extends StaticBackend {
  readonly kind = 'dev';
  readonly writable = true;

  async commit(changes: FileChange[], _message: string, expected?: ExpectedVault) {
    for (const area of ['vault', 'shares'] as const) {
      const files = changes.filter(file => file.area === area);
      if (!files.length) continue;
      const body = new FormData();
      const append = (path: string, data: Uint8Array | null) =>
        body.append(path, data === null ? 'absent' : new Blob([toBytes(data)]));
      if (area === 'vault' && expected) {
        for (const [path, data] of Object.entries(expected)) append('?' + path, data);
      }
      for (const file of files) append(file.path, file.data);
      const response = await fetch(`./__dev/fs/${area}`, { method: 'PUT', body });
      if (response.status === 409) throw new ConflictError();
      if (!response.ok) throw new Error(`写入本地文件失败（${response.status}），请检查开发服务器`);
    }
  }

  async list(area: Area, prefix = '') {
    const response = await fetch(`./__dev/fs/${area}`);
    if (!response.ok) throw new Error('读取本地存储用量失败');
    const files: { path: string; size: number }[] = await response.json();
    return files.filter(item => item.path.startsWith(prefix));
  }
}
