/**
 * 框选视野的纯计算：把一组地点（连同精度范围）换成经纬度边界，把让位的 padding 收拾到地图放得下。
 * 不依赖 MapLibre，方便测试。坐标是 WGS-84；GCJ-02 底图由 MapCanvas 先换算再传进来。
 */
import { isValidGeoPoint, precisionRadiusM } from '@/model/geo';
import type { GeoPoint } from '@/model/types';
import type { FrameTarget, MapPadding } from './types';

const METERS_PER_DEGREE = 111_320;
/** 框选时最多放大到这一级：精确到一张长椅的地方，也要看得见周围的街。 */
export const FRAME_MAX_ZOOM = 15;
/** 纸面底图只有 1:50m 的海岸线，再放大只剩一片米色：只框一个地方时停在还认得出海岸的这一级。 */
export const PAPER_SINGLE_MAX_ZOOM = 7;
/** 墨卡托投影在两极无穷远，边界停在这里。 */
const MAX_LAT = 85;

/**
 * 框选时最多放大到几级。街道底图到 15 级（精度不是 exact 的，范围圈已经算进框里，自然停得更远）。
 * 纸面底图上只有一个地方（或几个落在同一点）时最多 7 级，免得满屏米色；几个地方时照常框住，看得清先后连线。
 */
export function frameMaxZoom(paper: boolean, targets: readonly FrameTarget[]): number {
  if (!paper) return FRAME_MAX_ZOOM;
  const points = new Set(targets.filter((t) => isValidGeoPoint(t.point)).map((t) => `${t.point.lat},${t.point.lng}`));
  return points.size > 1 ? FRAME_MAX_ZOOM : PAPER_SINGLE_MAX_ZOOM;
}

/**
 * 地图停在 view（中心与缩放）时，一个点落在容器里的哪个像素（Web 墨卡托，MapLibre 的 512 像素瓦片）。
 * 用来判断某些地点此刻在不在眼前，不必再向地图要一次。
 */
export function screenPoint(view: { center: GeoPoint; zoom: number }, point: GeoPoint, width: number, height: number): { x: number; y: number } {
  const world = 512 * 2 ** view.zoom;
  const x = (lng: number) => ((lng + 180) / 360) * world;
  const y = (lat: number) => {
    const clamped = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
    return ((180 - (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (clamped * Math.PI) / 360))) / 360) * world;
  };
  return { x: width / 2 + x(point.lng) - x(view.center.lng), y: height / 2 + y(point.lat) - y(view.center.lat) };
}

export interface Bounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

/**
 * 一组地点的外接框。精度不是 exact 的，把它的范围圈一起框进去，免得「城市级」的地点被放大成一条街。
 * 没有合法坐标时返回 null。
 */
export function targetBounds(targets: readonly FrameTarget[], project: (p: GeoPoint) => GeoPoint = (p) => p): Bounds | null {
  let box: Bounds | null = null;
  for (const target of targets) {
    if (!isValidGeoPoint(target.point)) continue;
    const { lat, lng } = project(target.point);
    const r = precisionRadiusM(target.precision);
    const dLat = r / METERS_PER_DEGREE;
    const dLng = r / (METERS_PER_DEGREE * Math.max(0.05, Math.cos((lat * Math.PI) / 180)));
    const west = Math.max(-180, lng - dLng);
    const east = Math.min(180, lng + dLng);
    const south = Math.max(-MAX_LAT, lat - dLat);
    const north = Math.min(MAX_LAT, lat + dLat);
    box = box
      ? { west: Math.min(box.west, west), south: Math.min(box.south, south), east: Math.max(box.east, east), north: Math.max(box.north, north) }
      : { west, south, east, north };
  }
  return box;
}

export function toPadding(padding: number | MapPadding | undefined, fallback = 62): MapPadding {
  if (padding === undefined) return { top: fallback, right: fallback, bottom: fallback, left: fallback };
  if (typeof padding === 'number') return { top: padding, right: padding, bottom: padding, left: padding };
  return padding;
}

/**
 * 让出来的边太多时（窄屏上左边一张宽信纸），按比例收小，保证中间至少留下 minInner 像素给地图，
 * 否则 MapLibre 会拒绝框选。
 */
export function clampPadding(padding: MapPadding, width: number, height: number, minInner = 96): MapPadding {
  const fit = (a: number, b: number, size: number): [number, number] => {
    const room = Math.max(0, size - Math.min(minInner, size));
    const used = Math.max(0, a) + Math.max(0, b);
    if (used <= room) return [Math.max(0, a), Math.max(0, b)];
    const k = used ? room / used : 0;
    return [Math.max(0, a) * k, Math.max(0, b) * k];
  };
  const [left, right] = fit(padding.left, padding.right, width);
  const [top, bottom] = fit(padding.top, padding.bottom, height);
  return { top, right, bottom, left };
}

/** 一个屏幕上的点是否落在让开 padding 之后的区域里。 */
export function insidePadded(x: number, y: number, width: number, height: number, padding: MapPadding): boolean {
  return x >= padding.left && x <= width - padding.right && y >= padding.top && y <= height - padding.bottom;
}
