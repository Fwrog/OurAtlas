import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Feather, Mail } from 'lucide-react';
import { yearsWithMemories } from '@/model/queries';
import { anniversaries, localToday, memoriesOnThisDay, yearMonths } from '@/model/stories';
import type { LocalDay } from '@/model/stories';
import type { AtlasIndex } from '@/model/types';
import type { FrameTarget, MapHandle, MapLink, MapPadding } from '@/map/types';
import { insidePadded, screenPoint } from '@/map/frame';
import { Button, EmptyState, YearDial, useIsPhoneLayout, yearDialMonths } from '@/ui';
import type { YearDialMonth, YearDialValue } from '@/ui';
import type { MapFocus } from './chrome';
import { frameInsets, uncoveredSpan } from './layout';
import type { LayoutMode } from './layout';
import { NO_FILTER, draftMarkers, filterKey, filterTargets, placeStamps, placeTargets, readFilter, stampMarkers, timelineLinkOf } from './markers';
import { FloatingPostcard, SheetPostcard } from './Postcard';
import { postcardOf } from './postcardData';
import s from './Atlas.module.css';

// 地图（MapLibre 与纸面底图的陆地数据）单独成块：首页和解锁页用不到它。
const MapCanvas = lazy(() => import('@/map/MapCanvas'));

