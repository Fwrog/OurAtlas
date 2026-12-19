import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { basename, extname, resolve } from 'node:path';
import ffmpeg from 'ffmpeg-static';
import sharp from 'sharp';
import { photoMetadata, videoMetadata, withFileName } from '../src/media/metadata';
import { readMp4Info } from '../src/media/mp4';
import type { EncodedBlob, IngestedMedia } from '../src/media/types';

const mimeTypes: Record<string, string> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.heic': 'image/heic', '.heif': 'image/heif', '.avif': 'image/avif', '.gif': 'image/gif',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.m4v': 'video/mp4',
};

async function resize(bytes: Uint8Array, edge: number, quality: number): Promise<EncodedBlob> {
  const jpeg = await sharp(bytes).autoOrient().resize(edge, edge, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: 'white' }).jpeg({ quality }).toBuffer();
  return { bytes: jpeg, mime: 'image/jpeg' };
}

function convert(file: string, args: string[]) {
  if (!ffmpeg) throw new Error('没有找到适用于本机的 ffmpeg。请检查 ffmpeg-static 安装。');
  // 输出走管道，不在工作区生成明文封面或转码文件。
  return execFileSync(ffmpeg, [
    '-nostdin', '-loglevel', 'error', '-f', 'mov', '-i', resolve(file),
    '-map', '0:v:0', '-map_metadata', '-1', '-map_chapters', '-1', ...args, 'pipe:1',
  ], { windowsHide: true, maxBuffer: 1024 ** 3 });
}

export async function importMedia(file: string): Promise<IngestedMedia> {
  const mime = mimeTypes[extname(file).toLowerCase()];
  if (!mime) throw new Error('请选择照片、MP4 或 MOV 文件。');
  const bytes = await readFile(file);
  const fileName = basename(file);
  const common = { fileName, orig: { bytes, mime }, warnings: [] };
  if (mime.startsWith('image/')) {
    const { width, height } = (await sharp(bytes).metadata()).autoOrient;
    return {
      ...common, kind: 'image', width, height, ...withFileName(await photoMetadata(bytes), fileName),
      thumb: await resize(bytes, 480, 80),
      view: await resize(bytes, 2560, 90),
    };
  }

  const info = readMp4Info(bytes);
  const frame = convert(file, ['-frames:v', '1', '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '2']);
  const { width, height } = await sharp(frame).metadata();
  const video = info.videoCodec === 'avc1' || info.videoCodec === 'avc3'
    ? ['-c:v', 'copy']
    : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p', '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2'];
  const view = convert(file, [
    '-map', '0:a:0?', ...video, '-c:a', 'aac', '-movflags', '+frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4',
  ]);
  return {
    ...common, kind: 'video', width, height, durationS: info.durationS, ...withFileName(videoMetadata(info), fileName),
    thumb: await resize(frame, 480, 80),
    poster: await resize(frame, 1280, 88),
    view: { bytes: view, mime: 'video/mp4' },
  };
}
