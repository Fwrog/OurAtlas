/**
 * 照片墙：全部照片按年月分组，从新到旧；只记得年份的归进「某年（月份不详）」，没有时间的在最后「时间待补」。
 * 每组切成小段分批摆出来（滚到附近才往下摆），缩略图滚到附近才解密，几千张也不一次排版。
 * 顶上贴一个紧凑的日期轮：拨到哪一年就跳到哪一年；往下翻时它跟着走。
 * 两种用法：看（点照片在暗房里就地翻整面墙）和挑（多选，给相册用）。
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Play } from 'lucide-react';
import type { MediaTimelineGroup } from '@/model/stories';
import type { Media } from '@/model/types';
import { BlobImage, Button, MosaicPhoto, PhotoMosaic, YearDial, useReducedMotion, type MenuEntry, type YearDialValue } from '@/ui';
import { PhotoViewer } from './PhotoViewer';
import { slicesThrough, wallGroups, wallYears } from './wall';
import s from './Albums.module.css';

/** 一开始摆几段、每次往下多摆几段。 */
const FIRST_SLICES = 4;
const MORE_SLICES = 4;

export function photoLabel(media: Media, n: number): string {
  const caption = media.caption?.trim();
  if (caption) return caption;
  return media.kind === 'video' ? `第 ${n} 段视频` : `第 ${n} 张照片`;
}

export interface WallSelection {
  selected: ReadonlySet<string>;
  /** 已经在相册里的：显示出来，但不能再选。 */
  kept?: ReadonlySet<string>;
  onToggle: (ids: readonly string[], on: boolean) => void;
}

export interface PhotoWallProps {
  groups: readonly MediaTimelineGroup[];
  /** 给了就是挑照片；不给就是看照片。 */
  select?: WallSelection;
  /** 看照片时暗房「…」里多出来的操作。 */
  actions?: (media: Media) => MenuEntry[];
}

/** 挑照片时的一格：按钮，选中时压一枚带勾的小圆章。 */
export function PickTile({ media, n, select }: { media: Media; n: number; select: WallSelection }) {
  const kept = select.kept?.has(media.id) ?? false;
  const on = kept || select.selected.has(media.id);
  const label = photoLabel(media, n);
  return (
    <button
      type="button"
      className={s.pick}
      aria-pressed={kept ? undefined : on}
      aria-disabled={kept || undefined}
      aria-label={kept ? `${label}，已经在相册里` : label}
      onClick={() => {
        if (!kept) select.onToggle([media.id], !on);
      }}
    >
      <BlobImage blob={media.variants.thumb} alt="" />
      {media.kind === 'video' && (
        <span className={s.play} aria-hidden="true">
          <Play size={16} fill="currentColor" />
        </span>
      )}
      {kept ? (
        <span className={s.badge} data-kind="kept" aria-hidden="true">
          已在相册里
        </span>
      ) : (
        on && (
          <span className={s.badge} aria-hidden="true">
            <Check size={15} strokeWidth={3} />
          </span>
        )
      )}
    </button>
  );
}

