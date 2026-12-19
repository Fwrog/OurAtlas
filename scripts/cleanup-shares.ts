/**
 * 仅 CI 使用：将允许发布的文件放入 dist，标准输出只写已过期的分享目录名。
 * 不复制工作树本身（包含 .git），不把未选中的文件带进发布包。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { assertCipherHeader } from '../src/crypto/cipher';
import { nowIso } from '../src/model/clock';
import type { PublicConfig, ShareMeta } from '../src/model/types';
import { listLocal, readLocal } from '../src/storage/localFiles';

const now = Date.parse(nowIso());
const shares = await listLocal('_shares', 'shares');
const active = new Set<string>();
for (const { path } of shares) {
  if (!path.endsWith('/meta.json')) continue;
  const id = path.split('/')[0];
  const data = await readLocal('_shares', 'shares', path);
  if (!data) throw new Error('分享目录在读取期间发生了变化');
  const meta: ShareMeta = JSON.parse(data.toString('utf8'));
  const expiry = meta.expiresAt === undefined ? Infinity : Date.parse(meta.expiresAt);
  if (meta.schema !== 1 || Number.isNaN(expiry) || Object.keys(meta).some(k => k !== 'schema' && k !== 'expiresAt')) {
    throw new Error('分享的公开信息格式不正确，已停止发布');
  }
  if (expiry <= now) console.log(id);
  else active.add(id);
}

async function stage(area: 'vault' | 'shares', path: string) {
  const target = join('dist', area, path);
  const data = await readLocal(area === 'shares' ? '_shares' : 'vault', area, path);
  if (!data) throw new Error('发布期间文件发生变化，请重新构建');
  if (path.endsWith('.enc')) assertCipherHeader(data);
  await mkdir(dirname(target), { recursive: true });
  if (area === 'vault' && path === 'public.json') {
    const config: PublicConfig = JSON.parse(data.toString('utf8'));
    config.featured = config.featured.filter(item => active.has(item.id));
    await writeFile(target, JSON.stringify(config));
  } else {
    await writeFile(target, data);
  }
}

for (const { path } of shares) {
  if (active.has(path.split('/')[0])) await stage('shares', path);
}
for (const { path } of await listLocal('vault', 'vault')) {
  await stage('vault', path);
}
