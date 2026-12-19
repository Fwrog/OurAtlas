import { describe, expect, it } from 'vitest';
import { generateShareKey, randomId } from '@/crypto';
import { createExperience, setYearReview } from '@/model/ops';
import type { AtlasIndex, Share } from '@/model/types';
import { planShare } from '@/share/redact';
import {
  buildShare, defaultLocation, EMPTY_ITEMS, finishPlan, parsePreselect, privacySummary, selectionText, shareReport, shareScope,
  shareState, VIDEO_LEFT_OUT,
} from './shareRules';
import type { ShareChoices } from './shareRules';
import { library, NOW, photo } from './testLibrary';

function choices(items: Share['items'], over: Partial<ShareChoices> = {}): ShareChoices {
  return {
    items,
    location: 'city',
    date: 'day',
    includeText: false,
    includeCaptions: false,
    placeNames: false,
    expiry: 'week',
    home: false,
    ...over,
  };
}

function plan(d: AtlasIndex, c: ShareChoices, extra: Parameters<typeof finishPlan>[1] = { smallPhotos: false }) {
  const share = buildShare(c, { id: randomId(), key: generateShareKey() }, NOW);
  return { share, plan: finishPlan(planShare(d, share), extra) };
}

describe('预选参数', () => {
  it('?e= 选一段或几段回忆，不存在的丢掉', () => {
    const { d, trip, beach } = library();
    const pre = parsePreselect(new URLSearchParams(`e=${trip.id}&e=${beach.id},nope`), d);
    expect(pre.items.experienceIds).toEqual([trip.id, beach.id]);
    expect(pre.origin).toBeUndefined();
  });

  it('?p= 选这个地方的全部回忆', () => {
    const { d, island, beach } = library();
    const pre = parsePreselect(new URLSearchParams(`p=${island.id}`), d);
    expect(pre.items.experienceIds).toEqual([beach.id]);
    expect(pre.origin).toEqual({ kind: 'place', placeId: island.id });
  });

  it('?album= 选一个相册', () => {
    const { d, album } = library();
    const pre = parsePreselect(new URLSearchParams(`album=${album.id}`), d);
    expect(pre.items).toEqual({ experienceIds: [], albumIds: [album.id], mediaIds: [] });
    expect(pre.origin).toEqual({ kind: 'album', albumId: album.id });
  });

  it('?review= 没挑过就是这一年的全部回忆，挑过就只要挑中的', () => {
    const { d, trip, beach } = library();
    expect(parsePreselect(new URLSearchParams('review=2023'), d).items.experienceIds).toEqual([trip.id]);
    expect(parsePreselect(new URLSearchParams('review=2024'), d)).toEqual({
      items: { experienceIds: [beach.id], albumIds: [], mediaIds: [] },
      origin: { kind: 'review', year: 2024 },
    });
    setYearReview(d, 2023, []);
    const extra = createExperience(d, { title: '另一次', time: { start: { value: '2023-09' } } });
    setYearReview(d, 2023, [{ kind: 'experience', id: extra.id }]);
    expect(parsePreselect(new URLSearchParams('review=2023'), d).items.experienceIds).toEqual([extra.id]);
  });

  it('?review= 年份不对、那一年没有回忆，都当没有预选', () => {
    const { d } = library();
    expect(parsePreselect(new URLSearchParams('review=20x3'), d)).toEqual({ items: EMPTY_ITEMS });
    expect(parsePreselect(new URLSearchParams('review=1999'), d)).toEqual({ items: EMPTY_ITEMS });
  });

  it('?m= 单张照片照旧可用', () => {
    const { d, shell } = library();
    expect(parsePreselect(new URLSearchParams(`m=${shell.id}`), d).items.mediaIds).toEqual([shell.id]);
  });
});

describe('默认的位置档', () => {
  it('最多写到城市；有地方设得更保守就跟它走；不公开的地方不参与', () => {
    const { d, trip, beach } = library();
    expect(defaultLocation(d, { ...EMPTY_ITEMS, experienceIds: [trip.id] })).toBe('city');
    expect(defaultLocation(d, { ...EMPTY_ITEMS, experienceIds: [trip.id, beach.id] })).toBe('region');
    expect(defaultLocation(d, EMPTY_ITEMS)).toBe('city');
  });
});

