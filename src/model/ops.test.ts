import { produce } from 'immer';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setClockForTests } from './clock';
import { mergeIndex } from './merge';
import {
  addMedia,
  addVisit,
  charCount,
  createExperience,
  ModelError,
  MOMENT_LABEL_MAX,
  repairIndex,
  restoreTakenAtFile,
  updateExperience,
  updateMedia,
  type MediaInput,
  type MediaPatch,
} from './ops';
import { emptyIndex, type AtlasIndex, type ID } from './types';

let tick = 0;
beforeEach(() => {
  tick = 0;
  setClockForTests(() => new Date(Date.UTC(2026, 0, 1) + tick++ * 1000).toISOString());
});
afterEach(() => setClockForTests(null));

function photo(d: AtlasIndex, visitId: ID, extra: Partial<MediaInput> = {}) {
  return addMedia(d, {
    visitId,
    kind: 'image',
    width: 4,
    height: 3,
    takenAtSource: 'exif',
    variants: { thumb: { id: 'thumb', size: 1, mime: 'image/jpeg' }, view: { id: 'view', size: 1, mime: 'image/jpeg' } },
    ...extra,
  });
}

describe('重要时刻', () => {
  it('创建时整理名字：去掉首尾空白，空名字表示没起名字', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    expect(createExperience(d, { moment: { label: '  在一起 ' } }).moment).toEqual({ label: '在一起' });
    expect(createExperience(d, { moment: { label: '   ' } }).moment).toEqual({});
    expect(createExperience(d, { moment: {} }).moment).toEqual({});
    expect('moment' in createExperience(d, {})).toBe(false);
  });

  it('名字最多 8 个字，按人眼看到的字数算；超出时报错而不是截断', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    expect(MOMENT_LABEL_MAX).toBe(8);
    expect(createExperience(d, { moment: { label: '第一次一起去看海' } }).moment?.label).toHaveLength(8);
    expect(charCount('👨‍👩‍👧生日')).toBe(3);
    expect(createExperience(d, { moment: { label: '👨‍👩‍👧一起过生日快乐' } }).moment?.label).toBe('👨‍👩‍👧一起过生日快乐');
    expect(() => createExperience(d, { moment: { label: '第一次一起去看海边' } })).toThrow(ModelError);
    expect(Object.keys(d.experiences)).toHaveLength(2);
  });

  it('修改：传空对象设为重要时刻，传 undefined 取消；没变化时不改 updatedAt', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const exp = createExperience(d, { title: '那天' });
    updateExperience(d, exp.id, { moment: { label: ' 表白 ' } });
    expect(d.experiences[exp.id]!.moment).toEqual({ label: '表白' });
    const stamp = d.experiences[exp.id]!.updatedAt;
    updateExperience(d, exp.id, { moment: { label: '表白' } });
    expect(d.experiences[exp.id]!.updatedAt).toBe(stamp);
    updateExperience(d, exp.id, { moment: { label: '' } });
    expect(d.experiences[exp.id]!.moment).toEqual({});
    updateExperience(d, exp.id, { moment: undefined });
    expect('moment' in d.experiences[exp.id]!).toBe(false);
    expect(() => updateExperience(d, exp.id, { moment: { label: '一二三四五六七八九' } })).toThrow(ModelError);
    updateExperience(d, exp.id, { title: '改个标题' });
    expect('moment' in d.experiences[exp.id]!).toBe(false);
  });

  it('在 immer 里用也一样', () => {
    const base = emptyIndex('2026-01-01T00:00:00.000Z');
    let id = '';
    const next = produce(base, (d) => {
      id = createExperience(d, { moment: { label: '在一起' } }).id;
    });
    expect(next.experiences[id]!.moment).toEqual({ label: '在一起' });
  });
});

