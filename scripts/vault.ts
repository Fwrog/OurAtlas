import { basename, extname, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import {
  createKeyslot, decryptJson, deriveVaultKeys, encryptBytes, encryptJson, generateMasterKey,
  normalizePassphrase, openKeyslots, passphraseStrength, randomHex, utf8, wipe,
} from '../src/crypto';
import { nowIso } from '../src/model/clock';
import { addMedia, addVisit, createExperience } from '../src/model/ops';
import { emptyIndex, type AtlasIndex, type VaultHeader } from '../src/model/types';
import { commitLocal, readLocal } from '../src/storage/localFiles';
import { blobPath, type FileChange } from '../src/storage/types';
import { prepareMedia } from '../src/vault/media';
import { importMedia } from './importMedia';

const directory = resolve('vault');
const usage = '用法：npm run vault -- init [称呼一 称呼二]\n      npm run vault -- import 文件 [文件…]';

// 口令不经命令行参数、命令历史或 ffmpeg 子进程。
async function password(confirm: boolean) {
  const provided = process.env.OURATLAS_PASSPHRASE;
  delete process.env.OURATLAS_PASSPHRASE;
  if (provided) return provided;
  if (!process.stdin.isTTY) throw new Error('请在终端输入口令，或通过 OURATLAS_PASSPHRASE 环境变量传入。');
  const output = new Writable({ write(_data, _encoding, done) { done(); } });
  const io = createInterface({ input: process.stdin, output, terminal: true });
  const controller = new AbortController();
  io.on('SIGINT', () => controller.abort());
  const ask = (prompt: string) => {
    process.stderr.write(prompt);
    return io.question('', { signal: controller.signal });
  };
  try {
    const value = await ask('输入口令（不显示）：');
    if (confirm && normalizePassphrase(value) !== normalizePassphrase(await ask('\n再输入一次：'))) {
      throw new Error('两次口令不一致，尚未创建库。');
    }
    return value;
  } finally {
    io.close();
    process.stderr.write('\n');
  }
}

async function init(names: string[]) {
  if ((names.length !== 0 && names.length !== 2) || names.some(name => !name.trim())) throw new Error(usage);
  if (await readLocal(directory, 'vault', 'vault.json')) throw new Error('已经有库了。请直接导入，不要重复初始化。');
  const secret = await password(true);
  const strength = passphraseStrength(secret, names);
  if (!strength.ok) throw new Error(strength.hint);
  const index = emptyIndex(nowIso(), names.length ? [names[0].trim(), names[1].trim()] : undefined);
  const master = generateMasterKey();
  try {
    const header: VaultHeader = { schema: 1, keyslots: [await createKeyslot(master, secret, 'a')] };
    const keys = await deriveVaultKeys(master);
    await commitLocal(directory, 'vault', [
      { area: 'vault', path: 'vault.json', data: utf8(JSON.stringify(header)) },
      { area: 'vault', path: 'public.json', data: utf8(JSON.stringify({ schema: 1, featured: [] })) },
      { area: 'vault', path: 'index.enc', data: await encryptJson(keys.index, index, 'index') },
    ], { 'vault.json': null, 'index.enc': null, 'public.json': null });
  } finally {
    wipe(master);
  }
  console.log('本地加密库已创建。请保存好口令。');
}

async function importFiles(files: string[]) {
  if (!files.length) throw new Error(usage);
  const header = await readLocal(directory, 'vault', 'vault.json');
  const base = await readLocal(directory, 'vault', 'index.enc');
  if (!header || !base) throw new Error('还没有完整的库。请先在网页创建或运行 npm run vault -- init。');
  const { master, person } = await openKeyslots(JSON.parse(header.toString('utf8')), await password(false));
  const keys = await deriveVaultKeys(master).finally(() => wipe(master));
  const index = await decryptJson<AtlasIndex>(keys.index, base, 'index');
  if (index.schema !== 1) throw new Error('不支持这个版本的库，未写入文件。');

  const changes: FileChange[] = [];
  for (const [i, file] of files.entries()) {
    console.log(`正在处理 ${i + 1}/${files.length}`);
    const media = await prepareMedia(await importMedia(file), async (bytes, mime) => {
      const id = randomHex();
      const data = await encryptBytes(keys.blob, bytes, `blob:${id}`);
      changes.push({ area: 'vault', path: blobPath(id), data });
      return { id, size: bytes.length, mime };
    });
    // 同时选择的文件不一定属于同一次到访。时间由媒体推断，地点留给本人确认。
    const exp = createExperience(index, { title: basename(file, extname(file)) }, person);
    const visit = addVisit(index, exp.id, {}, person);
    addMedia(index, { ...media, visitId: visit.id }, person);
  }
  index.rev++;
  changes.push({ area: 'vault', path: 'index.enc', data: await encryptJson(keys.index, index, 'index') });
  await commitLocal(directory, 'vault', changes, { 'vault.json': header, 'index.enc': base });
  console.log(`已在本地加密保存 ${files.length} 段回忆，原件已保留。`);
}

try {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'init') await init(args);
  else if (command === 'import') await importFiles(args);
  else throw new Error(usage);
} catch (error) {
  console.error(error instanceof Error ? error.message : '处理失败，请检查输入文件。');
  process.exitCode = 1;
}