describe('组装分享', () => {
  it('有效期从现在往后数；一直有效就不写到期时间', () => {
    const { d, trip } = library();
    const items = { ...EMPTY_ITEMS, experienceIds: [trip.id] };
    expect(buildShare(choices(items), { id: 'x', key: 'k' }, NOW).expiresAt).toBe('2026-12-26T08:00:00.000Z');
    expect(buildShare(choices(items, { expiry: 'forever' }), { id: 'x', key: 'k' }, NOW).expiresAt).toBeUndefined();
    expect(buildShare(choices(items, { expiry: 'day' }), { id: 'x', key: 'k' }, NOW).expiresAt).toBe('2026-12-20T08:00:00.000Z');
    void d;
  });

  it('不写地点时，不带地方的名字', () => {
    const share = buildShare(choices(EMPTY_ITEMS, { location: 'hidden', placeNames: true }), { id: 'x', key: 'k' }, NOW);
    expect(share.options.showPlaceNames).toBe(false);
  });

  it('只带小图：大图那一份不打包，视频照常', () => {
    const { d, trip } = library();
    const full = plan(d, choices({ ...EMPTY_ITEMS, experienceIds: [trip.id] })).plan;
    const small = plan(d, choices({ ...EMPTY_ITEMS, experienceIds: [trip.id] }), { smallPhotos: true }).plan;
    expect(full.blobs.filter((b) => b.kind === 'image-view')).toHaveLength(2);
    expect(small.blobs.filter((b) => b.kind === 'image-view')).toHaveLength(0);
    const media = small.manifest.experiences[0]!.visits.flatMap((v) => v.media);
    expect(media.every((m) => m.view === m.thumb)).toBe(true);
    expect(new Set(small.blobs.map((b) => b.blobId))).toEqual(new Set(media.map((m) => m.thumb)));
  });

  it('署名、标题和寄语写在信上，空白的不写', () => {
    const { d, trip } = library();
    const { plan: p } = plan(d, choices({ ...EMPTY_ITEMS, experienceIds: [trip.id] }), {
      smallPhotos: false, from: '阿青 和 小舟', title: ' 西湖 ', message: '  ',
    });
    expect(p.manifest.from).toBe('阿青 和 小舟');
    expect(p.manifest.title).toBe('西湖');
    expect('message' in p.manifest).toBe(false);
  });
});

describe('「这份分享没有带出…」由生成结果推出', () => {
  it('默认的城市档：没有精确坐标、不公开的地方、写的话、说明、重要时刻、拍摄信息、署名', () => {
    const { d, trip } = library();
    const { share, plan: p } = plan(d, choices({ ...EMPTY_ITEMS, experienceIds: [trip.id] }));
    const { leftOut, cautions } = shareReport(d, share, p);
    expect(leftOut).toContain('没有精确坐标：地点最细只写到城市，地图上只画一片范围。');
    expect(leftOut.find((x) => x.startsWith('没有写出'))).toContain('「我们家」');
    expect(leftOut.find((x) => x.startsWith('没有写出'))).not.toContain('湖边的长椅');
    expect(leftOut).toContain('没有你们给地方起的名字，只写行政区。');
    expect(leftOut).toContain('时间最细只写到哪一天。');
    expect(leftOut).toContain('没有你们写的话和标题。');
    expect(leftOut).toContain('没有照片说明。');
    expect(leftOut).toContain('没有重要时刻和它们的名字。');
    expect(leftOut).toContain('没有照片里的定位、相机型号和文件名：每张都会重新压一遍再加密。');
    expect(leftOut).toContain('没有原始照片文件。');
    expect(leftOut).toContain('没有署你们的名字。');
    expect(cautions).toEqual([]);
  });

  it('选项放宽以后，对应的几条跟着消失，精确位置变成提醒', () => {
    const { d, trip } = library();
    const { share, plan: p } = plan(
      d,
      choices({ ...EMPTY_ITEMS, experienceIds: [trip.id] }, {
        location: 'exact', date: 'full', includeText: true, includeCaptions: true, placeNames: true, home: true,
      }),
      { smallPhotos: false, from: '阿青 和 小舟' },
    );
    const { leftOut, cautions } = shareReport(d, share, p);
    expect(leftOut.some((x) => x.startsWith('没有精确坐标'))).toBe(false);
    expect(leftOut).not.toContain('没有你们写的话和标题。');
    expect(leftOut).not.toContain('没有照片说明。');
    expect(leftOut).not.toContain('没有署你们的名字。');
    expect(leftOut).not.toContain('没有你们给地方起的名字，只写行政区。');
    expect(leftOut.some((x) => x.startsWith('时间最细'))).toBe(false);
    // 设成隐去位置的家，选什么都不会写出它在哪
    expect(leftOut.find((x) => x.startsWith('没有写出'))).toContain('「我们家」');
    // 重要时刻无论如何都不进分享包
    expect(leftOut).toContain('没有重要时刻和它们的名字。');
    expect(cautions).toContain('有 1 个地方会带出精确位置，访客能看到具体在哪里。');
    expect(cautions).toContain('会放在公开首页，任何打开网站的人都能看到。');
  });

  it('不写地点、不写时间、只带小图', () => {
    const { d, trip } = library();
    const { share, plan: p } = plan(d, choices({ ...EMPTY_ITEMS, experienceIds: [trip.id] }, { location: 'hidden', date: 'hidden' }), {
      smallPhotos: true,
    });
    const { leftOut } = shareReport(d, share, p);
    expect(leftOut).toContain('没有任何地点和坐标。');
    expect(leftOut.some((x) => x.startsWith('没有写出'))).toBe(false);
    expect(leftOut).toContain('没有时间。');
    expect(leftOut).toContain('没有清晰的大图，照片只带小图。');
  });

  it('视频不重新压：清单照实说；视频的「原件」就是播放的那份，不会让「没有原始照片文件」消失', () => {
    const { d, trip } = library();
    const visitId = d.experiences[trip.id]!.visitIds[0]!;
    const view = { id: randomId(), size: 1, mime: 'video/mp4' };
    const clip = photo(d, visitId, {
      kind: 'video',
      variants: {
        thumb: { id: randomId(), size: 1, mime: 'image/jpeg' },
        view,
        orig: view,
        poster: { id: randomId(), size: 1, mime: 'image/jpeg' },
      },
    });

    const { share, plan: p } = plan(d, choices({ ...EMPTY_ITEMS, experienceIds: [trip.id] }));
    expect(p.blobs.some((b) => b.source.id === view.id)).toBe(true);
    const { leftOut } = shareReport(d, share, p);
    expect(leftOut).toContain('没有照片里的定位、相机型号和文件名：每张都会重新压一遍再加密。');
    expect(leftOut).toContain(VIDEO_LEFT_OUT);
    expect(leftOut).toContain('没有原始照片文件。');

    // 只分享这段视频：不再说「每张都会重新压一遍」
    const only = plan(d, choices({ ...EMPTY_ITEMS, mediaIds: [clip.id] }));
    const report = shareReport(d, only.share, only.plan);
    expect(report.leftOut).toContain(VIDEO_LEFT_OUT);
    expect(report.leftOut.some((x) => x.includes('重新压一遍'))).toBe(false);
    expect(report.leftOut).not.toContain('没有原始照片文件。');
  });

  it('只分享相册：地点跟着照片所在的到访走，地方自己的上限照样生效', () => {
    const { d, album } = library();
    const { share, plan: p } = plan(d, choices({ ...EMPTY_ITEMS, albumIds: [album.id] }, { location: 'district' }));
    const { leftOut } = shareReport(d, share, p);
    expect(leftOut).toContain('没有精确坐标：地点最细只写到省份，地图上只画一片范围。');
    expect(leftOut.some((x) => x.includes('重要时刻'))).toBe(false);
  });
});

