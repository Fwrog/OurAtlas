import { ConflictError, type Area, type ExpectedVault } from './types.ts';

/** 所有路径都来自确定的存储布局，不接受原始文件名或任意仓库路径。 */
export function isStorePath(area: Area, path: string): boolean {
  return area === 'vault'
    ? /^(?:vault\.json|public\.json|index\.enc|blobs\/[0-9a-f]{2}\/[0-9a-f]{32}\.enc)$/.test(path)
    : /^[\w-]{22}\/(?:meta\.json|manifest\.enc|[0-9a-f]{32}\.enc)$/.test(path);
}

export function storePath(area: Area, path: string): string {
  if (!isStorePath(area, path)) throw new Error('存储路径不正确');
  return `${area}/${path}`;
}

export async function checkBase(expected: ExpectedVault, read: (path: string) => Promise<Uint8Array | null>) {
  for (const [path, base] of Object.entries(expected)) {
    const current = await read(path);
    if (base === null ? current !== null
      : current === null || base.length !== current.length || base.some((byte, i) => byte !== current[i])) {
      throw new ConflictError();
    }
  }
}
