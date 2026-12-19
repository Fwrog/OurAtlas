import { DecryptError, decryptBytes, decryptJson, fromUtf8, importShareKey } from '@/crypto';
import { compareIso, nowIso } from '@/model/clock';
import type { ShareManifest, ShareMeta } from '@/model/types';
import { StaticBackend } from '@/storage/staticBackend';

export class ShareExpiredError extends Error {
  name = 'ShareExpiredError';
  constructor() { super('这份分享已经过期了。'); }
}

export class ShareMissingError extends Error {
  name = 'ShareMissingError';
  constructor() { super('分享已撤销或还未发布，请向分享者确认。'); }
}

export class ShareKeyError extends Error {
  name = 'ShareKeyError';
  constructor() { super('分享密钥不正确或链接不完整，请重新复制整条链接。'); }
}

function checkExpiry(data: ShareMeta) {
  if (data.schema !== 1) throw new Error('分享格式不正确，请检查链接。');
  if (data.expiresAt !== undefined && compareIso(data.expiresAt, nowIso()) <= 0) throw new ShareExpiredError();
}

/** 访客只读取这个包，完全不依赖私密库与设备的 GitHub 连接。 */
export async function openShare(shareId: string, key: string) {
  if (!/^[\w-]{22}$/.test(shareId)) throw new ShareMissingError();
  const backend = new StaticBackend();
  async function read(path: string) {
    const data = await backend.read('shares', `${shareId}/${path}`, { fresh: true });
    if (!data) throw new ShareMissingError();
    return data;
  }
  const meta: ShareMeta = JSON.parse(fromUtf8(await read('meta.json')));
  checkExpiry(meta);
  const aad = `share:${shareId}:`;
  let secret: CryptoKey;
  let manifest: ShareManifest;
  try {
    secret = await importShareKey(key);
    manifest = await decryptJson<ShareManifest>(secret, await read('manifest.enc'), aad + 'manifest');
  } catch (e) {
    if (e instanceof DecryptError && (e.reason === 'auth' || e.reason === 'key')) throw new ShareKeyError();
    throw e;
  }
  // 明文 meta 可被替换，解密后还要检查受认证的清单。
  checkExpiry(manifest);
  const urls = new Set<string>();
  let closed = false;
  async function getUrl(blobId: string, mime: string) {
    if (closed) throw new ShareMissingError();
    checkExpiry(manifest);
    if (!/^[a-f0-9]{32}$/.test(blobId) || !['image/jpeg', 'video/mp4'].includes(mime)) {
      throw new Error('分享中的媒体格式不正确。');
    }
    const bytes = await decryptBytes(secret, await read(blobId + '.enc'), aad + blobId);
    if (closed) throw new ShareMissingError();
    checkExpiry(manifest);
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    urls.add(url);
    return url;
  }
  function close() {
    closed = true;
    for (const url of urls) URL.revokeObjectURL(url);
    urls.clear();
  }
  return { manifest, getUrl, close };
}