describe('选中了什么', () => {
  it('从地方、年度回顾带进来时说出处；改动以后退回一般的说法', () => {
    const { d, island, beach, trip } = library();
    const place = parsePreselect(new URLSearchParams(`p=${island.id}`), d);
    expect(selectionText(d, place.items, place.origin)).toBe('在「小岛」的 1 段回忆');
    expect(selectionText(d, { ...place.items, experienceIds: [beach.id, trip.id] }, place.origin)).toBe('2 段回忆');
    const year = parsePreselect(new URLSearchParams('review=2023'), d);
    expect(selectionText(d, year.items, year.origin)).toBe('2023 年的 1 段回忆');
  });
});

describe('列表上的说法', () => {
  it('收回、过期、没寄出、有效', () => {
    const base = buildShare(choices(EMPTY_ITEMS), { id: 'x', key: 'k' }, NOW);
    expect(shareState({ ...base, revokedAt: NOW }, NOW)).toBe('revoked');
    expect(shareState(base, '2027-01-01T00:00:00.000Z')).toBe('expired');
    expect(shareState(base, NOW)).toBe('unbuilt');
    expect(shareState({ ...base, builtAt: NOW }, NOW)).toBe('active');
  });

  it('分享了什么、隐私范围', () => {
    const { d, trip, beach, album } = library();
    const one = buildShare(choices({ ...EMPTY_ITEMS, experienceIds: [trip.id] }), { id: 'x', key: 'k' }, NOW);
    expect(shareScope(d, one.items)).toBe('「第一次去西湖」');
    const many = buildShare(choices({ experienceIds: [trip.id, beach.id], albumIds: [album.id], mediaIds: [] }), { id: 'x', key: 'k' }, NOW);
    expect(shareScope(d, many.items)).toBe('2 段回忆、相册「夏天」');
    expect(shareScope(d, EMPTY_ITEMS)).toBe('');
    expect(privacySummary(one.options)).toBe('地点只写城市，时间写到哪一天');
    expect(privacySummary({ ...one.options, location: 'exact', includeText: true })).toBe('地点写到精确位置，时间写到哪一天，带了你们写的话');
  });
});
