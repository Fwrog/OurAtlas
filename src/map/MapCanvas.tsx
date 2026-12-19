import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Layers, Minus, Plus } from 'lucide-react';
import { LngLatBounds, Map as LibreMap, MercatorCoordinate, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import Supercluster from 'supercluster';
import { gcj02ToWgs84, isValidGeoPoint, precisionRadiusM, wgs84ToGcj02 } from '@/model/geo';
import type { GeoPoint } from '@/model/types';
import { useAppStore } from '@/state/store';
import type { BlobLike } from '@/ui/BlobSource';
import { Button } from '@/ui/Button';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { IconButton } from '@/ui/IconButton';
import { Postmark } from '@/ui/Postmark';
import { StampMarker } from '@/ui/StampMarker';
import { REDUCED_MOTION_QUERY, useReducedMotion } from '@/ui/useMediaQuery';
import { cx } from '@/ui/cx';
import { osmTileRequest, paperStyle, providerName, recolorVector, streetStyle } from './basemaps';
import { clampPadding, frameMaxZoom, insidePadded, targetBounds, toPadding } from './frame';
import { loadLand } from './landLoader';
import { PaperWorld } from './PaperWorld';
import type { FrameTarget, MapCanvasProps, MapHandle, MapMarker, MapPadding } from './types';
import 'maplibre-gl/dist/maplibre-gl.css';
import styles from './MapCanvas.module.css';

// Vite 重命名主模块后，按 MapLibre 的默认相邻路径找不到 worker。
setWorkerUrl(workerUrl);

const identity = (point: GeoPoint) => point;
const DEFAULT_MAX_PHOTOS = 40;
/** 盖戳的到达动画：每枚 240ms，最晚一枚在 900ms 时开始，总共不超过 1.2 秒。 */
const ARRIVAL_SPREAD_MS = 900;
const ARRIVAL_TOTAL_MS = 1200;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/** 首次进入：框住全部标记（有选中的就框住选中的）。没有标记时显示整个世界。 */
function fitMarkers(map: LibreMap, markers: MapMarker[], project: (point: GeoPoint) => GeoPoint, paper: boolean, padding = 62) {
  const selected = markers.find(m => m.selected);
  const targets = selected ? [selected] : markers;
  const box = targetBounds(targets, project);
  if (!box) {
    const zoom = Math.log2(Math.max(256, map.getContainer().clientWidth) / 512);
    map.jumpTo({ center: [0, 20], zoom });
    return;
  }
  frameBox(map, box, padding, false, frameMaxZoom(paper, targets));
}

function frameBox(map: LibreMap, box: NonNullable<ReturnType<typeof targetBounds>>, padding: number | MapPadding, animate: boolean, maxZoom: number) {
  const { clientWidth: width, clientHeight: height } = map.getContainer();
  if (!width || !height) return;
  map.fitBounds(new LngLatBounds([box.west, box.south], [box.east, box.north]), {
    padding: clampPadding(toPadding(padding), width, height),
    maxZoom,
    linear: true,
    duration: animate && !prefersReducedMotion() ? 600 : 0,
  });
}

interface StampItem {
  type: 'marker';
  key: string;
  marker: MapMarker;
  lng: number;
  lat: number;
}

interface ClusterItem {
  type: 'cluster';
  key: string;
  id: number;
  count: number;
  /** 聚合里还有几枚没变淡的邮票；为 0 时整叠一起变淡。 */
  active: number;
  /** 按标记顺序（最近的在前）挑出的前三枚，用来画叠放的封面。 */
  leaves: MapMarker[];
  lng: number;
  lat: number;
}

type Item = StampItem | ClusterItem;

interface View {
  zoom: number;
  west: number;
  south: number;
  east: number;
  north: number;
}

/** 当前视野向四周各扩一半：拖动时邮票已经在那里，不用等停下来才出现。 */
function viewOf(map: LibreMap): View {
  const b = map.getBounds();
  const dx = (b.getEast() - b.getWest()) / 2;
  const dy = (b.getNorth() - b.getSouth()) / 2;
  return {
    zoom: Math.floor(map.getZoom()),
    west: Math.max(-180, b.getWest() - dx),
    east: Math.min(180, b.getEast() + dx),
    south: Math.max(-85, b.getSouth() - dy),
    north: Math.min(85, b.getNorth() + dy),
  };
}

function sameView(a: View, b: View) {
  return a.zoom === b.zoom && a.west === b.west && a.east === b.east && a.south === b.south && a.north === b.north;
}

/** 照片邮票：标记对象不变时不重新渲染，拖动地图只改外层的位置。 */
const Stamp = memo(function Stamp({ marker, photo, behind, onSelect }: {
  marker: MapMarker;
  photo: BlobLike | null;
  behind?: (BlobLike | null | undefined)[];
  onSelect?: (id: string) => void;
}) {
  return (
    <StampMarker
      label={marker.label ?? ''}
      photo={photo}
      behind={behind}
      date={marker.date}
      count={marker.count}
      variant={marker.kind === 'wish' ? 'wish' : marker.moment ? 'moment' : 'visit'}
      momentLabel={marker.moment?.label}
      dimmed={marker.dimmed}
      selected={marker.selected}
      onClick={onSelect ? () => onSelect(marker.id) : undefined}
    />
  );
});

/** 旧样式：只有邮戳（公开页、分享页、选地点时用），以及照片地图上「正在放置」「讲到但没去过」的草稿戳。 */
const PostmarkMark = memo(function PostmarkMark({ marker, onSelect }: { marker: MapMarker; onSelect?: (id: string) => void }) {
  const variant = marker.kind === 'place' ? 'visit' : marker.kind;
  const body = (
    <>
      <Postmark date={marker.date} label={marker.label} count={marker.count} size={marker.selected ? 60 : 48}
        selected={marker.selected} dimmed={marker.dimmed} variant={variant} decorative={!!onSelect} />
      {marker.label && <span className={styles.label}>{marker.label}</span>}
    </>
  );
  return onSelect
    ? <button type="button" className={styles.mark} aria-label={marker.label || '这个位置'}
        aria-current={marker.selected || undefined} onClick={() => onSelect(marker.id)}>{body}</button>
    : <span className={styles.mark}>{body}</span>;
});

interface MarksProps {
  map: LibreMap;
  project: (point: GeoPoint) => GeoPoint;
  markers: MapMarker[];
  links: NonNullable<MapCanvasProps['links']>;
  markerStyle: 'postmark' | 'stamp';
  interactive: boolean;
  onMarkerClick?: (id: string) => void;
  arrival: boolean;
  popup?: MapCanvasProps['popup'];
  maxPhotos: number;
}

/**
 * 地图上的标记层。React 只在「看得见的那批标记」变化时（缩放跨级、停下来、数据变了）重新渲染；
 * 拖动时在 MapLibre 的同一帧里直接改每个标记的 transform，邮票不会落后地图一拍，也不会每帧重画几百个 SVG。
 */
function Marks({ map, project, markers, links, markerStyle, interactive, onMarkerClick, arrival, popup, maxPhotos }: MarksProps) {
  const [view, setView] = useState(() => viewOf(map));
  const reduced = useReducedMotion();
  const clickRef = useRef(onMarkerClick);
  clickRef.current = onMarkerClick;
  const select = useCallback((id: string) => clickRef.current?.(id), []);
  const onSelect = interactive && onMarkerClick ? select : undefined;

  const order = useMemo(() => new Map(markers.map((m, i) => [m.id, i])), [markers]);
  const clusters = useMemo(() => {
    const index = new Supercluster<MapMarker, { active: number }>({
      radius: 64,
      maxZoom: 16,
      map: (m) => ({ active: m.dimmed ? 0 : 1 }),
      reduce: (into, from) => {
        into.active += from.active;
      },
    });
    index.load(markers.filter(m => isValidGeoPoint(m.point)).map(marker => {
      const { lng, lat } = project(marker.point);
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties: marker };
    }));
    return index;
  }, [markers, project]);

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const feature of clusters.getClusters([view.west, view.south, view.east, view.north], view.zoom)) {
      const [lng, lat] = feature.geometry.coordinates as [number, number];
      const props = feature.properties;
      if ('cluster' in props && props.cluster) {
        const id = props.cluster_id;
        const leaves = clusters.getLeaves(id, 60).map(f => f.properties)
          .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)).slice(0, 3);
        out.push({ type: 'cluster', key: `c${id}`, id, count: props.point_count, active: props.active, leaves, lng, lat });
      } else {
        const marker = props as MapMarker;
        out.push({ type: 'marker', key: `m${marker.id}`, marker, lng, lat });
      }
    }
    return out;
  }, [clusters, view, order]);

  // 只解密有限几张封面：选中的、在视野里的、最近的优先；变淡的邮票只剩一个小方块，不解密。
  const photos = useMemo(() => {
    const grants = new Map<string, { photo: BlobLike | null; behind?: (BlobLike | null | undefined)[] }>();
    if (markerStyle !== 'stamp') return grants;
    const bounds = map.getBounds();
    const rank = (item: Item) => {
      const first = item.type === 'marker' ? item.marker : item.leaves[0];
      const inView = bounds.contains([item.lng, item.lat]) ? 0 : 1;
      return (first?.selected ? 0 : 2) + inView * 1 + (order.get(first?.id ?? '') ?? 0) / (markers.length + 1);
    };
    let budget = maxPhotos;
    for (const item of [...items].sort((a, b) => rank(a) - rank(b))) {
      const dimmed = item.type === 'marker' ? !!item.marker.dimmed : item.active === 0;
      const faces = item.type === 'marker' ? [item.marker.photo, ...(item.marker.behind ?? [])] : item.leaves.map(l => l.photo);
      if (dimmed || budget <= 0 || !faces[0]) {
        grants.set(item.key, { photo: null });
        continue;
      }
      const granted = faces.slice(0, Math.min(3, budget));
      budget -= granted.filter(Boolean).length;
      grants.set(item.key, { photo: granted[0] ?? null, behind: granted.length > 1 ? granted.slice(1) : undefined });
    }
    return grants;
    // 视野停下来（view 变了）才重新分配，拖动途中不换。
  }, [items, markerStyle, maxPhotos, order, markers.length, map]);

  // 到达动画：离视野中心近的先落下。
  const [arriving, setArriving] = useState<Map<string, number> | null>(null);
  const arrivalStarted = useRef(false);
  useEffect(() => {
    if (!arrival || arrivalStarted.current || !items.length) return;
    arrivalStarted.current = true;
    if (reduced) return;
    const center = map.project(map.getCenter());
    const ranked = items
      .map(item => {
        const p = map.project([item.lng, item.lat]);
        return { key: item.key, d: Math.hypot(p.x - center.x, p.y - center.y) };
      })
      .sort((a, b) => a.d - b.d);
    const step = Math.min(24, ARRIVAL_SPREAD_MS / Math.max(1, ranked.length - 1));
    setArriving(new Map(ranked.map((r, i) => [r.key, Math.round(i * step)])));
    const timer = setTimeout(() => setArriving(null), ARRIVAL_TOTAL_MS);
    return () => clearTimeout(timer);
  }, [arrival, items, map, reduced]);

  const slots = useRef(new Map<string, HTMLElement>());
  const areas = useRef(new Map<string, SVGCircleElement>());
  const lines = useRef<(SVGLineElement | null)[]>([]);
  const popupEl = useRef<HTMLDivElement | null>(null);
  const latest = useRef({ items, links, popup, markers, project, view });
  latest.current = { items, links, popup, markers, project, view };

  // 每一帧：按当前视野摆放邮票、范围圈、连线和明信片。
  const place = useCallback(() => {
    const { items, links, popup, markers, project, view } = latest.current;
    const zoom = map.getZoom();
    if (Math.floor(zoom) !== view.zoom) setView(viewOf(map));
    const scale = 512 * 2 ** zoom;
    for (const item of items) {
      const p = map.project([item.lng, item.lat]);
      const el = slots.current.get(item.key);
      if (el) el.style.transform = `translate(${p.x}px, ${p.y}px)`;
      const circle = areas.current.get(item.key);
      if (circle && item.type === 'marker') {
        const meters = precisionRadiusM(item.marker.precision);
        const r = meters * MercatorCoordinate.fromLngLat([item.lng, item.lat]).meterInMercatorCoordinateUnits() * scale;
        circle.setAttribute('cx', String(p.x));
        circle.setAttribute('cy', String(p.y));
        circle.setAttribute('r', String(r));
      }
    }
    links.forEach((link, i) => {
      const line = lines.current[i];
      if (!line) return;
      const a = map.project(project(link.from));
      const b = map.project(project(link.to));
      line.setAttribute('x1', String(a.x));
      line.setAttribute('y1', String(a.y));
      line.setAttribute('x2', String(b.x));
      line.setAttribute('y2', String(b.y));
    });
    const card = popupEl.current;
    if (card && popup) {
      const { clientWidth: W, clientHeight: H } = map.getContainer();
      const inset = { top: 12, right: 12, bottom: 12, left: 12, ...popup.inset };
      const w = card.offsetWidth;
      const h = card.offsetHeight;
      const marker = markers.find(m => m.id === popup.markerId);
      let left: number;
      let top: number;
      let ox = w / 2;
      let oy = 0;
      if (marker && isValidGeoPoint(marker.point)) {
        const p = map.project(project(marker.point));
        const gap = 40;
        left = p.x + gap;
        if (left + w > W - inset.right) left = p.x - gap - w;
        if (left < inset.left) left = Math.min(Math.max(inset.left, p.x - w / 2), W - inset.right - w);
        top = Math.min(Math.max(inset.top, p.y - h * 0.35), H - inset.bottom - h);
        top = Math.max(inset.top, top);
        ox = p.x - left;
        oy = p.y - top;
      } else {
        // 这个地方不在地图上（还没有坐标）：贴在右侧。
        left = W - inset.right - w;
        top = Math.max(inset.top, Math.min((H - h) / 2, H - inset.bottom - h));
      }
      card.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
      card.style.setProperty('--origin', `${Math.round(ox)}px ${Math.round(oy)}px`);
    }
  }, [map]);

  useLayoutEffect(place);

  useEffect(() => {
    const settle = () => setView(prev => {
      const next = viewOf(map);
      return sameView(prev, next) ? prev : next;
    });
    map.on('move', place);
    map.on('moveend', settle);
    map.on('resize', settle);
    return () => {
      map.off('move', place);
      map.off('moveend', settle);
      map.off('resize', settle);
    };
  }, [map, place]);

  // 明信片的尺寸会变（翻封面、图片到了）：重新摆一次。
  useEffect(() => {
    const card = popupEl.current;
    if (!card || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => place());
    observer.observe(card);
    return () => observer.disconnect();
  }, [popup?.markerId, place]);

  const register = (key: string) => (el: HTMLElement | null) => {
    if (el) slots.current.set(key, el);
    else slots.current.delete(key);
  };
  const registerArea = (key: string) => (el: SVGCircleElement | null) => {
    if (el) areas.current.set(key, el);
    else areas.current.delete(key);
  };

  const zoomInto = (item: ClusterItem) => {
    const zoom = Math.min(clusters.getClusterExpansionZoom(item.id), 18);
    const options = { center: [item.lng, item.lat] as [number, number], zoom };
    if (prefersReducedMotion()) map.jumpTo(options);
    else map.easeTo({ ...options, duration: 450 });
  };

  return (
    <div className={styles.marks}>
      <svg width="100%" height="100%" aria-hidden="true" className={styles.overlay}>
        {items.map(item => item.type === 'marker' && item.marker.precision !== 'exact' && (
          <circle key={item.key} ref={registerArea(item.key)}
            className={cx(styles.area, item.marker.kind === 'wish' && styles.wishArea, item.marker.dimmed && styles.dimmedArea)} />
        ))}
        {links.map((link, i) => (
          <line key={i} ref={(el) => { lines.current[i] = el; }} className={styles.link}
            strokeDasharray={link.style === 'recorded' ? '5 5' : undefined} />
        ))}
      </svg>
      {items.map(item => {
        const delay = arriving?.get(item.key);
        const className = cx(
          styles.slot,
          delay !== undefined && styles.arrive,
          item.type === 'marker' && item.marker.selected && styles.raised,
          item.type === 'marker' && item.marker.dimmed && styles.sunken,
        );
        const style = { '--arrive-delay': `${delay ?? 0}ms` } as CSSProperties;
        if (item.type === 'cluster') {
          const grant = photos.get(item.key);
          const first = item.leaves[0];
          return (
            <div key={item.key} ref={register(item.key)} className={className} style={style}>
              {markerStyle === 'stamp' ? (
                <StampMarker label={first?.label ?? ''} photo={grant?.photo} behind={grant?.behind}
                  date={first?.date} count={item.count} dimmed={item.active === 0}
                  aria-label={`这里聚着 ${item.count} 个地方，放大看看`}
                  onClick={interactive ? () => zoomInto(item) : undefined} />
              ) : (
                <button type="button" className={styles.cluster} disabled={!interactive}
                  aria-label={`放大查看这 ${item.count} 个地方`} onClick={() => zoomInto(item)}>
                  {item.count}
                </button>
              )}
            </div>
          );
        }
        const grant = photos.get(item.key);
        return (
          <div key={item.key} ref={register(item.key)} className={className} style={style}>
            {markerStyle === 'stamp' && (item.marker.kind === 'place' || item.marker.kind === 'wish')
              ? <Stamp marker={item.marker} photo={grant?.photo ?? null} behind={grant?.behind} onSelect={onSelect} />
              : <PostmarkMark marker={item.marker} onSelect={onSelect} />}
          </div>
        );
      })}
      {popup && (
        <div key={popup.markerId} ref={popupEl} className={styles.popup}>
          {popup.content}
        </div>
      )}
    </div>
  );
}

