/**
 * 契约文件：媒体导入管线的输出。实现见 src/media/。
 */
import type { FuzzyDate, GeoPoint, TakenAtSource } from '../model/types';

export interface EncodedBlob {
  bytes: Uint8Array;
  mime: string;
}

export interface IngestedMedia {
  kind: 'image' | 'video';
  width: number;
  height: number;
  durationS?: number;
  fileName: string;
  /** 从文件里读到的拍摄时间；读不到就留空，绝不使用「现在」或文件修改时间冒充。 */
  takenAt?: FuzzyDate;
  takenAtSource: TakenAtSource;
  /**
   * 导入时读到的原始拍摄时间（相机记录、视频容器时间、相机命名的文件名），与刚导入时的 takenAt 相同。
   * prepareMedia 会原样写进 Media.takenAtFile，之后永不改动。
   * 确认环节里两个人改 takenAt 时不要动它，这样以后还能「恢复相机时间」。
   */
  takenAtFile?: FuzzyDate;
  /**
   * 只从「保存/导出」类文件名里猜出的日期（微信图片_…、mmexport…），只到日、带「大约」。
   * 那通常是收到或保存的时间，不是拍摄时间，所以绝不写进 takenAt / takenAtFile，也不进库；
   * 界面只能把它当作「可能是这天保存的」弱建议，要两个人点一下才采纳。
   */
  fileNameHint?: FuzzyDate;
  /** 从文件里读到的原始定位（WGS-84）。 */
  originalGeo?: GeoPoint;
  thumb: EncodedBlob;
  view: EncodedBlob;
  orig?: EncodedBlob;
  poster?: EncodedBlob;
  /** 给人看的提示（已是完整的句子），例如「这段视频的格式在部分手机浏览器里可能放不出来……」。 */
  warnings: string[];
}

/**
 * 导入进行到哪一步。照片：queued → reading →（converting）→ resizing → done；
 * 视频：queued → reading → poster → done。converting 只在需要转换照片格式（例如 iPhone 照片）时出现。
 */
export type IngestStage = 'queued' | 'reading' | 'converting' | 'resizing' | 'poster' | 'done';

export interface IngestProgress {
  stage: IngestStage;
  /** 0–1 的粗略估计，只用来画进度条。 */
  fraction: number;
}

export interface IngestOptions {
  /** 是否把原始文件也存进加密库（取回用）。 */
  keepOriginal: boolean;
  /** 每进入一步回调一次。导入是排队一张一张做的，排队时会先收到 queued。 */
  onProgress?: (progress: IngestProgress) => void;
  /** 中止后 ingestFile 以 AbortError 拒绝（排队中的直接出队，进行中的在下一步之前停下）。 */
  signal?: AbortSignal;
}

export interface Mp4Info {
  /** 容器里记录的创建时间（UTC）。微信等转发过的文件里这通常是转码时间，只能当作「大约」。 */
  createdAt?: Date;
  geo?: GeoPoint;
  durationS?: number;
  width?: number;
  height?: number;
  /** 例如 'avc1' | 'hvc1' | 'hev1' | 'av01' */
  videoCodec?: string;
}
