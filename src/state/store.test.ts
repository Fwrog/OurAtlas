import 'fake-indexeddb/auto';
import { clear, del, entries, get, keys } from 'idb-keyval';
import { strFromU8, unzipSync } from 'fflate';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fromUtf8, utf8, WrongPassphraseError } from '../crypto';
import { setClockForTests } from '../model/clock';
import { addMedia, addVisit, createExperience, createWish, upsertVoice } from '../model/ops';
import type { BlobRef } from '../model/types';
import { MemoryBackend } from '../storage/memoryBackend';
import { blobPath, ConflictError, type StorageBackend } from '../storage/types';
import { exportArchive } from '../vault/export';
import { defaults, deviceDb } from './device';
import { createAtlasStore } from './store';
import { syncLabel } from './types';

const a = 'hualang-zhuye-mogui-jiguang-xiari';
const b = 'hefan-liushui-jinse-xiaolu-yinyue';
const names: [string, string] = ['山茶', '白鸽'];

beforeEach(async () => {
  const prefs = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    setItem: prefs.set.bind(prefs), getItem: prefs.get.bind(prefs), removeItem: prefs.delete.bind(prefs),
    get length() { return prefs.size; },
    key: (i: number) => [...prefs.keys()][i] ?? null,
  });
  await clear(deviceDb);
});
afterEach(() => {
  setClockForTests(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function fixture() {
  const backend = new MemoryBackend();
  const app = createAtlasStore(backend).getState;
  await Promise.all([app().boot(), app().boot()]);
  expect(app().phase).toBe('no-vault');
  await app().createVault({ names, passphrases: { a, b } });
  return { backend, app };
}

it('新库不公开姓名、时间或原件；断网重开可继续编辑，ZIP 优先原件且保留模糊时间', async () => {
  const { backend, app } = await fixture();
  const config = await backend.read('vault', 'public.json');
  expect(JSON.parse(fromUtf8(config!))).toEqual({ schema: 1, featured: [] });
  await expect(app().createVault({ names, passphrases: { a } })).rejects.toThrow('已经有一个库');
  let visit = '';
  app().mutate(d => {
    const story = createExperience(d, { title: '../看海\\/故事', time: { start: { value: '2024-03' } } }, 'a');
    visit = addVisit(d, story.id, {}, 'a').id;
  });
  const media = await app().saveIngested({
    kind: 'image', width: 100, height: 100, fileName: '../../原件.jpg', warnings: [], takenAtSource: 'unknown',
    thumb: { bytes: utf8('缩略图'), mime: 'image/jpeg' }, view: { bytes: utf8('预览图'), mime: 'image/jpeg' },
    orig: { bytes: utf8('原件'), mime: 'image/jpeg' },
  }, visit);
  expect(app().sync.pending).toBe(4);
  app().lock();
  expect(app().index).toBeNull();
  await expect(app().unlock('错误')).rejects.toBeInstanceOf(WrongPassphraseError);
  await app().unlock(b, { remember: true });
  expect(app().me).toBe('b');
  expect((await get('remember', deviceDb)).keys.index.extractable).toBe(false);

  const offline: StorageBackend = {
    kind: 'static', writable: false,
    read: async () => { throw new Error('离线'); },
    commit: vi.fn(),
  };
  const local = createAtlasStore(offline).getState;
  await local().boot();
  expect(local().sync.status).toBe('readonly');
  expect(local().index?.media[media.id].takenAt).toBeUndefined();
  expect(fromUtf8(await local().getBlobBytes(media.variants.view))).toBe('预览图');
  const zip = await exportArchive(local().index!, local().getBlobBytes);
  const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  const path = Object.keys(files).find(p => p.startsWith('photos/'))!;
  expect(path).toMatch(/^photos\/2024-03_[^./\\]+\.jpg$/);
  expect(strFromU8(files[path])).toBe('原件');
  expect(strFromU8(files['回忆录.md'])).toContain(path);
  expect(JSON.parse(strFromU8(files['ouratlas.json']))).toEqual(JSON.parse(JSON.stringify(local().index)));
  expect(offline.commit).not.toHaveBeenCalled();
  local().lock();

  await app().syncNow();
  expect(app().sync.status).toBe('idle');
  expect((await backend.list('vault', 'blobs/')).length).toBe(3);
  expect(new TextDecoder().decode((await backend.read('vault', 'index.enc'))!)).not.toContain('看海');
  await app().forgetDevice();
  expect(await get('remember', deviceDb)).toBeUndefined();
});

it('提交冲突会重读；上传时的新记录不会被旧快照覆盖', async () => {
  const { app, backend } = await fixture();
  app().mutate(d => { createWish(d, { title: '生日' }, 'a'); });
  const original = backend.commit.bind(backend);
  const commit = vi.spyOn(backend, 'commit')
    .mockRejectedValueOnce(new ConflictError())
    .mockImplementationOnce(async (...args) => {
      app().mutate(d => { createWish(d, { title: '下雪' }, 'b'); });
      await original(...args);
    });
  await app().syncNow();
  expect(commit).toHaveBeenCalledTimes(2);
  expect(app().sync.status).toBe('dirty');
  await app().syncNow();
  expect(app().index?.rev).toBe(2);
  expect(app().sync.pending).toBe(0);
  await app().forgetDevice();
  await app().unlock(a);
  expect(Object.values(app().index!.wishes).map(w => w.title).sort()).toEqual(['生日', '下雪'].sort());
  app().lock();
});

it('公开设置改动保留远端陈列，不把已撤销的分享重新写回', async () => {
  const { app, backend } = await fixture();
  const item = { id: 'old', key: 'revoked' };
  await app().setFeatured(item.id, item);
  const stale = app().publicConfig!;
  await backend.commit([{ area: 'vault', path: 'public.json', data: utf8('{"schema":1,"featured":[]}') }], '更新');
  await app().savePublicConfig({ ...stale, tagline: '海边' });
  expect(app().publicConfig?.featured).toEqual([]);
  app().lock();
});

it('更换口令只更新当前人的密钥槽，避免覆盖另一人的身份', async () => {
  const { app } = await fixture();
  const next = 'dengta-shanpo-xianhua-shuye-tingyu';
  await expect(app().changePassphrase(a, b)).rejects.toThrow('和对方不同');
  await app().changePassphrase(a, next);
  app().lock();
  await expect(app().unlock(a)).rejects.toBeInstanceOf(WrongPassphraseError);
  await app().unlock(next);
  expect(app().me).toBe('a');
  app().lock();
  await app().unlock(b);
  expect(app().me).toBe('b');
  app().lock();
});

it('忘掉这台设备会清掉本站点留在浏览器里的设置和提示，同域名下别的子路径不动', async () => {
  const { app } = await fixture();
  const url = 'https://tiles.example.com/{z}/{x}/{y}.png?key=SECRET';
  app().setDevice({ basemap: 'detail', detail: { provider: 'custom', url, coord: 'wgs84' }, geocoder: 'photon' });
  expect(localStorage.getItem('ouratlas:/:settings')).toContain('SECRET');
  localStorage.setItem('ouratlas:/:github', 'cipher');
  localStorage.setItem('ouratlas:/:last-person', 'a');
  localStorage.setItem('ouratlas:/:tidy-later:a', '[]');
  localStorage.setItem('ouratlas:/other/:settings', '{}');
  localStorage.setItem('theme', 'dark');
  await app().forgetDevice();
  const left = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
  expect(left.sort()).toEqual(['ouratlas:/other/:settings', 'theme']);
  expect(app().device).toEqual(defaults);
  expect(app().phase).toBe('locked');
});

const DAY = 86_400_000;
const local = (ref: BlobRef) => get<Uint8Array>(blobPath(ref.id), deviceDb);

function photoOf(visitId: string, ref: BlobRef) {
  return { kind: 'image' as const, visitId, width: 1, height: 1, takenAtSource: 'unknown' as const, variants: { thumb: ref, view: ref } };
}

it('草稿加密存在本机、按人分开；锁定后还在，忘记设备时清掉；未解锁时不能读写', async () => {
  const { app } = await fixture();
  const photo = await app().putBlob(utf8('草稿里的照片'), 'image/jpeg');
  const draft = { text: '今天一起把阳台的花换了盆', time: { value: '2026-11-08' }, photos: [{ variants: { thumb: photo } }] };
  await app().saveDraft('new:home', draft);
  await app().saveDraft('year:2021', { text: '那年夏天' });
  expect(await app().loadDraft('new:home')).toEqual(draft);
  expect(await app().loadDraft('place:none')).toBeUndefined();
  const secret = Buffer.from(utf8('阳台'));
  for (const [key, value] of await entries(deviceDb)) {
    expect(String(key)).not.toContain('阳台');
    const bytes = value instanceof Uint8Array ? value : value?.cipher instanceof Uint8Array ? value.cipher : null;
    if (bytes) expect(Buffer.from(bytes).includes(secret)).toBe(false);
    else expect(JSON.stringify(value ?? null)).not.toContain('阳台');
  }
  const list = await app().listDrafts();
  expect(list.map(item => item.key).sort()).toEqual(['new:home', 'year:2021']);
  expect(list.every(item => /^\d{4}-\d\d-\d\dT/.test(item.updatedAt))).toBe(true);
  await expect(app().saveDraft('带 空格', 1)).rejects.toThrow('草稿的名字');
  await expect(app().saveDraft('new:home', { file: new Uint8Array(1) })).rejects.toThrow('不能直接放文件');
  // 同一个 key 连续保存，后保存的生效。
  void app().saveDraft('year:2021', { text: '旧的' });
  await app().saveDraft('year:2021', { text: '新的' });
  expect(await app().loadDraft('year:2021')).toEqual({ text: '新的' });

  app().lock();
  await expect(app().loadDraft('new:home')).rejects.toThrow('请先解锁');
  await expect(app().saveDraft('new:home', {})).rejects.toThrow('请先解锁');
  await expect(app().listDrafts()).rejects.toThrow('请先解锁');
  // 另一个人在这台设备上解锁，看不到也读不到这份草稿。
  await app().unlock(b);
  expect(await app().listDrafts()).toEqual([]);
  expect(await app().loadDraft('new:home')).toBeUndefined();
  app().lock();
  await app().unlock(a);
  expect(await app().loadDraft('new:home')).toEqual(draft);
  await app().clearDraft('year:2021');
  expect(await app().loadDraft('year:2021')).toBeUndefined();
  expect((await app().listDrafts()).map(item => item.key)).toEqual(['new:home']);

  await app().forgetDevice();
  expect((await keys(deviceDb)).some(key => String(key).startsWith('draft:'))).toBe(false);
  await app().unlock(a);
  expect(await app().listDrafts()).toEqual([]);
  app().lock();
});

it('同步只上传被索引引用的照片；草稿引用的留在本机，没人要的 14 天后清掉', async () => {
  const { app, backend } = await fixture();
  let now = Date.parse('2026-12-01T00:00:00.000Z');
  setClockForTests(() => new Date(now).toISOString());
  const remote = async (ref: BlobRef) => (await backend.read('vault', blobPath(ref.id))) !== null;

  let visit = '';
  app().mutate(d => { visit = addVisit(d, createExperience(d, { title: '换盆' }, 'a').id, {}, 'a').id; });
  const used = await app().putBlob(utf8('写进索引的照片'), 'image/jpeg');
  const drafted = await app().putBlob(utf8('只在草稿里的照片'), 'image/jpeg');
  const orphan = await app().putBlob(utf8('没人要的照片'), 'image/jpeg');
  const removed = await app().putBlob(utf8('从草稿里移除的照片'), 'image/jpeg');
  app().mutate(d => { addMedia(d, photoOf(visit, used), 'a'); });
  expect(app().sync.pending).toBe(2);
  expect(syncLabel(app().sync.status)).toBe('只在这台设备上');
  await app().saveDraft('new:home', { photos: [{ thumb: drafted }] });
  // 立即丢弃只删没人要的：草稿里的、索引里的都留着。
  await app().discardBlobs([removed, drafted, used]);
  expect(await local(removed)).toBeUndefined();
  expect(await local(drafted)).toBeDefined();
  expect(await local(used)).toBeDefined();

  // 已经写进索引、还没同步的照片：锁定后过了很久再解锁，照样会上传，不会被当成过期暂存清掉。
  app().lock();
  now += 20 * DAY;
  await app().unlock(b);
  const fresh = await app().putBlob(utf8('刚放进来的照片'), 'image/jpeg');
  await app().syncNow();
  expect(await remote(used)).toBe(true);
  expect(await remote(drafted)).toBe(false);
  expect(await remote(orphan)).toBe(false);
  expect(await remote(fresh)).toBe(false);
  expect(app().sync.pending).toBe(0);
  expect(syncLabel(app().sync.status)).toBe('已收好');
  await vi.waitFor(async () => expect(await local(orphan)).toBeUndefined());
  // 另一个人的草稿也算引用：b 解锁时 a 的草稿照片照样留着。
  expect(await local(drafted)).toBeDefined();

  // 草稿清掉以后，下一次同步后的清理一并删掉；不到 14 天的暂存照片不动。
  app().lock();
  await app().unlock(a);
  await app().clearDraft('new:home');
  app().mutate(d => { createWish(d, { title: '去看海' }, 'a'); });
  await app().syncNow();
  await vi.waitFor(async () => expect(await local(drafted)).toBeUndefined());
  expect(await remote(drafted)).toBe(false);
  expect(await local(fresh)).toBeDefined();
  expect(await local(used)).toBeDefined();
  app().lock();
});

it('旧版只在检查点里记待上传的照片：升级后照样上传', async () => {
  const { app, backend } = await fixture();
  let visit = '';
  app().mutate(d => { visit = addVisit(d, createExperience(d, {}, 'a').id, {}, 'a').id; });
  const ref = await app().putBlob(utf8('照片'), 'image/jpeg');
  app().mutate(d => { addMedia(d, photoOf(visit, ref), 'a'); });
  app().lock();
  await app().unlock(a); // lock 之后等检查点写完
  app().lock();
  for (const key of await keys(deviceDb)) if (String(key).startsWith('staged:')) await del(key, deviceDb);
  await app().unlock(a);
  expect(app().sync.pending).toBe(2);
  await app().syncNow();
  expect(await backend.read('vault', blobPath(ref.id))).not.toBeNull();
  app().lock();
});

it('同一张照片同时被要只解密一次；锁定时收回全部 URL', async () => {
  const { app } = await fixture();
  const ref = await app().putBlob(utf8('照片'), 'image/jpeg');
  const create = vi.spyOn(URL, 'createObjectURL');
  const revoke = vi.spyOn(URL, 'revokeObjectURL');
  const [x, y] = await Promise.all([app().getBlobUrl(ref), app().getBlobUrl(ref)]);
  expect(x).toBe(y);
  expect(await app().getBlobUrl(ref)).toBe(x);
  expect(create).toHaveBeenCalledTimes(1);
  app().lock();
  expect(revoke).toHaveBeenCalledWith(x);
  await expect(app().getBlobUrl(ref)).rejects.toThrow('请先解锁');
});

it('导入时读到的原始时间写进 takenAtFile，文件名的弱建议不进库；回忆录写出重要时刻和随手记', async () => {
  const { app } = await fixture();
  let visit = '';
  app().mutate(d => {
    const story = createExperience(d, { time: { start: { value: '2019-06-14' } }, moment: { label: '第一次躲雨' } }, 'a');
    upsertVoice(d, { kind: 'experience', id: story.id }, 'a', '本来只是想等雨停。\n后来书店关门了。');
    visit = addVisit(d, story.id, {}, 'a').id;
    const note = createExperience(d, { time: { start: { value: '2026-11-08' } } }, 'b');
    upsertVoice(d, { kind: 'experience', id: note.id }, 'b', '今天一起把阳台的花换了盆');
  });
  const media = await app().saveIngested({
    kind: 'image', width: 1, height: 1, fileName: 'IMG_20190614_174200.jpg', warnings: ['提示'],
    takenAt: { value: '2019-06-14T17:42', approx: true }, takenAtSource: 'file',
    takenAtFile: { value: '2019-06-14T17:42', approx: true }, fileNameHint: { value: '2019-06-14', approx: true },
    thumb: { bytes: utf8('缩略图'), mime: 'image/jpeg' }, view: { bytes: utf8('预览图'), mime: 'image/jpeg' },
  }, visit);
  expect(media.takenAtFile).toEqual({ value: '2019-06-14T17:42', approx: true });
  expect(media).not.toHaveProperty('fileNameHint');
  expect(media).not.toHaveProperty('warnings');
  const zip = await exportArchive(app().index!, app().getBlobBytes);
  const memoir = strFromU8(unzipSync(new Uint8Array(await zip.arrayBuffer()))['回忆录.md']);
  expect(memoir).toContain('## 本来只是想等雨停。\n\n2019 年');
  expect(memoir).toContain('重要时刻：第一次躲雨');
  expect(memoir).toContain('## 今天一起把阳台的花换了盆');
  app().lock();
});