describe('文件里读到的拍摄时间', () => {
  it('addMedia 原样保留，updateMedia 不会改动它', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const visit = addVisit(d, createExperience(d, {}).id);
    const camera = { value: '2021-05-20T18:30' };
    const m = photo(d, visit.id, { takenAt: camera, takenAtFile: camera });
    expect(d.media[m.id]!.takenAtFile).toEqual(camera);
    const sneaky = { takenAtFile: { value: '1999' }, caption: ' 那天的雨 ' } as MediaPatch;
    updateMedia(d, m.id, sneaky);
    expect(d.media[m.id]!.takenAtFile).toEqual(camera);
    expect(d.media[m.id]!.caption).toBe('那天的雨');
    updateMedia(d, m.id, { takenAt: { value: '2021-05-21' } });
    expect(d.media[m.id]).toMatchObject({ takenAt: { value: '2021-05-21' }, takenAtSource: 'manual', takenAtFile: camera });
  });

  it('摊开整条记录传进来也改不掉身份、归属和文件原值', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const exp = createExperience(d, {});
    const visit = addVisit(d, exp.id);
    const other = addVisit(d, exp.id);
    const m = photo(d, visit.id, { takenAtFile: { value: '2021-05-20' } });
    const copy = { ...d.media[m.id]!, id: 'other', visitId: other.id, takenAtFile: { value: '1999' }, caption: '新说明' };
    updateMedia(d, m.id, copy as MediaPatch);
    expect(d.media[m.id]).toMatchObject({ id: m.id, visitId: visit.id, takenAtFile: { value: '2021-05-20' }, caption: '新说明' });
    expect(d.media.other).toBeUndefined();
  });

  it('恢复相机时间：确切的回到 exif，带「大约」的回到 file；没有原值时报错', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const visit = addVisit(d, createExperience(d, {}).id);
    const exif = photo(d, visit.id, { takenAt: { value: '2021-05-20T18:30' }, takenAtFile: { value: '2021-05-20T18:30' } });
    const video = photo(d, visit.id, {
      kind: 'video',
      takenAtSource: 'file',
      takenAt: { value: '2021-05-20', approx: true },
      takenAtFile: { value: '2021-05-20', approx: true },
    });
    const none = photo(d, visit.id, { takenAtSource: 'unknown' });
    updateMedia(d, exif.id, { takenAt: { value: '2020' } });
    updateMedia(d, video.id, { takenAt: undefined });
    restoreTakenAtFile(d, exif.id);
    restoreTakenAtFile(d, video.id);
    expect(d.media[exif.id]).toMatchObject({ takenAt: { value: '2021-05-20T18:30' }, takenAtSource: 'exif' });
    expect(d.media[video.id]).toMatchObject({ takenAt: { value: '2021-05-20', approx: true }, takenAtSource: 'file' });
    expect(() => restoreTakenAtFile(d, none.id)).toThrow(ModelError);
  });
});

describe('合并与修复', () => {
  it('两边各自改了不同的记录，新字段都保留下来', () => {
    const base = emptyIndex('2026-01-01T00:00:00.000Z');
    const exp = createExperience(base, { title: '那天' });
    const visit = addVisit(base, exp.id);
    const m = photo(base, visit.id, { takenAt: { value: '2021-05-20T18:30' }, takenAtFile: { value: '2021-05-20T18:30' } });
    const local = structuredClone(base);
    const remote = structuredClone(base);
    updateExperience(local, exp.id, { moment: { label: '在一起' } });
    updateMedia(remote, m.id, { caption: '第一张合照' });
    const merged = mergeIndex(local, remote);
    expect(merged.experiences[exp.id]!.moment).toEqual({ label: '在一起' });
    expect(merged.media[m.id]).toMatchObject({ caption: '第一张合照', takenAtFile: { value: '2021-05-20T18:30' } });
    expect(mergeIndex(remote, local)).toEqual(merged);
    const repaired = structuredClone(merged);
    expect(repairIndex(repaired)).toEqual([]);
    expect(repaired).toEqual(merged);
  });
});
