import { toBytes } from '../crypto/encoding';
import { photoVariants, POSTER_EDGE, PREVIEW_FAILED, scaleToJpeg, THUMB_EDGE } from './image';
import type { WorkerJob, WorkerReply } from './ingest.worker';
import { photoMetadata, videoMetadata, withFileName } from './metadata';
import { readMp4Info } from './mp4';
import type { EncodedBlob, IngestedMedia, IngestOptions, IngestStage } from './types';

export type * from './types';
export { readMp4Info, scrubMp4 } from './mp4';

const unreadablePhoto = '这张照片打不开：文件可能不完整，或者是这台设备不认识的格式。换一张试试，或者在相册里另存一份再放进来。';
const unreadableVideo = '这段视频在这台设备上打不开，没能放进来。换一台电脑或手机试试，或者先在相册里导出一份再放进来。';
const videoFormatHint = '这段视频的格式在部分手机浏览器里可能放不出来。原文件已经保存好，之后可以换个格式再放进来。';
const tooSlow = '这张照片处理了很久也没完成，可能太大了。可以在相册里另存一份小一点的再放进来。';
const written = new Set([unreadablePhoto, unreadableVideo, tooSlow, PREVIEW_FAILED]);

/**
 * 读文件、解码、传给 Worker 时浏览器抛出的是英文技术说明（例如文件还在云端没下载下来）。
 * 界面会把 message 直接给人看，所以除了上面这些写好的话，一律换成对应的说法。
 */
function readable(error: unknown, video: boolean): Error {
  if (error instanceof Error && written.has(error.message)) return error;
  return new Error(video ? unreadableVideo : unreadablePhoto);
}

const fractions: Record<IngestStage, number> = {
  queued: 0, reading: 0.15, converting: 0.35, resizing: 0.6, poster: 0.6, done: 1,
};
const labels: Record<IngestStage, string> = {
  queued: '等前面的处理完', reading: '正在读取', converting: '正在转换照片格式',
  resizing: '正在生成预览', poster: '正在截取视频封面', done: '处理好了',
};

/** 导入进度的说法，例如「正在生成预览」。 */
export function ingestStageLabel(stage: IngestStage): string {
  return labels[stage];
}

type Report = (stage: IngestStage) => void;
type WorkerDone = Extract<WorkerReply, { done: unknown }>['done'];

const mimes: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  avif: 'image/avif', heic: 'image/heic', heif: 'image/heif', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime',
};

function isVideo(file: File) {
  return file.type.startsWith('video/') || /\.(mp4|mov|m4v)$/i.test(file.name);
}

/** 有的系统（尤其是转存过的 iPhone 照片）不给文件类型，按扩展名补上，导出时才能起对文件名。 */
function mimeOf(file: File) {
  return file.type || mimes[/\.(\w+)$/.exec(file.name)?.[1].toLowerCase() ?? '']
    || (isVideo(file) ? 'video/mp4' : 'application/octet-stream');
}

function looksHeic(bytes: Uint8Array, type: string, name: string) {
  if (/^image\/hei[cf]/i.test(type) || /\.hei[cf]$/i.test(name)) return true;
  const tag = (from: number) => String.fromCharCode(...bytes.subarray(from, from + 4));
  return tag(4) === 'ftyp' && ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].includes(tag(8));
}

async function decode(blob: Blob, bytes: Uint8Array, name: string, report: Report): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    if (!looksHeic(bytes, blob.type, name)) throw new Error(unreadablePhoto);
    report('converting');
    // heic-to 在它自己的 Worker 里解码，再在这里生成位图。
    const { heicTo } = await import('heic-to');
    return heicTo({ blob, type: 'bitmap' }).catch(() => { throw new Error(unreadablePhoto); });
  }
}

const plain = ({ bytes, mime }: EncodedBlob): EncodedBlob => ({ bytes, mime });

/* ───────────────────────────── 排队 ───────────────────────────── */

// 一次只处理一个文件：几十张大图同时解码会把手机内存撑爆，页面被系统杀掉。
let lane: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = lane.then(task, task);
  lane = run.catch(() => undefined);
  return run;
}

/* ───────────────────────────── Worker ───────────────────────────── */

