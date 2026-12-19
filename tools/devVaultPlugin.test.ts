import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
import { expect, it, vi } from 'vitest';
import { encryptBytes, generateShareKey, importShareKey } from '../src/crypto';
import { DevBackend } from '../src/storage/devBackend';
import { ConflictError, type FileChange } from '../src/storage/types';
import { devVaultPlugin } from './devVaultPlugin';

it('开发服务器拒绝私密目录与跨站写入，提交时校验版本', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ouratlas-server-'));
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [devVaultPlugin()],
    server: { host: '127.0.0.1', port: 0 },
  });
  try {
    for (const name of ['media', '.secrets']) {
      await mkdir(join(root, name));
      await writeFile(join(root, name, 'private.jpg'), 'private fixture');
    }
    await server.listen();
    const base = server.resolvedUrls!.local[0];
    const origin = new URL(base).origin;
    const request = globalThis.fetch;
    vi.stubGlobal('fetch', (path: string, init: RequestInit) => request(new URL(path, base), {
      ...init, headers: { origin },
    }));
    for (const path of ['media/private.jpg', 'media/private.jpg?raw', '.secrets/private.jpg']) {
      expect((await fetch(path)).ok).toBe(false);
    }
    const foreign = await request(base + '__dev/fs/vault', { method: 'PUT', headers: { origin: 'https://example.com' } });
    expect(foreign.status).toBe(403);
    const dev = new DevBackend();
    const data = await encryptBytes(await importShareKey(generateShareKey()), new Uint8Array([1, 2, 3]), 'index');
    const change: FileChange = { area: 'vault', path: 'index.enc', data };
    await expect(dev.commit([{ ...change, data: new TextEncoder().encode('plain') }], '更新', { 'index.enc': null })).rejects.toThrow();
    await dev.commit([change], '更新', { 'index.enc': null });
    await expect(dev.commit([change], '更新', { 'index.enc': null })).rejects.toBeInstanceOf(ConflictError);
    expect(await dev.read('vault', 'index.enc')).toEqual(change.data);
    expect(await dev.list('vault')).toEqual([{ path: 'index.enc', size: data.byteLength }]);
    await expect(dev.commit([{ ...change, path: '../secret' }], '更新')).rejects.toThrow('400');
  } finally {
    vi.unstubAllGlobals();
    await server.close();
    if (resolve(root).startsWith(resolve(tmpdir(), 'ouratlas-server-'))) await rm(root, { recursive: true });
  }
}, 15000);
