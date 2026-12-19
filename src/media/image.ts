/**
 * 主线程和导入 Worker 共用的画布工具。主线程照旧用 <canvas>（视频帧、各版本 Safari 都稳），
 * Worker 里没有 document，用 OffscreenCanvas。
 */
import type { EncodedBlob } from './types';

type Surface = OffscreenCanvas | HTMLCanvasElement;
type Drawable = ImageBitmap | HTMLVideoElement | Surface;

export interface EncodedImage extends EncodedBlob {
  width: number;
  height: number;
}

export const THUMB_EDGE = 480;
export const VIEW_EDGE = 2560;
export const POSTER_EDGE = 1280;

/** 画布用不了或编码失败时的说法；导入管线据此认出这是已经写好的人话。 */
export const PREVIEW_FAILED = '没能生成预览，可能是设备内存不够。关掉几个页面后再试一次。';

function sizeOf(source: Drawable): [number, number] {
  return 'videoWidth' in source ? [source.videoWidth, source.videoHeight] : [source.width, source.height];
}

function surface(width: number, height: number): Surface {
  if (typeof document === 'undefined') return new OffscreenCanvas(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** iOS 对所有画布的总面积有上限，用完立刻缩成 0 把内存还回去。 */
function release(canvas: Surface) {
  canvas.width = canvas.height = 0;
}

/** 缩到长边 edge 以内（不放大），铺白底，免得透明处变黑。 */
function draw(source: Drawable, edge: number): Surface {
  const [w, h] = sizeOf(source);
  const ratio = Math.min(1, edge / Math.max(w, h));
  const canvas = surface(Math.max(1, Math.round(w * ratio)), Math.max(1, Math.round(h * ratio)));
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) {
    release(canvas);
    throw new Error(PREVIEW_FAILED);
  }
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function encode(canvas: Surface, quality: number): Promise<EncodedImage> {
  const blob = 'convertToBlob' in canvas
    ? await canvas.convertToBlob({ type: 'image/jpeg', quality }).catch(() => null)
    : await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
  if (!blob) throw new Error(PREVIEW_FAILED);
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type || 'image/jpeg', width: canvas.width, height: canvas.height };
}

/** 单个版本：分享时重新编码、视频封面都用它。 */
export async function scaleToJpeg(source: Drawable, edge: number, quality: number): Promise<EncodedImage> {
  const canvas = draw(source, edge);
  try {
    return await encode(canvas, quality);
  } finally {
    release(canvas);
  }
}

/** 照片的两个版本。缩略图从已经缩小的大图再缩，比从几千万像素的原图直接缩省得多。 */
export async function photoVariants(source: Drawable): Promise<{ view: EncodedImage; thumb: EncodedImage }> {
  const large = draw(source, VIEW_EDGE);
  try {
    const view = await encode(large, 0.9);
    return { view, thumb: await scaleToJpeg(large, THUMB_EDGE, 0.8) };
  } finally {
    release(large);
  }
}
