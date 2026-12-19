import { describe, expect, it } from 'vitest';
import { generateShareKey, randomId } from '@/crypto';
import { addMedia, addVisit, createAlbum, createExperience, createPlace, upsertVoice } from '@/model/ops';
import { emptyIndex, type Share } from '@/model/types';
import { planShare } from './redact';

function sample() {
  const now = '2001-01-01T00:00:00.000Z';
  const index = emptyIndex(now, ['private A', 'private B']);
  const place = createPlace(index, {
    name: 'private cafe', officialName: 'private official',
    area: { country: '国', region: '省', city: '市', district: '区' },
    geo: { point: { lat: 22.3421, lng: 113.891 }, precision: 'exact', source: 'manual' },
  });
  const first = createExperience(index, { title: 'private story' });
  const other = createExperience(index, { title: 'other story' });
  const visit = addVisit(index, first.id, { placeId: place.id, note: 'private visit' });
  const later = addVisit(index, other.id, { placeId: place.id });
  upsertVoice(index, { kind: 'experience', id: first.id }, 'a', 'private writing');
  const photo = addMedia(index, {
    visitId: visit.id, kind: 'image', width: 800, height: 400,
    takenAtSource: 'exif', takenAt: { value: '2022-09-23T18:00', approx: true, note: 'private date' },
    originalGeo: { lat: 22.123456, lng: 113.6789 }, fileName: 'private.jpg',
    caption: 'private caption', createdAt: now,
    variants: {
      thumb: { id: 'private-thumb', mime: 'image/jpeg', size: 80 },
      view: { id: 'private-view', mime: 'image/jpeg', size: 800 },
      orig: { id: 'private-original', mime: 'image/jpeg', size: 8000 },
    },
  });
  addMedia(index, { ...photo, id: undefined, visitId: later.id, caption: 'other caption' });
  const share: Share = {
    id: randomId(), key: generateShareKey(), audience: 'link', createdAt: now, updatedAt: now,
    items: { experienceIds: [first.id], mediaIds: [], albumIds: [] },
    options: { date: 'month', location: 'exact', showPlaceNames: false, includeText: false, includeCaptions: false },
  };
  return { index, place, share, photo, first, visit };
}

describe('分享白名单', () => {
  it('默认最多到城市，原始定位、作者、源文件、内部 ID、其他到访和文字都不进入清单', () => {
    const { index, place, share, photo, first, visit } = sample();
    const { manifest, blobs } = planShare(index, share);
    const text = JSON.stringify(manifest);
    for (const secret of ['private', 'other', share.key, place.id, photo.id, first.id, visit.id, photo.createdAt, '22.123456']) {
      expect(text).not.toContain(secret);
    }
    const shared = manifest.experiences[0].visits[0];
    expect(shared.place).toEqual({
      level: 'city', point: { lat: 22.375, lng: 113.875 }, area: { country: '国', region: '省', city: '市' },
    });
    expect(shared.media[0].takenAt).toEqual({ value: '2022-09', approx: true });
    expect(blobs.map(b => b.source.id)).toEqual(['private-thumb', 'private-view']);
    const again = planShare(index, share).manifest.experiences[0].visits[0];
    expect(again.place).toEqual(shared.place);
    expect(again.media[0].id).not.toBe(shared.media[0].id);
    expect(again.media[0].view).not.toBe(shared.media[0].view);
  });

  it('隐藏位置优先于显示昵称，单张或相册不带出经历与同一地点的其他照片', () => {
    const { index, place, photo, share } = sample();
    const album = createAlbum(index, { title: 'private album', mediaIds: [photo.id] });
    share.items = { experienceIds: [], albumIds: [album.id], mediaIds: [photo.id] };
    share.options = { ...share.options, date: 'hidden', showPlaceNames: true, includeText: true, includeCaptions: true };
    place.shareCap = 'hidden';
    const { manifest } = planShare(index, share);
    expect(manifest.experiences).toEqual([]);
    expect(manifest.loose).toHaveLength(1);
    expect(manifest.loose[0].place).toBeUndefined();
    expect(manifest.loose[0].media.takenAt).toBeUndefined();
    expect(manifest.loose[0].media.caption).toBe(photo.caption);
    expect(JSON.stringify(manifest)).not.toMatch(/other|private (story|cafe|writing|album)/);
  });

  it('取原始精度、地点上限和分享选项三者中更粗的一级', () => {
    const { index, place, share } = sample();
    place.shareCap = 'exact';
    place.geo!.precision = 'region';
    const shared = () => planShare(index, share).manifest.experiences[0].visits[0].place;
    expect(shared()).toEqual({ level: 'region', area: { country: '国', region: '省' }, point: { lat: 21.75, lng: 113.25 } });
    share.options.location = 'country';
    expect(shared()).toEqual({ level: 'country', area: { country: '国' } });
  });

  it('选择文字也不附带作者；日期注释仅在选择完整时间与文字时保留', () => {
    const { index, share } = sample();
    share.options.date = 'full';
    expect(JSON.stringify(planShare(index, share).manifest)).not.toContain('private date');
    share.options.includeText = true;
    const story = planShare(index, share).manifest.experiences[0];
    expect(story.voices).toEqual([{ author: '', text: 'private writing' }]);
    expect(story.visits[0].media[0].takenAt?.note).toBe('private date');
  });

  it('已过期或撤销的内容不再打包', () => {
    const { index, share } = sample();
    expect(() => planShare(index, { ...share, expiresAt: share.createdAt })).toThrow('过期');
    expect(() => planShare(index, { ...share, revokedAt: share.createdAt })).toThrow('撤销');
  });
});