export function PhotoWall({ groups: timeline, select, actions }: PhotoWallProps) {
  const uid = useId();
  const reduced = useReducedMotion();
  const groups = useMemo(() => wallGroups(timeline), [timeline]);
  const flat = useMemo(() => groups.flatMap((g) => g.media), [groups]);
  const order = useMemo(() => new Map(flat.map((m, i) => [m.id, i])), [flat]);
  const { years, unknown } = useMemo(() => wallYears(groups), [groups]);
  const total = useMemo(() => slicesThrough(groups, groups.length - 1), [groups]);
  const [limit, setLimit] = useState(FIRST_SLICES);
  const [year, setYear] = useState<YearDialValue>(() => groups[0]?.year ?? 'unknown');
  const [open, setOpen] = useState<number | null>(null);
  const root = useRef<HTMLDivElement | null>(null);
  const sentinel = useRef<HTMLDivElement | null>(null);
  const pendingJump = useRef<string | null>(null);
  const headingId = (key: string) => `${uid}-${key}`;

  // 滚到最后一段附近就再往下摆几段。
  useEffect(() => {
    const el = sentinel.current;
    if (!el || limit >= total || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setLimit((n) => n + MORE_SLICES);
    }, { rootMargin: '1200px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [limit, total]);

  // 往下翻时日期轮跟着走：组标题经过视口上部那一窄条时换年份。
  useEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting || pendingJump.current) continue;
          const y = (entry.target as HTMLElement).dataset.year;
          setYear(y === 'unknown' || !y ? 'unknown' : Number(y));
        }
      },
      { rootMargin: '-12% 0px -78% 0px' },
    );
    el.querySelectorAll('[data-wall-heading]').forEach((h) => io.observe(h));
    return () => io.disconnect();
  }, [limit, groups]);

  const jump = (value: YearDialValue) => {
    const at = groups.findIndex((g) => (value === 'unknown' ? g.year === undefined : g.year === value));
    if (at < 0) return;
    setYear(value);
    pendingJump.current = groups[at]!.key;
    setLimit((n) => Math.max(n, slicesThrough(groups, at) + 1));
  };

  // 跳年份：先把那一组摆出来，摆好以后再滚过去。
  useEffect(() => {
    const key = pendingJump.current;
    if (!key) return;
    const heading = document.getElementById(headingId(key));
    if (!heading) return;
    heading.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
    const done = setTimeout(() => {
      pendingJump.current = null;
    }, reduced ? 0 : 600);
    return () => clearTimeout(done);
  });

  const toggleGroup = useCallback(
    (media: readonly Media[]) => {
      if (!select) return;
      const free = media.filter((m) => !select.kept?.has(m.id));
      const allOn = free.length > 0 && free.every((m) => select.selected.has(m.id));
      select.onToggle(
        free.map((m) => m.id),
        !allOn,
      );
    },
    [select],
  );

  let budget = limit;
  return (
    <div className={s.wall} ref={root}>
      {(years.length > 1 || (years.length > 0 && unknown)) && (
        <div className={s.dial}>
          <YearDial compact years={years} showAll={false} showUnknown={unknown} value={year} onChange={jump} aria-label="跳到哪一年的照片" />
        </div>
      )}
      {groups.map((group) => {
        if (budget <= 0) return null;
        const slices = group.slices.slice(0, budget);
        budget -= slices.length;
        const free = select ? group.media.filter((m) => !select.kept?.has(m.id)) : [];
        const allOn = free.length > 0 && free.every((m) => select!.selected.has(m.id));
        return (
          <section key={group.key} className={s.group} aria-labelledby={headingId(group.key)}>
            <div className={s.groupHead} id={headingId(group.key)} data-wall-heading="" data-year={group.year ?? 'unknown'}>
              <h3 className={s.groupTitle}>{group.label}</h3>
              {select && free.length > 0 && (
                <Button variant="text" size="sm" onClick={() => toggleGroup(group.media)}>
                  {allOn ? '这一组都不要' : '这一组都要'}
                </Button>
              )}
            </div>
            {slices.map((slice) => (
              <div key={slice.key} className={s.slice}>
                <PhotoMosaic
                  items={slice.media}
                  seed={`wall:${slice.key}`}
                  // 一个月只有一张时也按墙上的行高摆，不铺成整行宽的大图。
                  fillSingle={false}
                  aria-label={group.label}
                  renderItem={(m) => {
                    const n = (order.get(m.id) ?? 0) + 1;
                    return select ? (
                      <PickTile media={m} n={n} select={select} />
                    ) : (
                      <MosaicPhoto photo={m.variants.thumb} alt={photoLabel(m, n)} kind={m.kind} onClick={() => setOpen(n - 1)} />
                    );
                  }}
                />
              </div>
            ))}
          </section>
        );
      })}
      {limit < total && (
        <div ref={sentinel} className={s.more}>
          <Button variant="text" onClick={() => setLimit((n) => n + MORE_SLICES)}>
            再往前摆一些
          </Button>
        </div>
      )}
      {open !== null && !select && (
        <PhotoViewer media={flat} index={open} onIndexChange={setOpen} onClose={() => setOpen(null)} actions={actions} aria-label="照片墙" />
      )}
    </div>
  );
}