const locale = {
  'Map.Title': '回忆地图',
  'AttributionControl.ToggleAttribution': '查看地图来源',
  'CooperativeGesturesHandler.WindowsHelpText': '按住 Ctrl 再滚动，才会缩放地图',
  'CooperativeGesturesHandler.MacHelpText': '按住 ⌘ 再滚动，才会缩放地图',
  'CooperativeGesturesHandler.MobileHelpText': '用两根手指拖动地图',
};

const MapCanvas = forwardRef<MapHandle, MapCanvasProps>(function MapCanvas({
  markers, links, basemap, interactive = true, initialView, refitOnChange, onMarkerClick, onMapClick,
  controls = true, className, children, markerStyle = 'postmark', gestures = 'cooperative', onReady,
  arrival = false, popup, maxPhotos = DEFAULT_MAX_PHOTOS,
}, ref) {
  const device = useAppStore(s => s.device);
  const unlocked = useAppStore(s => s.phase === 'unlocked');
  const setDevice = useAppStore(s => s.setDevice);
  const detail = unlocked && (basemap ?? device.basemap) === 'detail' ? device.detail : null;
  // 纸面底图上框一个地方时不放得太近（frameMaxZoom）。放图钉的小地图例外：点一下就要落在附近。
  const paper = !detail && !onMapClick;
  const gcj = detail?.provider === 'amap' || (detail?.provider === 'custom' && detail.coord === 'gcj02');
  const project = gcj ? wgs84ToGcj02 : identity;
  const restore = gcj ? gcj02ToWgs84 : identity;
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<LibreMap>();
  const [noGL, setNoGL] = useState(false);
  const [tileError, setTileError] = useState(false);
  const [confirmOnline, setConfirmOnline] = useState(false);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  const handle = useMemo<MapHandle>(() => ({
    flyTo(point, zoom) {
      if (!map) return;
      const options = { center: project(point), zoom: zoom ?? map.getZoom() };
      if (prefersReducedMotion()) map.jumpTo(options);
      else map.flyTo(options);
    },
    fitTo(points, opts) {
      if (!map) return;
      const box = targetBounds(points.map(point => ({ point, precision: 'exact' as const })), project);
      if (!box) return;
      const { clientWidth: width, clientHeight: height } = map.getContainer();
      if (!width || !height) return;
      map.fitBounds(new LngLatBounds([box.west, box.south], [box.east, box.north]), {
        padding: clampPadding(toPadding(opts?.padding), width, height), maxZoom: opts?.maxZoom ?? 12, duration: 0,
      });
    },
    getView() {
      if (!map) return initialView ?? { center: { lat: 0, lng: 0 }, zoom: 0 };
      const { lat, lng } = map.getCenter();
      return { center: restore({ lat, lng }), zoom: map.getZoom() };
    },
    frame(targets: readonly FrameTarget[], opts) {
      if (!map) return;
      const box = targetBounds(targets, project);
      if (box) frameBox(map, box, opts?.padding ?? 62, opts?.animate ?? true, frameMaxZoom(paper, targets));
    },
    reveal(point, padding) {
      if (!map || !isValidGeoPoint(point)) return;
      const { clientWidth: width, clientHeight: height } = map.getContainer();
      if (!width || !height) return;
      const pad = clampPadding(toPadding(padding, 48), width, height);
      const center = project(point);
      const p = map.project(center);
      if (insidePadded(p.x, p.y, width, height, pad)) return;
      // 用 offset 而不是 padding：MapLibre 会把 easeTo 的 padding 一直记在地图上。
      const offset: [number, number] = [(pad.left - pad.right) / 2, (pad.top - pad.bottom) / 2];
      if (prefersReducedMotion()) map.jumpTo({ center, offset } as Parameters<LibreMap['jumpTo']>[0]);
      else map.easeTo({ center, offset, duration: 500 });
    },
  }), [map, project, restore, initialView, paper]);

  useImperativeHandle(ref, () => handle, [handle]);

  useEffect(() => {
    let instance: LibreMap;
    try {
      instance = new LibreMap({
        container: container.current!, interactive, renderWorldCopies: false,
        dragRotate: false, touchPitch: false, maxPitch: 0, minZoom: -1,
        cooperativeGestures: interactive && gestures === 'cooperative',
        attributionControl: { compact: false, customAttribution: '' },
        locale,
      });
    } catch {
      setNoGL(true);
      return;
    }
    instance.touchZoomRotate.disableRotation();
    instance.keyboard.disableRotation();
    if (initialView) instance.jumpTo({ center: project(initialView.center), zoom: initialView.zoom });
    else fitMarkers(instance, markers, project, paper);
    setMap(instance);
    return () => instance.remove();
  }, [interactive]);

  const readyFor = useRef<LibreMap>(undefined);
  useEffect(() => {
    if (!map || readyFor.current === map) return;
    readyFor.current = map;
    onReadyRef.current?.(handle);
  }, [map, handle]);

  const previousGCJ = useRef(gcj);
  useEffect(() => {
    if (!map) return;
    let live = true;
    setTileError(false);
    const report = () => setTileError(true);
    map.on('error', report);
    if (gcj !== previousGCJ.current) {
      const center = map.getCenter();
      map.jumpTo({ center: gcj ? wgs84ToGcj02(center) : gcj02ToWgs84(center) });
      previousGCJ.current = gcj;
    }
    map.setTransformRequest(detail?.provider === 'osm' ? osmTileRequest : null);
    if (detail) {
      const style = streetStyle(detail);
      map.setStyle(style, typeof style === 'string'
        ? { diff: false, transformStyle: (_previous, next) => recolorVector(next) }
        : { diff: false });
    } else {
      // 纸面底图的陆地数据单独成块，到了再画；没下载下来就提示刷新。
      loadLand().then(
        land => { if (live) map.setStyle(paperStyle(land), { diff: false }); },
        () => { if (live) setTileError(true); },
      );
    }
    return () => {
      live = false;
      map.off('error', report);
    };
  }, [map, detail, gcj]);

  useEffect(() => {
    if (map && refitOnChange) fitMarkers(map, markers, project, paper);
    // 只在标记变了时重新框；切换底图不动视野。
  }, [map, refitOnChange, markers, project]);

  useEffect(() => {
    if (!map || !interactive || !onMapClick) return;
    const sub = map.on('click', ({ lngLat: { lat, lng } }) => {
      const point = restore({ lat, lng });
      if (isValidGeoPoint(point)) onMapClick(point);
    });
    return () => sub.unsubscribe();
  }, [map, interactive, onMapClick, restore]);

  const tentative = links?.some(link => link.style !== 'confirmed');

  return (
    <div className={cx(styles.root, className)} data-marker-style={markerStyle}>
      <div ref={container} className={cx(styles.canvas, !!onMapClick && styles.picking)} />
      {noGL && <>
        <PaperWorld className={styles.canvas} />
        <p className={styles.message}>这个浏览器没有开启 WebGL，地图只能显示成一张静态的纸。</p>
      </>}
      {map && <>
        <Marks map={map} project={project} markers={markers} links={links ?? []} markerStyle={markerStyle}
          interactive={interactive} onMarkerClick={onMarkerClick} arrival={arrival} popup={popup} maxPhotos={maxPhotos} />
        {tileError && <p className={styles.message} role="status">
          {detail && !basemap
            ? <>街道底图没能载入。<button type="button" onClick={() => setDevice({ basemap: 'paper' })}>换回纸面底图</button></>
            : '底图没能载入。连上网以后刷新页面再试。'}
        </p>}
        {tentative ? <p className={styles.legend}>先后顺序，不是走过的路</p> : null}
        {controls && interactive && (
          <div className={styles.controls}>
            {unlocked && !basemap && <Button size="sm" iconStart={<Layers size={15} />}
              onClick={() => detail ? setDevice({ basemap: 'paper' }) : setConfirmOnline(true)}>
              {detail ? '纸面' : '街道'}
            </Button>}
            <div className={styles.zoom}>
              <IconButton aria-label="放大地图" icon={<Plus size={18} />} onClick={() => map.zoomIn()} />
              <IconButton aria-label="缩小地图" icon={<Minus size={18} />} onClick={() => map.zoomOut()} />
            </div>
          </div>
        )}
      </>}
      <ConfirmDialog open={confirmOnline && unlocked} title="切换到街道底图？"
        description={`${providerName(device.detail)} 会收到你的 IP${device.detail.provider === 'osm' ? '、本站来源' : ''}和大致浏览区域。这台设备以后解锁时会继续使用街道底图，直到你切回纸面。`}
        confirmLabel="使用街道底图" onCancel={() => setConfirmOnline(false)}
        onConfirm={() => { setDevice({ basemap: 'detail' }); setConfirmOnline(false); }} />
      {children}
    </div>
  );
});

export default MapCanvas;

export type { MapCanvasProps, MapHandle };
