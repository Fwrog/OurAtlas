import { encryptBytes, encryptJson, importShareKey, utf8 } from '@/crypto';
import { reencodeImage, scrubMp4 } from '@/media';
import type { BlobRef, Share, ShareMeta } from '@/model/types';
import type { FileChange } from '@/storage/types';
import { assertActive, type SharePlan } from './redact';

export async function buildShareFiles(
  plan: SharePlan,
  share: Share,
  getBlobBytes: (ref: BlobRef) => Promise<Uint8Array>,
): Promise<FileChange[]> {
  assertActive(share);
  const { manifest } = plan;
  if (!manifest.experiences.length && !manifest.loose.length) throw new Error('先挑选想分享的回忆或照片。');
  const key = await importShareKey(share.key);
  const files: FileChange[] = [];
  const aad = `share:${share.id}:`;
  // 逐个处理，以免同时解码多张原尺寸图片或多段视频。
  for (const { blobId, source, kind } of plan.blobs) {
    const bytes = await getBlobBytes(source);
    let clean: Uint8Array;
    if (kind === 'video') {
      const result = scrubMp4(bytes);
      if (!result.ok) throw new Error('视频格式不支持清除定位和时间信息，请移除这段视频后再分享。');
      clean = result.bytes;
    } else {
      const edge = { 'image-thumb': 480, 'image-view': 2560, poster: 1280 }[kind];
      clean = (await reencodeImage(bytes, source.mime, edge)).bytes;
    }
    files.push({
      area: 'shares', path: `${share.id}/${blobId}.enc`,
      data: await encryptBytes(key, clean, aad + blobId),
    });
  }
  const meta: ShareMeta = { schema: 1, expiresAt: manifest.expiresAt };
  files.push(
    { area: 'shares', path: `${share.id}/manifest.enc`, data: await encryptJson(key, manifest, aad + 'manifest') },
    { area: 'shares', path: `${share.id}/meta.json`, data: utf8(JSON.stringify(meta)) },
  );
  assertActive(share);
  return files;
}

export function shareUrl(share: Pick<Share, 'id' | 'key'>): string {
  const url = new URL(location.href);
  url.search = '';
  url.hash = `/s/${share.id}/${share.key}`;
  return url.href;
}
