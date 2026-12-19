/**
 * 解密后照片的 object URL 缓存。
 *
 * 小文件（缩略图）留得多，大图和视频只留最近用过的十几个。被挤出去的不立刻 revoke：
 * 先放进「待收回」，过一会儿（或待收回的太多时）再 revoke，正在显示、还没加载完的图不会被打断。
 * 待收回期间同一个文件再被要，原样拿回来，不用再解密一次。
 */
export interface UrlCacheOptions {
  /** 明文小于这个字节数的算小文件。 */
  smallBytes: number;
  smallLimit: number;
  largeLimit: number;
  /** 挤出后多久 revoke。 */
  revokeDelayMs: number;
}

export const URL_CACHE_DEFAULTS: UrlCacheOptions = {
  smallBytes: 600 * 1024,
  smallLimit: 400,
  largeLimit: 12,
  revokeDelayMs: 30_000,
};

interface Entry {
  url: string;
  large: boolean;
}

interface Retiring extends Entry {
  timer: ReturnType<typeof setTimeout>;
}

export class UrlCache {
  private readonly opts: UrlCacheOptions;
  // Map 按插入顺序遍历：最早的就是最久没用的。
  private readonly small = new Map<string, Entry>();
  private readonly large = new Map<string, Entry>();
  private readonly retiring = new Map<string, Retiring>();

  constructor(opts: Partial<UrlCacheOptions> = {}) {
    this.opts = { ...URL_CACHE_DEFAULTS, ...opts };
  }

  get size() {
    return { small: this.small.size, large: this.large.size, retiring: this.retiring.size };
  }

  /** 已有的 URL（顺便记为刚用过）；没有返回 undefined。 */
  get(id: string): string | undefined {
    for (const pool of [this.small, this.large]) {
      const entry = pool.get(id);
      if (entry) {
        pool.delete(id);
        pool.set(id, entry);
        return entry.url;
      }
    }
    const old = this.retiring.get(id);
    if (!old) return undefined;
    clearTimeout(old.timer);
    this.retiring.delete(id);
    this.admit(id, { url: old.url, large: old.large });
    return old.url;
  }

  /** 为解密好的文件建 URL 并放进缓存。同一 id 已有时返回已有的。 */
  put(id: string, blob: Blob): string {
    const existing = this.get(id);
    if (existing) return existing;
    const url = URL.createObjectURL(blob);
    this.admit(id, { url, large: blob.size >= this.opts.smallBytes });
    return url;
  }

  /** 立即 revoke 全部（锁定时）。 */
  clear() {
    for (const pool of [this.small, this.large]) {
      for (const { url } of pool.values()) URL.revokeObjectURL(url);
      pool.clear();
    }
    for (const { url, timer } of this.retiring.values()) {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
    }
    this.retiring.clear();
  }

  private admit(id: string, entry: Entry) {
    const pool = entry.large ? this.large : this.small;
    const limit = entry.large ? this.opts.largeLimit : this.opts.smallLimit;
    pool.set(id, entry);
    while (pool.size > limit) {
      const [oldest, evicted] = pool.entries().next().value!;
      pool.delete(oldest);
      this.retire(oldest, evicted);
    }
  }

  private retire(id: string, entry: Entry) {
    const timer = setTimeout(() => this.revoke(id), this.opts.revokeDelayMs);
    this.retiring.set(id, { ...entry, timer });
    // 快速翻过很多大图时，待收回的也不能无限堆：同类超过上限就先收回最早的。
    const limit = entry.large ? this.opts.largeLimit : this.opts.smallLimit;
    let count = 0;
    for (const item of this.retiring.values()) if (item.large === entry.large) count++;
    for (const [key, item] of this.retiring) {
      if (count <= limit) break;
      if (item.large !== entry.large) continue;
      clearTimeout(item.timer);
      this.revoke(key);
      count--;
    }
  }

  private revoke(id: string) {
    const item = this.retiring.get(id);
    if (!item) return;
    this.retiring.delete(id);
    URL.revokeObjectURL(item.url);
  }
}
