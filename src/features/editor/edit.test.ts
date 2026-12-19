import { describe, expect, it } from 'vitest';
import { addMedia, addVisit, createExperience, createPlace, upsertVoice, type MediaInput } from '@/model/ops';
import { emptyIndex, type AtlasIndex, type ID } from '@/model/types';
import { applyEdit, editDraftOf, isDirty, newStop, unseenLoss, visitLoss, type EditSession } from './edit';

const NOW = '2026-12-19T08:00:00.000Z';

let seq = 0;
function media(d: AtlasIndex, visitId: ID, extra: Partial<MediaInput> = {}) {
  seq++;
  return addMedia(d, {
    visitId,
    kind: 'image',
    width: 4,
    height: 3,
    takenAtSource: 'unknown',
    variants: { thumb: { id: `t${seq}`, size: 1, mime: 'image/jpeg' }, view: { id: `v${seq}`, size: 1, mime: 'image/jpeg' } },
    ...extra,
  }, 'a');
}

function fixture() {
  const d = emptyIndex(NOW, ['山茶', '白鸽']);
  const exp = createExperience(d, { title: '去海边' }, 'a');
  const v1 = addVisit(d, exp.id, {}, 'a');
  const v2 = addVisit(d, exp.id, {}, 'a');
  const m1 = media(d, v1.id, { takenAt: { value: '2026-05-01T10:00' }, takenAtFile: { value: '2026-05-01T10:00' }, takenAtSource: 'exif' });
  const m2 = media(d, v1.id);
  const m3 = media(d, v2.id);
  upsertVoice(d, { kind: 'experience', id: exp.id }, 'b', '那天风很大');
  return { d, exp, v1, v2, m1, m2, m3 };
}

function session(d: AtlasIndex, exp: ID): EditSession {
  const orig = editDraftOf(d, exp, 'a')!;
  return { orig, cur: structuredClone(orig) };
}

describe('applyEdit', () => {
  it('没改就什么也不写', () => {
    const { d, exp } = fixture();
    const s = session(d, exp.id);
    expect(isDirty(s)).toBe(false);
    const before = JSON.stringify(d);
    applyEdit(d, s, 'a');
    expect(JSON.stringify(d)).toBe(before);
  });

  it('拿掉、挪动、设封面、调顺序、确认路线', () => {
    const { d, exp, v1, v2, m1, m2, m3 } = fixture();
    const s = session(d, exp.id);
    const [a, b] = s.cur.stops;
    // m2 挪到第二站最前面，m1 拿掉，第二站排到前面，m3 当封面。
    b!.items = [a!.items[1]!, ...b!.items];
    a!.items = [];
    s.cur.stops = [b!, a!];
    s.cur.cover = m3.id;
    s.cur.orderConfirmed = true;
    applyEdit(d, s, 'a');
    expect(d.media[m1.id]).toBeUndefined();
    expect(d.visits[v2.id]!.mediaIds).toEqual([m2.id, m3.id]);
    expect(d.visits[v1.id]!.mediaIds).toEqual([]);
    expect(d.experiences[exp.id]!.visitIds).toEqual([v2.id, v1.id]);
    expect(d.experiences[exp.id]!.coverMediaId).toBe(m3.id);
    expect(d.experiences[exp.id]!.orderConfirmed).toBe(true);
  });

  it('删掉一站连同照片；新加的空站不建到访；新地方用这一站照片的定位', () => {
    const { d, exp, v2, m3 } = fixture();
    const s = session(d, exp.id);
    s.cur.stops = s.cur.stops.filter((x) => x.key !== v2.id);
    const empty = newStop();
    const placed = newStop();
    placed.place = { kind: 'new', name: '灯塔' };
    s.cur.stops.push(empty, placed);
    applyEdit(d, s, 'a');
    expect(d.visits[v2.id]).toBeUndefined();
    expect(d.media[m3.id]).toBeUndefined();
    const visits = d.experiences[exp.id]!.visitIds.map((id) => d.visits[id]!);
    expect(visits).toHaveLength(2);
    expect(d.places[visits[1]!.placeId!]!.name).toBe('灯塔');
  });

  it('改拍摄时间、恢复相机时间', () => {
    const { d, exp, m1, m2 } = fixture();
    const s = session(d, exp.id);
    s.cur.times[m1.id] = { takenAt: { value: '2026-05-02' } };
    s.cur.times[m2.id] = { takenAt: { value: '2025' } };
    applyEdit(d, s, 'a');
    expect(d.media[m1.id]).toMatchObject({ takenAt: { value: '2026-05-02' }, takenAtSource: 'manual' });
    const again = session(d, exp.id);
    again.cur.times[m1.id] = 'restore';
    applyEdit(d, again, 'a');
    expect(d.media[m1.id]).toMatchObject({ takenAt: { value: '2026-05-01T10:00' }, takenAtSource: 'exif' });
  });

  it('只写自己改过的：另一个人同时改的标题和新加的照片都还在', () => {
    const { d, exp, v1 } = fixture();
    const s = session(d, exp.id);
    s.cur.text = '我也记得';
    s.cur.moment = { label: '' };
    // 编辑期间另一个人改了标题、往第一站加了照片。
    d.experiences[exp.id]!.title = '海边的风';
    const theirs = media(d, v1.id);
    applyEdit(d, s, 'a');
    expect(d.experiences[exp.id]!.title).toBe('海边的风');
    expect(d.experiences[exp.id]!.moment).toEqual({});
    expect(d.visits[v1.id]!.mediaIds).toContain(theirs.id);
    const mine = Object.values(d.voices).find((v) => v.author === 'a');
    expect(mine?.text).toBe('我也记得');
    // 对方写的那段不动。
    expect(Object.values(d.voices).find((v) => v.author === 'b')?.text).toBe('那天风很大');
  });

  it('换成已有的地方、清掉地方', () => {
    const { d, exp, v1, v2 } = fixture();
    const place = createPlace(d, { name: '码头' }, 'a');
    const s = session(d, exp.id);
    s.cur.stops[0]!.place = { kind: 'place', placeId: place.id };
    applyEdit(d, s, 'a');
    expect(d.visits[v1.id]!.placeId).toBe(place.id);
    const back = session(d, exp.id);
    back.cur.stops[0]!.place = { kind: 'none' };
    applyEdit(d, back, 'a');
    expect(d.visits[v1.id]!.placeId).toBeUndefined();
    expect(d.visits[v2.id]!.placeId).toBeUndefined();
  });

  it('回忆已经被删掉时说清楚', () => {
    const { d, exp } = fixture();
    const s = session(d, exp.id);
    delete d.experiences[exp.id];
    expect(() => applyEdit(d, s, 'a')).toThrow('这段回忆已经不在了');
  });
});

