/**
 * 导入照片的 Worker：读拍摄信息、解码、缩放、编码 JPEG 都在这里做，大图不卡住页面。
 * 只做浏览器自己能解码的格式。解不开的（例如 Chrome 里的 iPhone 照片）回报 decode，
 * 由主线程改用 heic-to —— 它自带解码 Worker，但最后一步要用主线程的画布，放不进这里。
 */
import { photoVariants, type EncodedImage } from './image';
import { photoMetadata } from './metadata';
import type { IngestedMedia, IngestStage } from './types';

export interface WorkerJob {
  id: number;
  file: File;
  keepOriginal: boolean;
}

export type WorkerReply =
  | { id: number; stage: IngestStage }
  | {
    id: number;
    done: {
      width: number;
      height: number;
      metadata: Pick<IngestedMedia, 'takenAt' | 'takenAtSource' | 'originalGeo'>;
      view: EncodedImage;
      thumb: EncodedImage;
      orig?: Uint8Array;
    };
  }
  /** unsupported：这个浏览器的 Worker 里没有离屏画布，以后都走主线程。decode：只是这张解不开。 */
  | { id: number; failed: 'unsupported' | 'decode' | 'error'; message?: string };

// 工程只带 DOM 类型库；Worker 全局只用到这两个成员，单独声明，免得和 DOM 的 self 冲突。
interface Scope {
  onmessage: ((event: MessageEvent<WorkerJob>) => void) | null;
  postMessage(message: WorkerReply, transfer?: Transferable[]): void;
}
const scope = self as unknown as Scope;

async function run({ id, file, keepOriginal }: WorkerJob) {
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') {
    scope.postMessage({ id, failed: 'unsupported' });
    return;
  }
  scope.postMessage({ id, stage: 'reading' });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const metadata = await photoMetadata(bytes);
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    scope.postMessage({ id, failed: 'decode' });
    return;
  }
  scope.postMessage({ id, stage: 'resizing' });
  try {
    const { view, thumb } = await photoVariants(image);
    const orig = keepOriginal ? bytes : undefined;
    const transfer: Transferable[] = [view.bytes.buffer as ArrayBuffer, thumb.bytes.buffer as ArrayBuffer];
    if (orig) transfer.push(orig.buffer as ArrayBuffer);
    scope.postMessage({ id, done: { width: image.width, height: image.height, metadata, view, thumb, orig } }, transfer);
  } finally {
    image.close();
  }
}

scope.onmessage = ({ data }) => {
  run(data).catch((error: unknown) => {
    scope.postMessage({ id: data.id, failed: 'error', message: error instanceof Error ? error.message : undefined });
  });
};
