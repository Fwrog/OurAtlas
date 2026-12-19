import type { IngestedMedia } from '../media/types';
import type { MediaInput } from '../model/ops';
import type { AppState } from '../state/types';

/**
 * 先把各版本的密文放进本机暂存区，调用方可以把多次到访、照片与文字一次写入索引。
 * 返回值是普通对象（只含 BlobRef，不含字节），可以原样放进设备草稿，等确认后再 addMedia。
 * 只挑 Media 认得的字段：fileNameHint 这类只给界面看的建议不进库。
 */
export async function prepareMedia(
  ingested: IngestedMedia,
  putBlob: AppState['putBlob'],
): Promise<Omit<MediaInput, 'visitId'>> {
  const { thumb, view, orig, poster } = ingested;
  const variants: MediaInput['variants'] = {
    thumb: await putBlob(thumb.bytes, thumb.mime),
    view: await putBlob(view.bytes, view.mime),
  };
  if (orig) {
    variants.orig = orig.bytes === view.bytes && orig.mime === view.mime
      ? variants.view : await putBlob(orig.bytes, orig.mime);
  }
  if (poster) {
    variants.poster = poster.bytes === thumb.bytes && poster.mime === thumb.mime
      ? variants.thumb : await putBlob(poster.bytes, poster.mime);
  }
  const media: Omit<MediaInput, 'visitId'> = {
    kind: ingested.kind,
    width: ingested.width,
    height: ingested.height,
    takenAtSource: ingested.takenAtSource,
    fileName: ingested.fileName,
    variants,
  };
  if (ingested.durationS !== undefined) media.durationS = ingested.durationS;
  if (ingested.takenAt) media.takenAt = { ...ingested.takenAt };
  if (ingested.takenAtFile) media.takenAtFile = { ...ingested.takenAtFile };
  if (ingested.originalGeo) media.originalGeo = { ...ingested.originalGeo };
  return media;
}