describe('删掉一站会跟着没的', () => {
  it('算上库里挂在这一站、留下的几站里又没有的照片，和写在这一站的话；挪到别站的不算', () => {
    const { d, exp, v1, v2, m1, m2, m3 } = fixture();
    upsertVoice(d, { kind: 'visit', id: v2.id }, 'b', '码头的风');
    const s = session(d, exp.id);
    // m3 先挪到第一站，再删掉第二站。
    s.cur.stops[0]!.items.push(s.cur.stops[1]!.items[0]!);
    const rest = s.cur.stops.filter((x) => x.key !== v2.id);
    expect(visitLoss(d, v2.id, rest)).toEqual({ media: [], voices: [expect.any(String)] });
    expect(visitLoss(d, v1.id, [])).toEqual({ media: [m1.id, m2.id], voices: [] });
    expect(m3.visitId).toBe(v2.id);
  });

  it('收好前：删掉的那一站上，打开以后才有的照片和那一站的话要再问；人同意过的不再问', () => {
    const { d, exp, v2, m3 } = fixture();
    const s = session(d, exp.id);
    s.cur.stops = s.cur.stops.filter((x) => x.key !== v2.id);
    // 打开时就在的 m3 已经在「删掉这一站？」里说过了。
    expect(unseenLoss(d, s, new Set())).toEqual({ media: [], voices: [], stops: [] });
    // 编辑期间另一个人往第二站加了照片、写了一句。
    const theirs = media(d, v2.id);
    upsertVoice(d, { kind: 'visit', id: v2.id }, 'b', '码头的风');
    const voice = Object.values(d.voices).find((v) => v.target.id === v2.id)!;
    const loss = unseenLoss(d, s, new Set());
    expect(loss).toEqual({ media: [theirs.id], voices: [voice.id], stops: [v2.id] });
    expect(loss.media).not.toContain(m3.id);
    expect(unseenLoss(d, s, new Set([theirs.id, voice.id])).stops).toEqual([]);
  });

  it('没删的站、新加的站都不算', () => {
    const { d, exp, v1 } = fixture();
    const s = session(d, exp.id);
    s.cur.stops.push(newStop());
    media(d, v1.id);
    expect(unseenLoss(d, s, new Set()).stops).toEqual([]);
  });
});