let worker: Worker | undefined;
let workerOff = typeof Worker === 'undefined';
let idle: ReturnType<typeof setTimeout> | undefined;
let jobs = 0;

function dropWorker(target: Worker) {
  target.terminate();
  if (worker === target) worker = undefined;
}

/** 交给 Worker；返回 null 表示这一张要在主线程做（浏览器解不开，或这个浏览器用不了 Worker）。 */
function inWorker(file: File, keepOriginal: boolean, report: Report, signal?: AbortSignal) {
  if (workerOff) return Promise.resolve(null);
  clearTimeout(idle);
  try {
    worker ??= new Worker(new URL('./ingest.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    workerOff = true;
    return Promise.resolve(null);
  }
  const target = worker;
  const id = ++jobs;
  return new Promise<WorkerDone | null>(
    (resolve, reject) => {
      // Worker 被系统悄悄杀掉时不会有任何消息；太久没动静就放弃这一张，免得后面的都排不上。
      let watchdog = setTimeout(onSilent, 90_000);
      function onSilent() {
        finish();
        dropWorker(target);
        reject(new Error(tooSlow));
      }
      function finish() {
        clearTimeout(watchdog);
        target.removeEventListener('message', onMessage);
        target.removeEventListener('error', onBroken);
        target.removeEventListener('messageerror', onBroken);
        signal?.removeEventListener('abort', onAbort);
        // 空闲一会儿就关掉，解码器占的内存还给系统。
        idle = setTimeout(() => dropWorker(target), 30_000);
      }
      function onMessage({ data }: MessageEvent<WorkerReply>) {
        if (data.id !== id) return;
        clearTimeout(watchdog);
        watchdog = setTimeout(onSilent, 90_000);
        if ('stage' in data) return report(data.stage);
        finish();
        if ('done' in data) return resolve(data.done);
        if (data.failed === 'unsupported') workerOff = true;
        if (data.failed === 'error') reject(new Error(data.message || unreadablePhoto));
        else resolve(null);
      }
      // 脚本没加载起来（不支持模块 Worker、被拦截）时只会收到 error：以后都走主线程。
      function onBroken(event: Event) {
        event.preventDefault();
        finish();
        dropWorker(target);
        workerOff = true;
        resolve(null);
      }
      // 中止时直接结束 Worker，免得被丢下的这张还占着内存，和下一张同时解码。
      function onAbort() {
        finish();
        dropWorker(target);
        reject(signal!.reason);
      }
      target.addEventListener('message', onMessage);
      target.addEventListener('error', onBroken);
      target.addEventListener('messageerror', onBroken);
      signal?.addEventListener('abort', onAbort, { once: true });
      target.postMessage({ id, file, keepOriginal } satisfies WorkerJob);
    },
  );
}

/* ───────────────────────────── 照片 ───────────────────────────── */

async function photoOnMainThread(file: File, bytes: Uint8Array, report: Report, signal?: AbortSignal) {
  const metadata = await photoMetadata(bytes);
  signal?.throwIfAborted();
  const image = await decode(file, bytes, file.name, report);
  try {
    signal?.throwIfAborted();
    report('resizing');
    return { metadata, width: image.width, height: image.height, ...await photoVariants(image) };
  } finally {
    image.close();
  }
}

async function ingestPhoto(file: File, opts: IngestOptions, report: Report): Promise<IngestedMedia> {
  let result = await inWorker(file, opts.keepOriginal, report, opts.signal);
  if (!result) {
    report('reading');
    const bytes = new Uint8Array(await file.arrayBuffer());
    opts.signal?.throwIfAborted();
    result = { ...await photoOnMainThread(file, bytes, report, opts.signal), orig: opts.keepOriginal ? bytes : undefined };
  }
  const { metadata, width, height, view, thumb, orig } = result;
  const media: IngestedMedia = {
    kind: 'image', fileName: file.name, width, height, ...withFileName(metadata, file.name),
    thumb: plain(thumb), view: plain(view), warnings: [],
  };
  if (orig) media.orig = { bytes: orig, mime: mimeOf(file) };
  return media;
}

/* ───────────────────────────── 视频 ───────────────────────────── */

function waitFor(video: HTMLVideoElement, event: 'loadeddata' | 'seeked', ms: number, start: () => void) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => done(new Error(unreadableVideo)), ms);
    const ok = () => done();
    const fail = () => done(new Error(unreadableVideo));
    function done(error?: Error) {
      clearTimeout(timer);
      video.removeEventListener(event, ok);
      video.removeEventListener('error', fail);
      if (error) reject(error);
      else resolve();
    }
    video.addEventListener(event, ok);
    video.addEventListener('error', fail);
    start();
  });
}

