/**
 * 新地方的坐标从哪里来、有多准。照片的定位和设备定位都只在人选了「新地方」「就在这里」之后才用上。
 * 精度不虚构：几张照片散在几百米里，就不能说成一个针尖。
 */
import { distanceM, isValidGeoPoint, medianPoint, precisionRadiusM } from '@/model/geo';
import type { GeoPoint, GeoPrecision, PlaceGeo } from '@/model/types';

/** 几张照片的定位都落在中位点这么近的范围内，才算一个确切的点（手机定位本身会飘一百来米）。 */
export const EXACT_SPREAD_M = 150;
/** 设备定位的误差在这个以内才算确切。 */
export const EXACT_ACCURACY_M = 50;

const COARSER: readonly GeoPrecision[] = ['street', 'district', 'city', 'region', 'country'];

/** 能盖住这个半径的最细一级精度。 */
function precisionCovering(radiusM: number, exactWithin: number): GeoPrecision {
  if (radiusM <= exactWithin) return 'exact';
  return COARSER.find((p) => precisionRadiusM(p) >= radiusM) ?? 'country';
}

/**
 * 一组照片定位对应的地方坐标：中位点，精度按离散程度（离中位点最远的那张）降级。
 * 单张照片算确切；没有有效定位时返回 undefined。
 */
export function geoFromPoints(points: readonly (GeoPoint | undefined | null)[]): PlaceGeo | undefined {
  const valid = points.filter(isValidGeoPoint);
  const center = medianPoint(valid);
  if (!center) return undefined;
  const spread = valid.reduce((max, p) => Math.max(max, distanceM(center, p)), 0);
  return { point: center, precision: precisionCovering(spread, EXACT_SPREAD_M), source: 'photo' };
}

/** 设备定位的误差（米）对应的精度。 */
export function precisionForAccuracy(accuracyM: number): GeoPrecision {
  return precisionCovering(Number.isFinite(accuracyM) ? accuracyM : Infinity, EXACT_ACCURACY_M);
}

export interface HerePosition {
  geo: PlaceGeo;
  /** 定位误差（米），给人看。 */
  accuracy: number;
}

/**
 * 只在人点「就在这里」时调用。浏览器给的坐标就是 WGS-84。
 * 失败时以给人看的话拒绝。
 */
export function locateHere(): Promise<HerePosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('这台设备没法定位。可以直接写下这个地方的称呼。'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const point = { lat: coords.latitude, lng: coords.longitude };
        if (!isValidGeoPoint(point)) {
          reject(new Error('这次定位的结果不对劲。稍后再点一次，或者直接写下这个地方的称呼。'));
          return;
        }
        resolve({ geo: { point, precision: precisionForAccuracy(coords.accuracy), source: 'device' }, accuracy: coords.accuracy });
      },
      (err) =>
        reject(
          new Error(
            err.code === 1
              ? '没有拿到定位权限。可以在浏览器设置里允许定位，或者直接写下这个地方的称呼。'
              : '这会儿没能定位。稍后再点一次，或者直接写下这个地方的称呼。',
          ),
        ),
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 },
    );
  });
}

/** 「附近 80 米」「附近 1.2 公里」。 */
export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} 米`;
  return `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} 公里`;
}
