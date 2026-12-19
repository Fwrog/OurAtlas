import { Zip, ZipPassThrough } from 'fflate';
import { toBytes, utf8 } from '../crypto/encoding';
import { compareFuzzyTime, formatFuzzyDate, formatFuzzyTime } from '../model/fuzzyDate';
import { experienceTime, mediaOfVisit, visitsOfExperience, visitTime, voicesOf } from '../model/queries';
import type { AtlasIndex, Voice } from '../model/types';
import type { AppState } from '../state/types';

const extensions: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'image/avif': 'avif', 'image/heic': 'heic', 'image/heif': 'heif',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm',
};

/** 逐张解密，不重复压缩已经编码的照片和视频。任何一张缺失都中止整次导出。 */
export async function exportArchive(index: AtlasIndex, getBlobBytes: AppState['getBlobBytes']): Promise<Blob> {
  const parts: Blob[] = [];
  const zip = new Zip((error, data) => {
    if (error) throw error;
    parts.push(new Blob([toBytes(data)]));
  });
  function append(name: string, data: Uint8Array) {
    const file = new ZipPassThrough(name);
    zip.add(file);
    file.push(toBytes(data), true);
  }

  const { a, b } = index.couple.people;
  const lines = [`# ${a.name}和${b.name}的回忆录`];
  function voices(target: Voice['target']) {
    for (const voice of voicesOf(index, target)) {
      lines.push(index.couple.people[voice.author].name + '：' + voice.text);
    }
  }

  const stories = Object.values(index.experiences).map(story => ({ story, time: experienceTime(index, story) }));
  stories.sort((a, b) => compareFuzzyTime(a.time, b.time));
  let n = 0;
  for (const { story, time } of stories) {
    // 随手记常常只有一段话：没有标题时拿第一段文字的开头当标题，读起来才认得出是哪一段。
    const first = voicesOf(index, { kind: 'experience', id: story.id })[0]?.text.split('\n')[0].trim();
    const heading = story.title || (first && (first.length > 24 ? first.slice(0, 24) + '…' : first)) || '未命名的回忆';
    lines.push('## ' + heading, formatFuzzyTime(time));
    if (story.moment) lines.push(story.moment.label ? `重要时刻：${story.moment.label}` : '重要时刻');
    voices({ kind: 'experience', id: story.id });
    for (const visit of visitsOfExperience(index, story.id)) {
      const place = visit.placeId ? index.places[visit.placeId] : undefined;
      const when = visitTime(index, visit);
      lines.push('### ' + (place?.name || '地点待补'), formatFuzzyTime(when));
      if (visit.title) lines.push(visit.title);
      if (visit.note) lines.push(visit.note);
      voices({ kind: 'visit', id: visit.id });
      for (const media of mediaOfVisit(index, visit.id)) {
        // 取回优先原件；没留原件的才用重新编码过的大图。
        const ref = media.variants.orig ?? media.variants.view;
        const date = media.takenAt ?? when?.start;
        const label = [date?.value ?? '时间待补', heading].join('_')
          .replace(/[^\p{L}\p{N}-]+/gu, '_').slice(0, 50);
        const path = 'photos/' + label + '_' + ++n + '.' + (extensions[ref.mime] ?? 'bin');
        append(path, await getBlobBytes(ref));
        lines.push(`[${path}](${path})  ${formatFuzzyDate(media.takenAt)}` + (media.caption ? '  ' + media.caption : ''));
      }
    }
  }
  append('ouratlas.json', utf8(JSON.stringify(index, null, 2)));
  append('回忆录.md', utf8(lines.join('\n\n') + '\n'));
  zip.end();
  return new Blob(parts, { type: 'application/zip' });
}
