import { describe, expect, it } from 'vitest';
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import { paperStyle, recolorVector, streetStyle } from './basemaps';

const land = { type: 'FeatureCollection' as const, features: [] };

describe('paperStyle', () => {
  it('不引用任何网址：没有字体、图标，也没有瓦片', () => {
    const style = paperStyle(land);
    expect(style.glyphs).toBeUndefined();
    expect(style.sprite).toBeUndefined();
    expect(JSON.stringify(style)).not.toMatch(/https?:/);
    expect(Object.values(style.sources).every((s) => s.type === 'geojson')).toBe(true);
  });
});

describe('streetStyle', () => {
  it('栅格瓦片垫一层米白并降低饱和度', () => {
    const style = streetStyle({ provider: 'osm' }) as StyleSpecification;
    expect(style.layers[0]).toMatchObject({ type: 'background', paint: { 'background-color': '#f3eee4' } });
    expect(style.layers[1]).toMatchObject({ type: 'raster', paint: { 'raster-saturation': -0.55 } });
  });

  it('自定义服务的署名只当纯文字', () => {
    const style = streetStyle({ provider: 'custom', url: 'https://tiles.example.org/{z}/{x}/{y}.png', coord: 'wgs84', attribution: '<b>x</b>' }) as StyleSpecification;
    expect(JSON.stringify(style.sources)).toContain('&lt;b>x&lt;/b>');
  });
});

describe('recolorVector', () => {
  const layer = (l: Record<string, unknown>) => l as unknown as LayerSpecification;
  const style: StyleSpecification = {
    version: 8,
    sources: {},
    layers: [
      layer({ id: 'background', type: 'background', paint: { 'background-color': '#fff' } }),
      layer({ id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water', paint: { 'fill-color': '#00f' } }),
      layer({ id: 'park', type: 'fill', source: 'openmaptiles', 'source-layer': 'park', paint: { 'fill-color': '#0f0' } }),
      layer({ id: 'building', type: 'fill', source: 'openmaptiles', 'source-layer': 'building', minzoom: 13 }),
      layer({ id: 'building-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building' }),
      layer({ id: 'road_casing', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-width': 3 } }),
      layer({ id: 'road', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-width': 2 } }),
      layer({ id: 'boundary', type: 'line', source: 'openmaptiles', 'source-layer': 'boundary' }),
      layer({ id: 'poi_r1', type: 'symbol', source: 'openmaptiles', 'source-layer': 'poi' }),
      layer({ id: 'road_label', type: 'symbol', source: 'openmaptiles', 'source-layer': 'transportation_name', minzoom: 12 }),
      layer({ id: 'place_city', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', paint: { 'text-color': '#000' } }),
    ],
  };
  const out = recolorVector(style);
  const by = Object.fromEntries(out.layers.map((l) => [l.id, l as LayerSpecification & { paint?: Record<string, unknown>; minzoom?: number }]));

  it('不画兴趣点和 3D 建筑', () => {
    expect(by.poi_r1).toBeUndefined();
    expect(by['building-3d']).toBeUndefined();
  });

  it('陆地米白、水面低饱和蓝，边界是虚线', () => {
    expect(by.background!.paint).toEqual({ 'background-color': '#f3eee4' });
    expect(by.water!.paint!['fill-color']).toBe('#dce4ea');
    expect(by.park!.paint!['fill-color']).not.toBe('#0f0');
    expect(by.boundary!.paint!['line-dasharray']).toEqual([2, 3]);
    expect(by.road!.paint).toMatchObject({ 'line-width': 2 });
    expect(by.road_casing!.paint!['line-color']).not.toBe(by.road!.paint!['line-color']);
  });

  it('z15 以下不画路名和建筑；地名用柔和的墨色', () => {
    expect(by.road_label!.minzoom).toBe(15);
    expect(by.building!.minzoom).toBe(15);
    expect(by.place_city!.paint).toMatchObject({ 'text-color': '#4a5568', 'text-halo-color': '#f3eee4' });
  });
});
