import { afterEach, expect, it, vi } from 'vitest';
import { fromUtf8, generateShareKey, randomId, toBytes, utf8 } from '@/crypto';
import { setClockForTests } from '@/model/clock';
import { addMedia, addVisit, createExperience } from '@/model/ops';
import { emptyIndex, type Share } from '@/model/types';
import { buildShareFiles, shareUrl } from './bundle';
import { openShare, ShareExpiredError, ShareKeyError, ShareMissingError } from './open';
import { planShare } from './redact';

vi.mock('@/media', async importOriginal => ({
  ...await importOriginal<typeof import('@/media')>(),
  reencodeImage: async (_: Uint8Array, mime: string, edge: number) => ({ mime, bytes: utf8('clean-' + edge) }),
}));

afterEach(() => {
  setClockForTests(null);
  vi.unstubAllGlobals();
});

function fixture(kind: 'image' | 'video') {
  const now = '2024-05-01T12:00:00.000Z';
  setClockForTests(() => now);
  const index = emptyIndex(now);
  const visit = addVisit(index, createExperience(index, {}).id);
  const thumb = { id: 'private-thumb', size: 123, mime: 'image/jpeg' };
  const view = { id: 'private-view', size: 456, mime: kind === 'image' ? 'image/jpeg' : 'video/mp4' };
  const media = addMedia(index, {
    kind, width: 800, height: 400, visitId: visit.id, variants: { thumb, view }, takenAtSource: 'unknown',
  });
  const share: Share = {
    id: randomId(), key: generateShareKey(), audience: 'link', createdAt: now, updatedAt: now,
    expiresAt: '2024-05-03T00:00:00.000Z', title: '五月',
    items: { mediaIds: [media.id], experienceIds: [], albumIds: [] },
    options: { date: 'hidden', location: 'hidden', includeCaptions: false, includeText: false, showPlaceNames: false },
  };
  return { share, plan: planShare(index, share) };
}

it('公开文件只有期限与版本；访客用独立密钥打开新编码的媒体，密钥只在链接片段中', async () => {
  const { share, plan } = fixture('image');
  vi.stubGlobal('location', { href: 'https://example.test/ouratlas/?old#/shares' });
  expect(shareUrl(share)).toBe(`https://example.test/ouratlas/#/s/${share.id}/${share.key}`);
  const files = await buildShareFiles(plan, share, async () => utf8('private'));
  const meta = files.find(f => f.path.endsWith('meta.json'))!;
  expect(JSON.parse(fromUtf8(meta.data!))).toEqual({ schema: 1, expiresAt: share.expiresAt });
  const fetch = vi.fn(async (url: string) => {
    const file = files.find(f => './shares/' + f.path === url);
    return file?.data ? new Response(toBytes(file.data)) : new Response(null, { status: 404 });
  });
  vi.stubGlobal('fetch', fetch);
  const opened = await openShare(share.id, share.key);
  const media = opened.manifest.loose[0].media;
  const blob = await opened.getUrl(media.view, media.mime);
  const { resolveObjectURL } = await import('node:buffer');
  expect(await resolveObjectURL(blob)?.text()).toBe('clean-2560');
  expect(fetch.mock.calls.every(([url]) => !url.includes(share.key))).toBe(true);
  opened.close();
  expect(resolveObjectURL(blob)).toBeUndefined();

  await expect(openShare(share.id, generateShareKey())).rejects.toBeInstanceOf(ShareKeyError);
  await expect(openShare(randomId(), share.key)).rejects.toBeInstanceOf(ShareMissingError);
  // 修改明文元数据也无法延长密文清单的期限。
  meta.data = utf8('{"schema":1}');
  setClockForTests(() => share.expiresAt!);
  await expect(openShare(share.id, share.key)).rejects.toBeInstanceOf(ShareExpiredError);
});

it('拒绝打包不能脱敏的视频，不用原件兜底', async () => {
  const { plan, share } = fixture('video');
  await expect(buildShareFiles(plan, share, async () => utf8('not mp4'))).rejects.toThrow('清除定位');
});
