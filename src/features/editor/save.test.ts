import { describe, expect, it } from 'vitest';
import { createPlace, createWish } from '@/model/ops';
import { suggestPlaces } from '@/model/suggest';
import { emptyIndex, type AtlasIndex, type FuzzyDate, type GeoPoint } from '@/model/types';
import {
  NO_PHOTO_KEY,
  draftGroups,
  draftKeyOf,
  emptyDraft,
  hasContent,
  readPresets,
  sanitizeDraft,
  timeChoiceOf,
  withChoice,
  withoutPhoto,
  type DraftPhoto,
  type NewDraft,
} from './draft';
import { EXACT_SPREAD_M, geoFromPoints, precisionForAccuracy } from './place';
import { saveNewDraft } from './save';

const NOW = '2026-12-19T08:00:00.000Z';
const HOME: GeoPoint = { lat: 30.25, lng: 120.15 };
const north = (p: GeoPoint, m: number): GeoPoint => ({ lat: p.lat + m / 111_195, lng: p.lng });

let seq = 0;
function photo(extra: { takenAt?: FuzzyDate; geo?: GeoPoint; hint?: FuzzyDate } = {}): DraftPhoto {
  seq++;
  const p: DraftPhoto = {
    key: `p${seq}`,
    media: {
      kind: 'image',
      width: 4,
      height: 3,
      takenAtSource: extra.takenAt ? 'exif' : 'unknown',
      variants: { thumb: { id: `t${seq}`, size: 1, mime: 'image/jpeg' }, view: { id: `v${seq}`, size: 1, mime: 'image/jpeg' } },
    },
  };
  if (extra.takenAt) p.media.takenAt = extra.takenAt;
  if (extra.geo) p.media.originalGeo = extra.geo;
  if (extra.hint) p.hint = extra.hint;
  return p;
}

function draft(patch: Partial<NewDraft> = {}): NewDraft {
  return { v: 1, photos: [], text: '', title: '', times: {}, places: {}, ...patch };
}

function fresh(): AtlasIndex {
  return emptyIndex(NOW, ['山茶', '白鸽']);
}

