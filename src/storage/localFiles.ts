/** Node 专用：开发服务器与 CLI 共用同一把锁、同一套乐观并发检查。 */
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { assertCipherHeader } from '../crypto/cipher.ts';
import { checkBase, isStorePath } from './paths.ts';
import { ConflictError, type Area, type ExpectedVault, type FileChange } from './types.ts';

async function checkPath(directory: string, area: Area, path: string) {
  if (!isStorePath(area, path)) throw new Error('文件路径不正确');
  let current = directory;
  for (const segment of ['', ...path.split('/')]) {
    current = join(current, segment);
    try {
      if ((await lstat(current)).isSymbolicLink()) throw new Error('库目录中不支持符号链接');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') break;
      throw error;
    }
  }
}

export async function readLocal(directory: string, area: Area, path: string) {
  await checkPath(directory, area, path);
  try {
    return await readFile(join(directory, path));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export async function listLocal(directory: string, area: Area) {
  let entries: string[];
  try {
    entries = await readdir(directory, { recursive: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const files = [];
  for (const entry of entries) {
    const path = entry.replaceAll('\\', '/');
    if (!isStorePath(area, path)) continue;
    await checkPath(directory, area, path);
    files.push({ path, size: (await stat(join(directory, path))).size });
  }
  return files;
}

export async function commitLocal(
  directory: string, area: Area, changes: FileChange[], expected?: ExpectedVault,
): Promise<void> {
  const seen = new Set<string>();
  for (const file of changes) {
    if (file.area !== area || seen.has(file.path)) throw new Error('批次中包含错误或重复的文件');
    if (file.data && file.path.endsWith('.enc')) assertCipherHeader(file.data);
    await checkPath(directory, area, file.path);
    seen.add(file.path);
  }
  await mkdir(directory, { recursive: true });
  const lock = join(directory, '.ouratlas.lock');
  try {
    await mkdir(lock);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new ConflictError('另一次写入还未完成，稍后再试');
    }
    throw error;
  }
  const rollback: Array<() => Promise<void>> = [];
  let keepBackup = false;
  try {
    if (expected) await checkBase(expected, path => readLocal(directory, area, path));
    // 文件先全部落盘，再替换。最后切换索引和密钥槽，避免读者引用尚未写好的文件。
    const order = (file: FileChange) => file.path === 'vault.json' ? 2 : /^(index\.enc|.+\/meta\.json)$/.test(file.path) ? 1 : 0;
    const sorted = changes.slice().sort((a, b) => order(a) - order(b));
    const stage = await mkdtemp(join(lock, 'stage-'));
    for (const [i, file] of sorted.entries()) {
      if (file.data) await writeFile(join(stage, String(i)), file.data);
    }
    for (const [i, file] of sorted.entries()) {
      const dest = join(directory, file.path);
      const backup = join(stage, i + '.old');
      await mkdir(dirname(dest), { recursive: true });
      let exists = true;
      try {
        await copyFile(dest, backup);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        exists = false;
      }
      if (file.data) await rename(join(stage, String(i)), dest);
      else if (exists) await unlink(dest);
      else continue;
      rollback.push(() => exists ? rename(backup, dest) : unlink(dest));
    }
  } catch (error) {
    keepBackup = true;
    for (const undo of rollback.reverse()) await undo();
    keepBackup = false;
    throw error;
  } finally {
    // 仅清理本次新建的锁目录；若回滚受阻，保留旧文件。
    if (!keepBackup) await rm(lock, { recursive: true });
  }
}
