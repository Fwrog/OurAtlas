/**
 * 地理工具：距离、精度对应的范围、网格吸附、披露级别、WGS-84 与 GCJ-02 互转。
 * 库内坐标一律 WGS-84。
 */
import type { GeoPoint, GeoPrecision, LocationDisclosure } from './types';

const EARTH_RADIUS_M = 6_371_008.8;
const RAD = Math.PI / 180;

/** 两点之间的球面距离（米）。 */
export function distanceM(a: GeoPoint, b: GeoPoint): number {
  const dLat = (b.lat - a.lat) * RAD;
  const dLng = (b.lng - a.lng) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

const PRECISION_RADIUS_M: Record<GeoPrecision, number> = {
  exact: 0,
  street: 300,
  district: 3_000,
  city: 15_000,
  region: 100_000,
  country: 400_000,
};

/** 坐标精度对应的范围半径（米）；exact 为 0，表示一个点。 */
export function precisionRadiusM(p: GeoPrecision): number {
  return PRECISION_RADIUS_M[p] ?? 0;
}

/** 坐标是否是有限数值且落在合法范围内。 */
export function isValidGeoPoint(p: GeoPoint | undefined | null): p is GeoPoint {
  return (
    !!p &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    p.lat >= -90 &&
    p.lat <= 90 &&
    p.lng >= -180 &&
    p.lng <= 180
  );
}

function round(n: number, digits: number): number {
  const f = 10 ** digits;
  const r = Math.round(n * f) / f;
  return r === 0 ? 0 : r;
}

/** 把经度折回 [-180, 180)。 */
function wrapLng(lng: number): number {
  return ((((lng + 180) % 360) + 360) % 360) - 180;
}

function snapAxis(value: number, cell: number, min: number, max: number): number {
  const count = Math.max(1, Math.ceil((max - min) / cell - 1e-9));
  const index = Math.min(count - 1, Math.max(0, Math.floor((value - min) / cell + 1e-9)));
  // 最后一格可能不满一格，中心仍然不能越界。
  const lo = min + index * cell;
  const hi = Math.min(max, lo + cell);
  return (lo + hi) / 2;
}

/**
 * 把坐标吸附到网格中心（格子边长 cellDeg 度）。
 * 这是确定性的：同一个格子里的任何点都得到同一个中心，
 * 所以同一个地方分享多少次也无法靠取平均还原真实位置。
 */
export function snapToGrid(p: GeoPoint, cellDeg: number): GeoPoint {
  if (!(cellDeg > 0) || !Number.isFinite(cellDeg)) return { lat: p.lat, lng: p.lng };
  const lat = Math.min(90, Math.max(-90, p.lat));
  const lng = wrapLng(p.lng);
  return {
    lat: round(snapAxis(lat, cellDeg, -90, 90), 6),
    lng: round(snapAxis(lng, cellDeg, -180, 180), 6),
  };
}

/** 位置披露级别，从最保守到最精细。 */
export const discloseLevelOrder: LocationDisclosure[] = ['hidden', 'country', 'region', 'city', 'district', 'exact'];

/** 两个披露级别里更保守的那个。 */
export function minDisclosure(a: LocationDisclosure, b: LocationDisclosure): LocationDisclosure {
  return discloseLevelOrder.indexOf(a) <= discloseLevelOrder.indexOf(b) ? a : b;
}

/* ───────────────────────────── WGS-84 ⇄ GCJ-02 ───────────────────────────── */

const GCJ_A = 6378245.0;
const GCJ_EE = 0.00669342162296594323;

/** GCJ-02 只在中国大陆范围内有偏移；范围外原样返回。 */
function outsideChina(p: GeoPoint): boolean {
  return p.lng < 72.004 || p.lng > 137.8347 || p.lat < 0.8293 || p.lat > 55.8271;
}

function offsetLat(x: number, y: number): number {
  let r = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  r += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
  r += ((20.0 * Math.sin(y * Math.PI) + 40.0 * Math.sin((y / 3.0) * Math.PI)) * 2.0) / 3.0;
  r += ((160.0 * Math.sin((y / 12.0) * Math.PI) + 320 * Math.sin((y * Math.PI) / 30.0)) * 2.0) / 3.0;
  return r;
}

function offsetLng(x: number, y: number): number {
  let r = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  r += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
  r += ((20.0 * Math.sin(x * Math.PI) + 40.0 * Math.sin((x / 3.0) * Math.PI)) * 2.0) / 3.0;
  r += ((150.0 * Math.sin((x / 12.0) * Math.PI) + 300.0 * Math.sin((x / 30.0) * Math.PI)) * 2.0) / 3.0;
  return r;
}

function gcjDelta(p: GeoPoint): { dLat: number; dLng: number } {
  const x = p.lng - 105.0;
  const y = p.lat - 35.0;
  const radLat = p.lat * RAD;
  const magic = 1 - GCJ_EE * Math.sin(radLat) ** 2;
  const sqrtMagic = Math.sqrt(magic);
  const dLat = (offsetLat(x, y) * 180.0) / (((GCJ_A * (1 - GCJ_EE)) / (magic * sqrtMagic)) * Math.PI);
  const dLng = (offsetLng(x, y) * 180.0) / ((GCJ_A / sqrtMagic) * Math.cos(radLat) * Math.PI);
  return { dLat, dLng };
}

/** WGS-84 → GCJ-02（高德等底图用）。只在渲染与拾取时调用，结果不要存进库。 */
export function wgs84ToGcj02(p: GeoPoint): GeoPoint {
  if (outsideChina(p)) return { lat: p.lat, lng: p.lng };
  const { dLat, dLng } = gcjDelta(p);
  return { lat: p.lat + dLat, lng: p.lng + dLng };
}

/** GCJ-02 → WGS-84。迭代求逆，误差远小于 1 米。 */
export function gcj02ToWgs84(p: GeoPoint): GeoPoint {
  if (outsideChina(p)) return { lat: p.lat, lng: p.lng };
  let guess: GeoPoint = { lat: p.lat, lng: p.lng };
  for (let i = 0; i < 8; i++) {
    const forward = wgs84ToGcj02(guess);
    const errLat = forward.lat - p.lat;
    const errLng = forward.lng - p.lng;
    guess = { lat: guess.lat - errLat, lng: guess.lng - errLng };
    if (Math.abs(errLat) < 1e-9 && Math.abs(errLng) < 1e-9) break;
  }
  return guess;
}

/** 向地名服务反查城市前先把坐标取整到 0.01°（约 1 公里），不把精确位置发出去。 */
export function coarsenForLookup(p: GeoPoint): GeoPoint {
  return { lat: round(p.lat, 2), lng: round(p.lng, 2) };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * 一组坐标的中位点（纬度、经度各取中位数）。比平均值更不容易被一张定位飘走的照片带偏。
 * 无效坐标会被跳过；一个有效坐标都没有时返回 undefined。
 */
export function medianPoint(points: readonly (GeoPoint | undefined | null)[]): GeoPoint | undefined {
  const valid = points.filter(isValidGeoPoint);
  if (!valid.length) return undefined;
  return { lat: median(valid.map((p) => p.lat)), lng: median(valid.map((p) => p.lng)) };
}
