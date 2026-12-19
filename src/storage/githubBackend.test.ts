import { afterEach, expect, it, vi } from 'vitest';
import { encryptBytes, generateShareKey, importShareKey } from '../crypto';
import { GitHubBackend } from './githubBackend';
import { ConflictError } from './types';

const github = new GitHubBackend({ owner: 'owner', repo: 'sample', branch: 'main', token: 'test-only' });
afterEach(() => vi.unstubAllGlobals());

it('按提交快照核对远端索引；基线不同不创建任何 Git 对象', async () => {
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json({ object: { sha: 'head' } }))
    .mockResolvedValueOnce(new Response(new Uint8Array([2])));
  vi.stubGlobal('fetch', request);
  const data = await encryptBytes(await importShareKey(generateShareKey()), new Uint8Array([3]), 'index');
  await expect(github.commit([{ area: 'vault', path: 'index.enc', data }], '更新', {
    'index.enc': new Uint8Array([1]),
  })).rejects.toBeInstanceOf(ConflictError);
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1][0]).toMatch(/\/contents\/vault\/index.enc\?ref=head$/);
});

it('主分支保留历史，分享分支只保留无父提交；提交消息不包含内容', async () => {
  const writes: { path: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname.split('/git/')[1];
    if (init.method === 'GET') return Response.json({ object: { sha: 'head' }, tree: { sha: 'base' } });
    writes.push({ path, body: JSON.parse(String(init.body)) });
    return Response.json({ sha: path });
  });
  await github.commit([
    { area: 'vault', path: 'public.json', data: new Uint8Array([1]) },
    { area: 'shares', path: 'a'.repeat(22) + '/meta.json', data: null },
  ], '私人标题');
  expect(writes.filter(w => w.path === 'commits').map(w => w.body)).toEqual([
    { message: '更新', tree: 'trees', parents: ['head'] },
    { message: '更新', tree: 'trees', parents: [] },
  ]);
  expect(writes.filter(w => w.path.startsWith('refs/'))).toEqual([
    { path: 'refs/heads/main', body: { sha: 'commits', force: false } },
    { path: 'refs/heads/shares', body: { sha: 'commits', force: true } },
  ]);
});
