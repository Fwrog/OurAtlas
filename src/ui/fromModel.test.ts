import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setClockForTests } from '@/model/clock';
import { addMedia, addVisit, createExperience, createPlace, upsertVoice, type MediaInput } from '@/model/ops';
import { storyCard, yearMonths } from '@/model/stories';
import { emptyIndex, type AtlasIndex, type ID, type Media, type SharedMedia } from '@/model/types';
import { darkroomItemOf, darkroomItemOfShared, storyCardPropsOf, storyPhotoOf, yearDialMonths } from './fromModel';

let tick = 0;
beforeEach(() => {
  tick = 0;
  setClockForTests(() => new Date(Date.UTC(2026, 0, 1) + tick++ * 1000).toISOString());
});
afterEach(() => setClockForTests(null));

let blob = 0;
const ref = (mime = 'image/jpeg') => ({ id: `${blob++}`.padStart(32, '0'), size: 1, mime });
function add(d: AtlasIndex, visitId: ID, extra: Partial<MediaInput> = {}): Media {
  return addMedia(d, {
    visitId, kind: 'image', width: 4000, height: 3000, takenAtSource: 'unknown',
    variants: { thumb: ref(), view: ref() }, ...extra,
  }, 'a');
}

describe('暗房', () => {
  it('照片记作 photo，视频带上封面帧；说明当读屏描述，空白说明不带', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const e = createExperience(d, {}, 'a');
    const v = addVisit(d, e.id, {}, 'a');
    const photo = add(d, v.id, { caption: '  湖边  ' });
    const video = add(d, v.id, {
      kind: 'video', caption: '   ',
      variants: { thumb: ref(), view: ref('video/mp4'), poster: ref() },
    });
    expect(darkroomItemOf(photo)).toEqual({
      id: photo.id, kind: 'photo', view: photo.variants.view, thumb: photo.variants.thumb,
      width: 4000, height: 3000, alt: '湖边',
    });
    const item = darkroomItemOf(video);
    expect(item.kind).toBe('video');
    expect(item.poster).toBe(video.variants.poster);
    expect('alt' in item).toBe(false);
  });

  it('分享包里的一项：缩略图与封面帧按 JPEG，大图按 SharedMedia.mime', () => {
    const shared: SharedMedia = {
      id: 's1', kind: 'video', width: 1920, height: 1080, thumb: 't', view: 'v', poster: 'p', mime: 'video/mp4',
    };
    expect(darkroomItemOfShared(shared)).toEqual({
      id: 's1', kind: 'video', width: 1920, height: 1080,
      view: { id: 'v', mime: 'video/mp4' }, thumb: { id: 't', mime: 'image/jpeg' }, poster: { id: 'p', mime: 'image/jpeg' },
    });
    expect(darkroomItemOfShared({ ...shared, kind: 'image', mime: 'image/jpeg', poster: undefined }).kind).toBe('photo');
  });
});

describe('故事卡片', () => {
  it('躲雨小店：封面、其余小图、还剩几张、两个人的摘录、第二次来', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z', ['小满', '阿屿']);
    const shelter = createPlace(d, { name: '第一次一起躲雨的屋檐', kind: 'spot' }, 'a');
    const rain = createExperience(d, { title: '躲雨', time: { start: { value: '2019-06-14' } } }, 'a');
    const rv = addVisit(d, rain.id, { placeId: shelter.id }, 'a');
    add(d, rv.id, { takenAt: { value: '2019-06-14T17:42' }, takenAtSource: 'exif' });

    const birthday = createExperience(d, { title: '生日', time: { start: { value: '2023-06-12' } }, moment: { label: '回到原点' } }, 'a');
    const bv = addVisit(d, birthday.id, { placeId: shelter.id }, 'a');
    const shots = Array.from({ length: 6 }, () => add(d, bv.id));
    upsertVoice(d, { kind: 'experience', id: birthday.id }, 'b', '老板还记得我们。');

    const data = storyCardPropsOf(storyCard(d, birthday.id)!, d.couple.people);
    expect(data.variant).toBe('photo');
    expect(data.cover).toEqual(storyPhotoOf(shots[0]!));
    expect(data.cover?.id).toBe(shots[0]!.variants.thumb.id);
    expect(data.extraPhotos).toHaveLength(3);
    expect(data.moreCount).toBe(2);
    expect(data.voices).toEqual([{ person: d.couple.people.b, text: '老板还记得我们。' }]);
    expect(data.moment).toEqual({ label: '回到原点' });
    expect(data.places).toEqual([{ id: shelter.id, name: '第一次一起躲雨的屋檐' }]);
    // 第一次的时间由照片推出、带着几点几分，卡片上只写到日。
    expect(data.revisitNote).toBe('第 2 次来这里，第一次是 2019 年 6 月 14 日');
  });

  it('只有一段话的随手记：信纸样式，没有封面，不编造标题和地点', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const note = createExperience(d, { time: { start: { value: '2026-11-08' } } }, 'b');
    upsertVoice(d, { kind: 'experience', id: note.id }, 'b', '把阳台的花换了盆。');
    const data = storyCardPropsOf(storyCard(d, note.id)!, d.couple.people);
    expect(data).toMatchObject({ variant: 'text', title: '', places: [], extraPhotos: [], moreCount: 0 });
    expect(data.cover).toBeUndefined();
    expect('revisitNote' in data).toBe(false);
    expect('moment' in data).toBe(false);
  });

  it('第一次只记得年份：保持原样，不补全到某一天', () => {
    const d = emptyIndex('2026-01-01T00:00:00.000Z');
    const lake = createPlace(d, { name: '湖边', kind: 'spot' }, 'a');
    const first = createExperience(d, { time: { start: { value: '2019', season: 'autumn' } } }, 'a');
    addVisit(d, first.id, { placeId: lake.id }, 'a');
    const again = createExperience(d, { time: { start: { value: '2024-05-01' } } }, 'a');
    addVisit(d, again.id, { placeId: lake.id }, 'a');
    expect(storyCardPropsOf(storyCard(d, again.id)!, d.couple.people).revisitNote)
      .toBe('第 2 次来这里，第一次是 2019 年秋天');
  });
});

it('年份轮的月份：只记得年份的那一年多一个「月份不详」', () => {
  const d = emptyIndex('2026-01-01T00:00:00.000Z');
  const a = createExperience(d, { time: { start: { value: '2019-06-14' } } }, 'a');
  addVisit(d, a.id, {}, 'a');
  const b = createExperience(d, { time: { start: { value: '2019' } } }, 'a');
  addVisit(d, b.id, {}, 'a');
  const c = createExperience(d, { time: { start: { value: '2021-03' } } }, 'a');
  addVisit(d, c.id, {}, 'a');
  expect(yearDialMonths(yearMonths(d))).toEqual({ 2019: [6, 'unknown'], 2021: [3] });
});