describe('saveNewDraft', () => {
  it('只写了字：只有经历和写在经历上的话，不建空到访', () => {
    const d = fresh();
    const id = saveNewDraft(d, draft({ text: '今天一起把阳台的花换了盆' }), 'a');
    expect(Object.keys(d.visits)).toHaveLength(0);
    expect(d.experiences[id]!.visitIds).toEqual([]);
    expect(d.experiences[id]!.time).toEqual({});
    const voices = Object.values(d.voices);
    expect(voices).toHaveLength(1);
    expect(voices[0]).toMatchObject({ target: { kind: 'experience', id }, author: 'a', text: '今天一起把阳台的花换了盆' });
  });

  it('只写了字但选了地方：一次只有地点的到访；选的时间写在经历上', () => {
    const d = fresh();
    const place = createPlace(d, { name: '巷口的面馆' }, 'a');
    const id = saveNewDraft(
      d,
      draft({
        text: '又来吃面',
        places: { [NO_PHOTO_KEY]: { kind: 'place', placeId: place.id } },
        times: { [NO_PHOTO_KEY]: { kind: 'set', time: { start: { value: '2026-12-19' } }, from: 'today' } },
      }),
      'a',
    );
    const visits = Object.values(d.visits);
    expect(visits).toHaveLength(1);
    expect(visits[0]).toMatchObject({ experienceId: id, placeId: place.id, mediaIds: [] });
    expect(visits[0]!.time).toBeUndefined();
    expect(d.experiences[id]!.time).toEqual({ start: { value: '2026-12-19' } });
  });

  it('照片定位附近有已有的地方：没点就不写进记录', () => {
    const d = fresh();
    const place = createPlace(d, { name: '躲雨的屋檐', geo: { point: HOME, precision: 'exact', source: 'manual' } }, 'a');
    const p = photo({ takenAt: { value: '2026-05-20T18:30' }, geo: north(HOME, 40) });
    expect(suggestPlaces(d, { point: p.media.originalGeo })[0]?.place.id).toBe(place.id);
    saveNewDraft(d, draft({ photos: [p] }), 'a');
    const visit = Object.values(d.visits)[0]!;
    expect(visit.placeId).toBeUndefined();
    expect(Object.keys(d.places)).toEqual([place.id]);
  });

  it('文件名里的日期只在点选后采纳', () => {
    const hint: FuzzyDate = { value: '2026-12-12', approx: true };
    const untouched = fresh();
    const a = saveNewDraft(untouched, draft({ photos: [photo({ hint })] }), 'a');
    expect(untouched.experiences[a]!.time).toEqual({});
    expect(Object.values(untouched.media)[0]!.takenAt).toBeUndefined();

    const chosen = fresh();
    const p = photo({ hint });
    const b = saveNewDraft(chosen, draft({ photos: [p], times: { [p.key]: { kind: 'set', time: { start: hint }, from: 'hint' } } }), 'a');
    expect(chosen.experiences[b]!.time).toEqual({ start: hint });
    // 照片自己的拍摄时间仍然留空：那是保存日期，不是拍摄时间。
    expect(Object.values(chosen.media)[0]!.takenAt).toBeUndefined();
  });

  it('不同两天的照片分成两次到访，各自的时间选择写在到访上；「都算一次」合成一次', () => {
    const day1 = [photo({ takenAt: { value: '2026-05-01T10:00' } }), photo({ takenAt: { value: '2026-05-01T11:00' } })];
    const day2 = [photo({ takenAt: { value: '2026-05-03T09:00' } })];
    const photos = [...day2, ...day1];
    const { groups, natural } = draftGroups({ photos });
    expect(natural).toBe(2);
    expect(groups.map((g) => g.keys)).toEqual([day1.map((p) => p.key), day2.map((p) => p.key)]);

    const split = fresh();
    const manual = { kind: 'set' as const, time: { start: { value: '2026-05-02' } }, from: 'manual' as const };
    const id = saveNewDraft(split, draft({ photos, times: withChoice({}, day2.map((p) => p.key), manual) }), 'a');
    const visits = split.experiences[id]!.visitIds.map((v) => split.visits[v]!);
    expect(visits).toHaveLength(2);
    expect(visits.map((v) => v.mediaIds.length)).toEqual([2, 1]);
    expect(visits[0]!.time).toBeUndefined();
    expect(visits[1]!.time).toEqual(manual.time);
    expect(split.experiences[id]!.time).toEqual({});

    const merged = fresh();
    const one = saveNewDraft(merged, draft({ photos, merged: true }), 'a');
    expect(merged.experiences[one]!.visitIds).toHaveLength(1);
    const visit = merged.visits[merged.experiences[one]!.visitIds[0]!]!;
    // 按拍摄时间排好，不按放进来的顺序。
    expect(visit.mediaIds.map((m) => merged.media[m]!.takenAt?.value)).toEqual([
      '2026-05-01T10:00',
      '2026-05-01T11:00',
      '2026-05-03T09:00',
    ]);
  });

  it('后来的照片并进同一组时沿用这组已经选好的地方', () => {
    const d = fresh();
    const place = createPlace(d, { name: '海边' }, 'a');
    const first = photo({ takenAt: { value: '2026-07-01T10:00' } });
    let state = draft({ photos: [first], places: withChoice({}, [first.key], { kind: 'place', placeId: place.id }) });
    state = { ...state, photos: [...state.photos, photo({ takenAt: { value: '2026-07-01T09:00' } })] };
    saveNewDraft(d, state, 'a');
    const visits = Object.values(d.visits);
    expect(visits).toHaveLength(1);
    expect(visits[0]!.placeId).toBe(place.id);
    expect(visits[0]!.mediaIds).toHaveLength(2);
  });

  it('新地方用照片定位的中位点；散开几百米时精度降级', () => {
    const tight = fresh();
    const near = [photo({ geo: HOME }), photo({ geo: north(HOME, 30) }), photo({ geo: north(HOME, 60) })];
    saveNewDraft(tight, draft({ photos: near, merged: true, places: withChoice({}, near.map((p) => p.key), { kind: 'new', name: '屋顶' }) }), 'a');
    const roof = Object.values(tight.places)[0]!;
    expect(roof.name).toBe('屋顶');
    expect(roof.geo).toMatchObject({ precision: 'exact', source: 'photo' });
    expect(roof.geo!.point.lat).toBeCloseTo(north(HOME, 30).lat, 6);

    const loose = fresh();
    const far = [photo({ geo: HOME }), photo({ geo: north(HOME, 900) }), photo({ geo: north(HOME, 1800) })];
    saveNewDraft(loose, draft({ photos: far, merged: true, places: withChoice({}, far.map((p) => p.key), { kind: 'new', name: '老城' }) }), 'a');
    expect(Object.values(loose.places)[0]!.geo!.precision).toBe('district');
  });

  it('几组照片起了同一个新名字，只建一个地方', () => {
    const d = fresh();
    const a = photo({ takenAt: { value: '2026-05-01T10:00' }, geo: HOME });
    const b = photo({ takenAt: { value: '2026-05-04T10:00' }, geo: north(HOME, 20) });
    saveNewDraft(d, draft({ photos: [a, b], places: withChoice({}, [a.key, b.key], { kind: 'new', name: '小院' }) }), 'a');
    expect(Object.values(d.places)).toHaveLength(1);
    const ids = Object.values(d.visits).map((v) => v.placeId);
    expect(new Set(ids).size).toBe(1);
  });

  it('实现心愿；纪念戳带名字', () => {
    const d = fresh();
    const wish = createWish(d, { title: '一起看海' }, 'b');
    const id = saveNewDraft(d, draft({ text: '终于来了', moment: { label: '第一次看海' } }), 'a', { wishId: wish.id });
    expect(d.wishes[wish.id]!.fulfilledBy).toEqual([id]);
    expect(d.experiences[id]!.moment).toEqual({ label: '第一次看海' });
  });
});