/** 本机日历上的今天；隔夜回到这个标签页时跟着换。 */
function useToday(): LocalDay {
  const [today, setToday] = useState(() => localToday());
  useEffect(() => {
    const check = () => {
      const next = localToday();
      setToday((prev) => (prev.year === next.year && prev.month === next.month && prev.day === next.day ? prev : next));
    };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, []);
  return today;
}

export interface AtlasLayerProps {
  index: AtlasIndex;
  layout: LayoutMode;
  /** 当前页面用 useMapFocus 说明的地点；只在抽屉页生效。 */
  focus: MapFocus | null;
  /** 解锁后第一次进入：邮票依次盖下。 */
  arrival: boolean;
  /** 信纸抽屉此刻在视口里的位置；没有抽屉时 null。框选时让开它。 */
  sheetBox: () => DOMRect | null;
  /** 还没放上地图的地方（有回忆或心愿用到）。 */
  unmapped: number;
  /** 地点待补的到访有几次（决定「回忆都还没放上地图」时指向哪里）。 */
  placeless: number;
  /** 手机上排在左上角纸条最前面的提示（同步出错、只读设备）。 */
  notice?: ReactNode;
}

/**
 * 背后的大地图：照片邮票、日期轮、明信片、角落里的小纸条和信封。
 * 视野只在人的动作之后移动：第一次进入框住全部；之后只有拨日期轮、页面的 useMapFocus 内容变化、
 * 打开明信片（邮票不在可见处时平移过去）才动。数据同步、写字都不动视野；关掉抽屉回到地图时，
 * 只有这一年的邮票一枚都不在眼前，才框回来。
 */
export function AtlasLayer({ index, layout, focus, arrival, sheetBox, unmapped, placeless, notice }: AtlasLayerProps) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const phone = useIsPhoneLayout();
  const today = useToday();
  const mapRef = useRef<MapHandle | null>(null);
  const wrap = useRef<HTMLDivElement | null>(null);
  const dock = useRef<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const atlas = layout === 'map';

  // 只依赖这几张表：写字（voices）、同步元数据变了都不重算邮票。
  const stamps = useMemo(() => placeStamps(index), [index.places, index.visits, index.experiences, index.media, index.wishes]);
  const memoryTables = [index.experiences, index.visits, index.media] as const;
  const years = useMemo(() => yearsWithMemories(index), memoryTables);
  const months = useMemo(() => yearDialMonths(yearMonths(index)), memoryTables);
  const onThisDay = useMemo(() => memoriesOnThisDay(index, today)[0], [...memoryTables, today]);
  const together = useMemo(() => {
    const entry = anniversaries(index, today).find((a) => a.kind === 'together');
    return entry && (entry.dayNumber ? `在一起的第 ${entry.dayNumber} 天` : entry.text);
  }, [index.couple, index.experiences, today]);
  const hasUnknown = useMemo(() => stamps.some((st) => st.visits.some((v) => !v.marks)), [stamps]);
  const hasExperiences = Object.keys(index.experiences).length > 0;
  const visitStamps = stamps.some((st) => st.kind === 'visit');

  const filter = atlas ? readFilter(params) : NO_FILTER;
  const fKey = filterKey(filter);
  const selectedParam = atlas ? params.get('place') : null;
  const card = useMemo(() => (selectedParam ? postcardOf(index, selectedParam) : undefined), [index, selectedParam]);
  const selected = card ? selectedParam : null;

  const inSheet = layout === 'sheet';
  const focusIds = inSheet ? (focus?.placeIds ?? []) : [];
  const focusKey = focusIds.join('|');
  const highlightIds = inSheet ? (focus?.highlight ?? focus?.placeIds ?? []) : [];
  const highlightKey = highlightIds.join('|');
  const links = useMemo<MapLink[] | undefined>(() => (inSheet && focus?.links?.length ? [...focus.links] : undefined), [inSheet, focus]);

  const markers = useMemo(() => {
    const highlight = highlightKey ? new Set(highlightKey.split('|')) : null;
    const list = stampMarkers(stamps, { filter, highlight, selected });
    const wanted = [...(highlightKey ? highlightKey.split('|') : []), ...(focusKey ? focusKey.split('|') : []), ...(selected ? [selected] : [])];
    if (!wanted.length) return list;
    const extra = draftMarkers(index, wanted, new Set(stamps.map((st) => st.place.id)), selected);
    return extra.length ? [...list, ...extra] : list;
    // filter 由 fKey 代表；对象每次渲染都是新的。
  }, [stamps, fKey, highlightKey, focusKey, selected, index.places]);

  // 框选时让开的边：桌面让开信纸，手机让开半开的抽屉或明信片；地图页让开底部的日期轮。
  const latest = useRef({ layout, phone, sheetBox });
  latest.current = { layout, phone, sheetBox };
  const insets = useCallback((postcard = false): MapPadding => {
    const { layout, phone, sheetBox } = latest.current;
    const el = wrap.current;
    const width = el?.clientWidth ?? window.innerWidth;
    const height = el?.clientHeight ?? window.innerHeight;
    const origin = el?.getBoundingClientRect().left ?? 0;
    const box = layout === 'sheet' && !phone ? sheetBox() : null;
    const padding = frameInsets({
      layout, phone, width, height,
      sheet: box ? { left: box.left - origin, right: box.right - origin } : null,
      bottomUi: layout === 'map' && dock.current ? dock.current.offsetHeight + (phone ? 20 : 24) : 0,
      topUi: phone ? 56 : 0,
    });
    if (postcard && phone) padding.bottom = Math.max(padding.bottom, Math.round(height * 0.44) + 24);
    return padding;
  }, []);

  const frame = useCallback((targets: readonly FrameTarget[], animate: boolean) => {
    if (targets.length) mapRef.current?.frame(targets, { padding: insets(), animate });
  }, [insets]);

  /** 这些地方里有没有哪一个此刻在看得见的地方（让开日期轮、抽屉之后）。 */
  const anyInView = useCallback((targets: readonly FrameTarget[]) => {
    const view = mapRef.current?.getView();
    const el = wrap.current;
    if (!view || !el || !el.clientWidth || !el.clientHeight) return true;
    const { clientWidth: width, clientHeight: height } = el;
    const padding = insets();
    return targets.some((t) => {
      const p = screenPoint(view, t.point, width, height);
      return insidePadded(p.x, p.y, width, height, padding);
    });
  }, [insets]);

  const allTargets = useMemo<FrameTarget[]>(
    () => stamps.map((st) => ({ point: st.place.geo!.point, precision: st.place.geo!.precision })),
    [stamps],
  );

  // 上一次框选时的内容：同样的内容不再框第二次。
  const framedFocus = useRef('');
  const framedFilter = useRef<string | null>(null);
  const state = useRef({ focusKey, fKey, filter, atlas, allTargets, stamps, index, selected });
  state.current = { focusKey, fKey, filter, atlas, allTargets, stamps, index, selected };

  const onReady = useCallback(() => {
    const { focusKey, fKey, filter, atlas, allTargets, stamps, index, selected } = state.current;
    if (focusKey) {
      framedFocus.current = focusKey;
      frame(placeTargets(index, focusKey.split('|')), false);
    } else if (atlas && filter.year !== 'all') {
      frame(filterTargets(stamps, filter), false);
    } else {
      frame(allTargets, false);
    }
    if (atlas) framedFilter.current = fKey;
    const place = selected ? index.places[selected] : undefined;
    if (place?.geo) mapRef.current?.reveal(place.geo.point, insets(true));
    setReady(true);
  }, [frame, insets]);

  // 页面说明的地点变了：框选一次。清空时不动视野。
  useEffect(() => {
    if (!ready) return;
    if (!focusKey) {
      framedFocus.current = '';
      return;
    }
    if (framedFocus.current === focusKey) return;
    framedFocus.current = focusKey;
    frame(placeTargets(index, focusKey.split('|')), true);
  }, [ready, focusKey]);

  // 拨了日期轮：框住这一年（月）的地方。从抽屉回到地图时不动；只有这一年（月）的邮票一枚都不在眼前时
  // （比如刚才为一个地方放得很近），才框回来，免得对着一片空地图找不到邮票。
  useEffect(() => {
    if (!ready) return;
    if (!atlas) {
      framedFilter.current = null;
      return;
    }
    const targets = filter.year === 'all' ? allTargets : filterTargets(stamps, filter);
    if (framedFilter.current === null) {
      framedFilter.current = fKey;
      if (!anyInView(targets)) frame(targets, true);
      return;
    }
    if (framedFilter.current === fKey) return;
    framedFilter.current = fKey;
    frame(targets, true);
  }, [ready, atlas, fKey]);

  // 打开明信片：邮票不在看得见的地方（被半张明信片挡住、或从别处链接过来）时平移过去。
  useEffect(() => {
    if (!ready || !selected) return;
    const place = index.places[selected];
    if (place?.geo) mapRef.current?.reveal(place.geo.point, insets(true));
  }, [ready, selected]);

  // 缩放按钮、连线说明让到日期轮上面。
  useLayoutEffect(() => {
    const host = wrap.current;
    const el = dock.current;
    if (!host) return;
    if (!el) {
      host.style.removeProperty('--map-controls-bottom');
      host.style.removeProperty('--map-legend-bottom');
      return;
    }
    const update = () => {
      const bottom = (phone ? 20 : 24) + el.offsetHeight + 12;
      host.style.setProperty('--map-controls-bottom', `${bottom}px`);
      host.style.setProperty('--map-legend-bottom', `${bottom}px`);
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  });

  // 桌面和平板上抽屉开着时，连线说明「先后顺序，不是走过的路」和底图提示放到信纸旁边露出来的那段地图正中。
  useLayoutEffect(() => {
    const host = wrap.current;
    if (!host) return;
    const update = () => {
      const box = layout === 'sheet' && !phone ? sheetBox() : null;
      if (!box || !host.clientWidth) {
        host.style.removeProperty('--map-legend-left');
        host.style.removeProperty('--map-legend-max');
        return;
      }
      const origin = host.getBoundingClientRect().left;
      const open = uncoveredSpan(host.clientWidth, { left: box.left - origin, right: box.right - origin });
      host.style.setProperty('--map-legend-left', `${Math.round((open.from + open.to) / 2)}px`);
      host.style.setProperty('--map-legend-max', `${Math.max(120, Math.round(open.to - open.from) - 32)}px`);
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(host);
    return () => observer.disconnect();
  });

  const openPostcard = useCallback((id: string) => {
    if (latest.current.layout !== 'map') {
      // 抽屉开着时点背后的邮票：直接翻到这个地方的页面。
      navigate(`/p/${id}`);
      return;
    }
    setParams((p) => {
      p.set('place', id);
      return p;
    }, hasPlace(location.search)
      ? { replace: true, state: location.state }
      : { state: { postcard: true } });
  }, [navigate, setParams, location.search, location.state]);

  const closePostcard = useCallback(() => {
    if ((location.state as { postcard?: boolean } | null)?.postcard) navigate(-1);
    else setParams((p) => {
      p.delete('place');
      return p;
    }, { replace: true });
  }, [location.state, navigate, setParams]);

  const changeYear = (next: YearDialValue) => setParams((p) => {
    if (next === 'all') p.delete('year');
    else p.set('year', String(next));
    p.delete('month');
    return p;
  }, { replace: true });

  const changeMonth = (next: YearDialMonth) => setParams((p) => {
    if (next === null) p.delete('month');
    else p.set('month', String(next));
    return p;
  }, { replace: true });

  // 「全部」或这一年再点一次：不管刚才放得多近，都把这些邮票框回眼前。
  const reframe = () => frame(filter.year === 'all' ? allTargets : filterTargets(stamps, filter), true);

  const year = filter.year;
  const timeLink = timelineLinkOf(filter);
  const yearLink = timeLink && (
    <Link className={s.yearLink} to={timeLink.to}>{timeLink.label}</Link>
  );
  const firstMemory = onThisDay?.items[0];

  return (
    <div ref={wrap} className={s.layer} data-layout={layout}>
      <Suspense fallback={<div className={s.unfolding}><span>正在展开地图</span></div>}>
        <MapCanvas ref={mapRef} markers={markers} links={links} markerStyle="stamp" gestures="full"
          onReady={onReady} arrival={arrival} onMarkerClick={openPostcard} className={s.map}
          popup={atlas && card && !phone ? {
            markerId: card.place.id,
            content: <FloatingPostcard data={card} onClose={closePostcard} />,
            inset: { bottom: (dock.current?.offsetHeight ?? 0) + 36 },
          } : undefined} />
      </Suspense>

      {atlas && (
        <>
          <div className={s.slips}>
            {notice && <div className={s.notice}>{notice}</div>}
            {unmapped > 0 && (
              <Link to="/tidy" className={s.slip}>还有 {unmapped} 个地方没放上地图</Link>
            )}
            {firstMemory && onThisDay && (
              <Link to={`/e/${firstMemory.experience.id}`} className={s.envelope}
                aria-label={`${onThisDay.yearsAgo} 年前的今天：${firstMemory.experience.title.trim() || '没有名字的回忆'}`}>
                <Mail size={16} aria-hidden />
                <span>{onThisDay.yearsAgo} 年前的今天</span>
              </Link>
            )}
          </div>

          {!hasExperiences ? (
            <div className={s.center}>
              <EmptyState size="page" illustration="envelope" title="第一封信，写在哪里？"
                action={<Button variant="primary" href="#/new" iconStart={<Feather size={16} />}>写下第一段回忆</Button>}>
                放一张照片，或者先写几句。时间和地点可以以后再补。
              </EmptyState>
            </div>
          ) : !visitStamps && (
            <div className={s.center}>
              <EmptyState illustration="stamp"
                title={unmapped + placeless > 0 ? '回忆都在，只是还没放上地图' : '回忆都在时间线里'}
                action={unmapped + placeless > 0
                  ? <Button href="#/tidy">去补上地点</Button>
                  : <Button href="#/time">翻开时间线</Button>} />
            </div>
          )}

          {(years.length > 0 || together) && (
            <div ref={dock} className={s.dock}>
              {(together || yearLink) && (
                <p className={s.dockNote}>
                  {together && <span className={s.together}>{together}</span>}
                  {yearLink}
                </p>
              )}
              {years.length > 0 && (
                <YearDial years={years} value={year} onChange={changeYear} onReselect={reframe} showUnknown={hasUnknown}
                  months={months} month={filter.month} onMonthChange={changeMonth} className={s.dial} />
              )}
            </div>
          )}

          {card && phone && (
            <SheetPostcard key={card.place.id} data={card} onClose={closePostcard}
              onExpand={() => navigate(`/p/${card.place.id}`, { replace: true, state: { from: 'postcard' } })} />
          )}
        </>
      )}
    </div>
  );
}

/** 已经开着一张明信片时换成另一张：替换，不在历史里多留一步。 */
function hasPlace(search: string): boolean {
  return new URLSearchParams(search).has('place');
}