// 截帧要用 <video> 元素，只能在主线程。
async function videoFrames(file: File, signal?: AbortSignal) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const url = URL.createObjectURL(file);
  try {
    await waitFor(video, 'loadeddata', 20_000, () => { video.src = url; });
    signal?.throwIfAborted();
    // 开头常是黑场，往后挪一点再截；挪不动就用第一帧。
    const at = Number.isFinite(video.duration) ? Math.min(1, video.duration / 4) : 0;
    if (at > 0) await waitFor(video, 'seeked', 3000, () => { video.currentTime = at; }).catch(() => undefined);
    return {
      width: video.videoWidth,
      height: video.videoHeight,
      durationS: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined,
      poster: await scaleToJpeg(video, POSTER_EDGE, 0.88),
      thumb: await scaleToJpeg(video, THUMB_EDGE, 0.8),
    };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

async function ingestVideo(file: File, opts: IngestOptions, report: Report): Promise<IngestedMedia> {
  report('reading');
  const view = { bytes: new Uint8Array(await file.arrayBuffer()), mime: mimeOf(file) };
  opts.signal?.throwIfAborted();
  const info = readMp4Info(view.bytes);
  const warnings = info.videoCodec === 'avc1' || info.videoCodec === 'avc3' ? [] : [videoFormatHint];
  report('poster');
  const frames = await videoFrames(file, opts.signal);
  const media: IngestedMedia = {
    kind: 'video', fileName: file.name, width: frames.width, height: frames.height,
    durationS: frames.durationS ?? info.durationS,
    ...withFileName(videoMetadata(info), file.name),
    thumb: plain(frames.thumb), poster: plain(frames.poster), view, warnings,
  };
  // 浏览器里没法转码，播放用的就是原文件；同一份字节，prepareMedia 只存一次。
  if (opts.keepOriginal) media.orig = view;
  return media;
}

/* ───────────────────────────── 对外 ───────────────────────────── */

/**
 * 读出拍摄时间、定位，生成缩略图和大图。照片的解码与缩放在 Worker 里做；
 * 浏览器自己解不开的格式（Chrome 里的 iPhone 照片）和视频截帧在主线程做。
 * 多次调用会排队一个一个处理。签名与旧版兼容，opts 里的 onProgress、signal 都可以不传。
 */
export function ingestFile(file: File, opts: IngestOptions): Promise<IngestedMedia> {
  const { signal } = opts;
  const report: Report = stage => {
    try {
      opts.onProgress?.({ stage, fraction: fractions[stage] });
    } catch (error) {
      // 进度回调出错不能卡住导入队列；改到下一轮抛出，开发时照样看得见。
      queueMicrotask(() => { throw error; });
    }
  };
  return new Promise<IngestedMedia>((resolve, reject) => {
    signal?.throwIfAborted();
    const onAbort = () => reject(signal!.reason);
    signal?.addEventListener('abort', onAbort, { once: true });
    report('queued');
    enqueue(async () => {
      if (signal?.aborted) return undefined;
      const media = await (isVideo(file) ? ingestVideo(file, opts, report) : ingestPhoto(file, opts, report));
      report('done');
      return media;
    }).then(
      media => { if (media) resolve(media); },
      error => reject(signal?.aborted ? signal.reason : readable(error, isVideo(file))),
    ).finally(() => signal?.removeEventListener('abort', onAbort));
  });
}

/** 重新编码一张图（分享时用）：方向摆正、元数据全部丢掉。 */
export async function reencodeImage(bytes: Uint8Array, mime: string, maxEdge: number, quality = 0.9) {
  const blob = new Blob([toBytes(bytes)], { type: mime });
  const image = await decode(blob, bytes, '', () => undefined);
  try {
    return await scaleToJpeg(image, maxEdge, quality);
  } finally {
    image.close();
  }
}