describe('草稿', () => {
  it('?place= ?year= ?wish= 只认库里有的；心愿没给地方时带上心愿的地方', () => {
    const d = fresh();
    const sea = createPlace(d, { name: '海边' }, 'a');
    const wish = createWish(d, { title: '看海', placeId: sea.id }, 'a');
    const presets = readPresets(d, new URLSearchParams(`wish=${wish.id}&year=2021&place=nope`));
    expect(presets).toEqual({ wishId: wish.id, year: 2021 });
    expect(draftKeyOf(presets)).toBe(`wish:${wish.id}:year:2021`);
    expect(draftKeyOf({})).toBe('new:home');
    const start = emptyDraft(d, presets);
    expect(start.places[NO_PHOTO_KEY]).toEqual({ kind: 'place', placeId: sea.id });
    expect(start.times[NO_PHOTO_KEY]).toMatchObject({ kind: 'set', time: { start: { value: '2021' } } });
    expect(start.title).toBe('看海');
    // 预先填好的心愿名字不算人写的：不存草稿、不能直接收好；改过名字或写了字才算。
    expect(hasContent(start, start)).toBe(false);
    expect(hasContent({ ...start, title: '看海 ' }, start)).toBe(false);
    expect(hasContent({ ...start, title: '终于看到海了' }, start)).toBe(true);
    expect(hasContent({ ...start, text: '风很大' }, start)).toBe(true);
  });

  it('没有照片时选的时间，只给读不到时间的那组照片当后备', () => {
    const base = { [NO_PHOTO_KEY]: { kind: 'set' as const, time: { start: { value: '2026-12-19' } }, from: 'today' as const } };
    const dated = photo({ takenAt: { value: '2019-05-20T10:00' } });
    const blank = photo();
    const { groups } = draftGroups({ photos: [dated, blank] });
    expect(timeChoiceOf({ times: base }, groups[0])).toBeUndefined();
    expect(timeChoiceOf({ times: base }, groups[1])).toEqual(base[NO_PHOTO_KEY]);
  });

  it('移除照片时清掉记在它上面的选择；空草稿不算有内容', () => {
    const p = photo();
    const d = draft({ photos: [p], places: { [p.key]: { kind: 'none' } } });
    expect(hasContent(d)).toBe(true);
    const next = withoutPhoto(d, p.key);
    expect(next.photos).toEqual([]);
    expect(next.places).toEqual({});
    expect(hasContent(next)).toBe(false);
    expect(hasContent(draft({ text: '  ' }))).toBe(false);
  });

  it('读回来的草稿形状不对就当没有', () => {
    expect(sanitizeDraft(null)).toBeUndefined();
    expect(sanitizeDraft({ v: 2, photos: [] })).toBeUndefined();
    const ok = sanitizeDraft({ v: 1, photos: [photo(), { key: 'x' }], text: '在', title: '', times: {}, places: {} });
    expect(ok?.photos).toHaveLength(1);
  });
});

describe('坐标精度', () => {
  it('单张照片算确切；离散超过阈值逐级降级', () => {
    expect(geoFromPoints([HOME])?.precision).toBe('exact');
    expect(geoFromPoints([HOME, north(HOME, EXACT_SPREAD_M * 2)])?.precision).toBe('street');
    expect(geoFromPoints([undefined, null])).toBeUndefined();
  });

  it('设备定位按误差给精度，不一律确切', () => {
    expect(precisionForAccuracy(20)).toBe('exact');
    expect(precisionForAccuracy(120)).toBe('street');
    expect(precisionForAccuracy(2500)).toBe('district');
    expect(precisionForAccuracy(Number.NaN)).toBe('country');
  });
});
