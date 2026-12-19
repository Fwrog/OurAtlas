import { describe, expect, it } from 'vitest';
import type { GeoSearchResult } from '@/map/types';
import {
  coordinateProblem,
  geoOf,
  geoReducer,
  initialGeoDraft,
  pointOf,
  precisionForAccuracy,
} from './editorState';
import type { GeoDraft } from './editorState';

const westLake: GeoSearchResult = {
  name: '西湖',
  label: '西湖，杭州，浙江，中国',
  point: { lat: 30.2425, lng: 120.1495 },
  precision: 'district',
  area: { country: '中国', region: '浙江', city: '杭州', district: '西湖区' },
};

const fresh = (): GeoDraft => initialGeoDraft();

describe('它在哪里：行政区', () => {
  it('在地图上微调图钉、手动改一位坐标、用现在的位置、拿掉图钉，都不清空搜索得到的行政区', () => {
    let geo = geoReducer(fresh(), { type: 'search', result: westLake });
    expect(geo.area).toEqual(westLake.area);

    geo = geoReducer(geo, { type: 'map', point: { lat: 30.2431, lng: 120.1502 } });
    expect(geo.area).toEqual(westLake.area);
    expect(geo.source).toBe('map');

    geo = geoReducer(geo, { type: 'manual', lat: '30.2433', lng: geo.lng });
    expect(geo.area).toEqual(westLake.area);

    geo = geoReducer(geo, { type: 'device', point: { lat: 30.25, lng: 120.16 }, accuracyM: 20 });
    expect(geo.area).toEqual(westLake.area);

    geo = geoReducer(geo, { type: 'clear' });
    expect(pointOf(geo)).toBeUndefined();
    expect(geo.area).toEqual(westLake.area);
  });

  it('换了一个搜索结果才替换行政区；新结果没有行政区就拿掉旧的', () => {
    let geo = geoReducer(fresh(), { type: 'search', result: westLake });
    geo = geoReducer(geo, {
      type: 'search',
      result: { ...westLake, label: '外滩，上海', point: { lat: 31.24, lng: 121.49 }, area: { country: '中国', city: '上海' } },
    });
    expect(geo.area).toEqual({ country: '中国', city: '上海' });
    geo = geoReducer(geo, { type: 'search', result: { ...westLake, area: {} } });
    expect(geo.area).toBeUndefined();
  });

  it('手写的城市只改城市一项，其余行政区原样保留', () => {
    let geo = geoReducer(fresh(), { type: 'search', result: westLake });
    geo = geoReducer(geo, { type: 'city', city: '杭州市' });
    expect(geo.area).toEqual({ ...westLake.area, city: '杭州市' });
    geo = geoReducer(fresh(), { type: 'city', city: '杭州' });
    expect(geo.area).toEqual({ city: '杭州' });
    expect(geoReducer(geo, { type: 'city', city: '' }).area).toBeUndefined();
  });

  it('修改一个已有的地方时，没动行政区就原样带出来', () => {
    const geo = initialGeoDraft({
      geo: { point: { lat: 30.2, lng: 120.1 }, precision: 'street', source: 'search' },
      area: { city: '杭州', district: ' ' },
    });
    expect(geo.area).toEqual({ city: '杭州' });
    expect(geoReducer(geo, { type: 'map', point: { lat: 30.21, lng: 120.11 } }).area).toEqual({ city: '杭州' });
  });
});

describe('它在哪里：精度', () => {
  it('在地图上点一下默认「就是这里」，不再沿用搜索结果的粗精度', () => {
    expect(geoReducer(fresh(), { type: 'map', point: { lat: 30.24, lng: 120.15 } }).precision).toBe('exact');
    const searched = geoReducer(fresh(), { type: 'search', result: westLake });
    expect(searched.precision).toBe('district');
    expect(geoReducer(searched, { type: 'map', point: { lat: 30.24, lng: 120.15 } }).precision).toBe('exact');
  });

  it('这次亲手选过精度，再在地图上挪图钉时沿用人选的', () => {
    let geo = geoReducer(fresh(), { type: 'map', point: { lat: 30.24, lng: 120.15 } });
    geo = geoReducer(geo, { type: 'precision', precision: 'street' });
    geo = geoReducer(geo, { type: 'map', point: { lat: 30.25, lng: 120.16 } });
    expect(geo.precision).toBe('street');
    // 换了搜索结果：精度跟着结果走，之前的手选作废。
    geo = geoReducer(geo, { type: 'search', result: westLake });
    expect(geo.precision).toBe('district');
    expect(geoReducer(geo, { type: 'map', point: { lat: 30.25, lng: 120.16 } }).precision).toBe('exact');
  });

  it('设备定位的误差决定精度', () => {
    expect(precisionForAccuracy(12)).toBe('exact');
    expect(precisionForAccuracy(120)).toBe('street');
    expect(precisionForAccuracy(Number.NaN)).toBe('country');
  });

  it('第一次手动填进坐标算精确；保存出来的坐标就是填的数字，不做换算', () => {
    let geo = geoReducer(fresh(), { type: 'precision', precision: 'city' });
    geo = geoReducer({ ...geo, precisionPicked: false }, { type: 'manual', lat: '30.2593', lng: '' });
    expect(pointOf(geo)).toBeUndefined();
    geo = geoReducer(geo, { type: 'manual', lat: '30.2593', lng: '120.1450' });
    expect(geo.precision).toBe('exact');
    expect(geoOf(geo)).toEqual({ point: { lat: 30.2593, lng: 120.145 }, precision: 'exact', source: 'manual' });
  });
});

describe('手动输入坐标', () => {
  it('只填一半或超出范围时给出说法，都空着没问题', () => {
    expect(coordinateProblem({ lat: '', lng: '' })).toBeUndefined();
    expect(coordinateProblem({ lat: '30.2', lng: '' })).toContain('要一起填');
    expect(coordinateProblem({ lat: '95', lng: '120' })).toContain('-90 到 90');
    expect(coordinateProblem({ lat: '30.2', lng: '120.1' })).toBeUndefined();
  });
});
