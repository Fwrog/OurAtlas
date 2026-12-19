/**
 * 修改地方时「它在哪里」的状态：坐标、精度、来源、行政区。
 *
 * 写成纯函数，是为了把两条容易出错的规矩钉死（并能单独测试）：
 *  - 行政区只在换了搜索结果时替换；在地图上挪图钉、用现在的位置、手动改坐标、拿掉坐标都不动它。
 *  - 在地图上点一下默认「就是这里」；只有这次修改里人亲手选过精度芯片，才沿用那个精度。
 * 坐标一律是 WGS-84，这里不做任何换算（GCJ-02 只在 MapCanvas 内部处理）。
 */
import { isValidGeoPoint, precisionRadiusM } from '@/model/geo';
import type { GeoSearchResult } from '@/map/types';
import type { AreaLabel, GeoPoint, GeoPrecision, Place, PlaceGeo } from '@/model/types';
import { cleanArea } from './placeText';

export interface GeoDraft {
  /** 输入框里的原样文字（手动输入坐标时可能还没写完）。 */
  lat: string;
  lng: string;
  precision: GeoPrecision;
  source: PlaceGeo['source'];
  area?: AreaLabel;
  /** 这次修改里人亲手点过精度芯片。 */
  precisionPicked: boolean;
}

export type GeoAction =
  | { type: 'map'; point: GeoPoint }
  | { type: 'device'; point: GeoPoint; accuracyM: number }
  | { type: 'search'; result: GeoSearchResult }
  | { type: 'manual'; lat: string; lng: string }
  | { type: 'precision'; precision: GeoPrecision }
  | { type: 'city'; city: string }
  | { type: 'clear' };

const fixed = (n: number) => n.toFixed(6);

export function initialGeoDraft(place?: Pick<Place, 'geo' | 'area'>): GeoDraft {
  const geo = place?.geo;
  const draft: GeoDraft = {
    lat: geo ? String(geo.point.lat) : '',
    lng: geo ? String(geo.point.lng) : '',
    precision: geo?.precision ?? 'exact',
    source: geo?.source ?? 'manual',
    precisionPicked: false,
  };
  const area = cleanArea(place?.area);
  if (area) draft.area = area;
  return draft;
}

/** 输入框里的坐标读得出来、也在合法范围内时返回它。 */
export function pointOf(draft: Pick<GeoDraft, 'lat' | 'lng'>): GeoPoint | undefined {
  if (!draft.lat.trim() || !draft.lng.trim()) return undefined;
  const point = { lat: Number(draft.lat), lng: Number(draft.lng) };
  return isValidGeoPoint(point) ? point : undefined;
}

/** 填了一半或写错了的坐标。 */
export function coordinateProblem(draft: Pick<GeoDraft, 'lat' | 'lng'>): string | undefined {
  const lat = draft.lat.trim();
  const lng = draft.lng.trim();
  if (!lat && !lng) return undefined;
  if (!lat || !lng) return '纬度和经度要一起填，或者都空着。';
  if (!pointOf(draft)) return '纬度在 -90 到 90 之间，经度在 -180 到 180 之间，用小数写，例如 30.2593。';
  return undefined;
}

/** 浏览器定位的误差（米）→ 精度：30 米以内算「就是这里」，否则取第一个装得下误差的范围。 */
export function precisionForAccuracy(accuracyM: number): GeoPrecision {
  if (Number.isFinite(accuracyM) && accuracyM <= 30) return 'exact';
  const scales: GeoPrecision[] = ['street', 'district', 'city', 'region', 'country'];
  return scales.find((p) => precisionRadiusM(p) >= accuracyM) ?? 'country';
}

export function geoReducer(state: GeoDraft, action: GeoAction): GeoDraft {
  switch (action.type) {
    case 'map':
      return {
        ...state,
        lat: fixed(action.point.lat),
        lng: fixed(action.point.lng),
        source: 'map',
        precision: state.precisionPicked ? state.precision : 'exact',
      };
    case 'device':
      return {
        ...state,
        lat: fixed(action.point.lat),
        lng: fixed(action.point.lng),
        source: 'device',
        precision: precisionForAccuracy(action.accuracyM),
        precisionPicked: false,
      };
    case 'search': {
      const { result } = action;
      const next: GeoDraft = {
        ...state,
        lat: fixed(result.point.lat),
        lng: fixed(result.point.lng),
        source: 'search',
        precision: result.precision,
        precisionPicked: false,
      };
      // 换了搜索结果：行政区跟着换成这个结果的。
      const area = cleanArea(result.area);
      if (area) next.area = area;
      else delete next.area;
      return next;
    }
    case 'manual': {
      const hadPoint = !!pointOf(state);
      const next: GeoDraft = { ...state, lat: action.lat, lng: action.lng, source: 'manual' };
      // 第一次手动填进坐标：数字本身是精确的，除非人另外选过。
      if (!hadPoint && pointOf(next) && !state.precisionPicked) next.precision = 'exact';
      return next;
    }
    case 'precision':
      return { ...state, precision: action.precision, precisionPicked: true };
    case 'city': {
      // 原样保留正在输入的文字（中间的空格、还没打完的词），保存时再整理。
      const area: AreaLabel = { ...state.area };
      if (action.city) area.city = action.city;
      else delete area.city;
      const next: GeoDraft = { ...state };
      if (Object.keys(area).length) next.area = area;
      else delete next.area;
      return next;
    }
    case 'clear':
      return { ...state, lat: '', lng: '', source: 'manual', precisionPicked: false };
  }
}

/** 保存时的坐标：没有坐标 = undefined。调用前先用 coordinateProblem 检查。 */
export function geoOf(draft: GeoDraft): PlaceGeo | undefined {
  const point = pointOf(draft);
  return point ? { point, precision: draft.precision, source: draft.source } : undefined;
}
