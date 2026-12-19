import type {
  BackgroundLayerSpecification,
  FillLayerSpecification,
  LayerSpecification,
  LineLayerSpecification,
  RasterLayerSpecification,
  RequestTransformFunction,
  StyleSpecification,
  SymbolLayerSpecification,
} from 'maplibre-gl';
import type { Feature, FeatureCollection, LineString, MultiPolygon } from 'geojson';
import type { DetailBasemap } from '@/state/types';

/*
 * 与 tokens.css 一致。MapLibre 在 WebGL 中解析颜色，不能直接读 CSS 变量。
 * 底图只是衬里：米白的陆地、低饱和蓝的海、雾蓝的海岸线，照片邮票和酒红邮戳才是主角。
 */
const RICE = '#f3eee4';
const SEA = '#dce4ea';
const BLUE_LINE = '#5e7791';
const PARK = '#eae5d7';
const LANDUSE = '#efe9dd';
const ROAD = '#fcfaf5';
const CASING = '#e2dacb';
const BUILDING = '#eae3d5';
const WATERWAY = '#cbd7e1';
const LABEL = '#4a5568';
const BORDER = '#a9b6c3';

/** 15° 一条的经纬网（纬线只画到 ±75°，免得在墨卡托的两极挤成一团）。 */
function graticule(): FeatureCollection<LineString> {
  const features: Feature<LineString>[] = [];
  for (let lng = -180; lng <= 180; lng += 15) {
    features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[lng, -85], [lng, 85]] } });
  }
  for (let lat = -75; lat <= 75; lat += 15) {
    const coordinates: [number, number][] = [];
    for (let lng = -180; lng <= 180; lng += 5) coordinates.push([lng, lat]);
    features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } });
  }
  return { type: 'FeatureCollection', features };
}

/** 纸面底图：数据全部随包携带，不引用任何网址（没有 glyphs、sprite，也没有瓦片）。 */
export function paperStyle(land: FeatureCollection<MultiPolygon>): StyleSpecification {
  return {
    version: 8,
    sources: {
      coast: { type: 'geojson', data: land },
      graticule: { type: 'geojson', data: graticule() },
    },
    layers: [
      { id: 'sea', type: 'background', paint: { 'background-color': SEA } },
      {
        id: 'graticule', type: 'line', source: 'graticule',
        paint: { 'line-color': BLUE_LINE, 'line-opacity': 0.16, 'line-width': 0.8, 'line-dasharray': [3, 3] },
      },
      { id: 'land', type: 'fill', source: 'coast', paint: { 'fill-color': RICE } },
      {
        id: 'shore', type: 'line', source: 'coast',
        paint: { 'line-color': BLUE_LINE, 'line-opacity': 0.5, 'line-width': 0.8 },
      },
    ],
  };
}

export function providerName(detail: DetailBasemap) {
  return { openfreemap: 'OpenFreeMap', osm: 'OpenStreetMap', amap: '高德地图', custom: '自定义地图服务' }[detail.provider];
}

const osmRoot = 'https://tile.openstreetmap.org/';

// OSM 要求网页发送真实 Referer。仅官方瓦片使用浏览器的来源，不携带页面路径和查询串。
export const osmTileRequest: RequestTransformFunction = (url, type) => {
  if (type === 'Tile' && url.startsWith(osmRoot)) return { url, referrerPolicy: 'origin' };
};

/** 栅格瓦片的重着色：降低饱和度和对比度，垫一层米白，让它像一张旧地图。 */
const rasterPaint: RasterLayerSpecification['paint'] = {
  'raster-saturation': -0.55,
  'raster-contrast': -0.12,
  'raster-brightness-min': 0.06,
  'raster-opacity': 0.9,
};

export function streetStyle(detail: DetailBasemap): StyleSpecification | string {
  if (detail.provider === 'openfreemap') return 'https://tiles.openfreemap.org/styles/liberty';
  let url: string;
  let attribution: string;
  if (detail.provider === 'osm') {
    url = osmRoot + '{z}/{x}/{y}.png';
    attribution = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
  } else if (detail.provider === 'amap') {
    url = 'https://webrd01.is.autonavi.com/appmaptile?style=7&x={x}&y={y}&z={z}';
    attribution = '© 高德地图';
  } else {
    url = detail.url;
    // MapLibre 用 HTML 渲染署名；自定义服务只接受纯文字。
    attribution = (detail.attribution || new URL(url).hostname).replaceAll('&', '&amp;').replaceAll('<', '&lt;');
  }
  return {
    version: 8,
    sources: { street: { type: 'raster', tiles: [url], tileSize: 256, maxzoom: 19, attribution } },
    layers: [
      { id: 'paper', type: 'background', paint: { 'background-color': RICE } },
      { id: 'street', type: 'raster', source: 'street', paint: rasterPaint },
    ],
  };
}

function sourceLayerOf(layer: LayerSpecification): string {
  return 'source-layer' in layer && typeof layer['source-layer'] === 'string' ? layer['source-layer'] : '';
}

/**
 * 在线矢量底图（OpenFreeMap 的 liberty 样式）重着色：陆地米白、水面低饱和蓝、公园浅灰绿，
 * 道路卡纸白加浅描边，行政边界雾蓝虚线；不画兴趣点图标和 3D 建筑，z15 以下不画路名和建筑。
 * 用作 map.setStyle 的 transformStyle：样式下载后、生效前改一遍。
 */
export function recolorVector(style: StyleSpecification): StyleSpecification {
  const layers: LayerSpecification[] = [];
  for (const layer of style.layers) {
    const source = sourceLayerOf(layer);
    switch (layer.type) {
      case 'background':
        layers.push({ ...layer, paint: { 'background-color': RICE } } satisfies BackgroundLayerSpecification);
        break;
      case 'fill': {
        const building = source === 'building';
        const color =
          source === 'water' ? SEA
            : source === 'park' || source === 'landcover' ? PARK
              : building ? BUILDING
                : source === 'landuse' || source === 'aeroway' ? LANDUSE
                  : RICE;
        const paint: FillLayerSpecification['paint'] = { 'fill-color': color, 'fill-antialias': true };
        const opacity = layer.paint?.['fill-opacity'];
        if (opacity !== undefined) paint['fill-opacity'] = opacity;
        layers.push({ ...layer, ...(building ? { minzoom: Math.max(15, layer.minzoom ?? 0) } : {}), paint });
        break;
      }
      case 'line': {
        const boundary = source === 'boundary';
        const color =
          source === 'transportation' ? (/casing|outline/.test(layer.id) ? CASING : ROAD)
            : source === 'waterway' || source === 'water' ? WATERWAY
              : boundary ? BORDER
                : CASING;
        const paint: LineLayerSpecification['paint'] = { ...layer.paint, 'line-color': color };
        if (boundary) paint['line-dasharray'] = [2, 3];
        layers.push({ ...layer, paint });
        break;
      }
      case 'symbol': {
        // 兴趣点（店铺、景点图标）不画：地图上的「地方」只有两个人自己的邮票。
        if (source === 'poi' || source === 'aerodrome_label' || source === 'mountain_peak' || /poi/.test(layer.id)) break;
        const paint: SymbolLayerSpecification['paint'] = {
          ...layer.paint,
          'text-color': LABEL,
          'text-halo-color': RICE,
          'text-halo-width': 1.5,
        };
        const roadName = source === 'transportation_name';
        layers.push({ ...layer, ...(roadName ? { minzoom: Math.max(15, layer.minzoom ?? 0) } : {}), paint });
        break;
      }
      case 'raster':
        layers.push({ ...layer, paint: { ...layer.paint, ...rasterPaint } });
        break;
      case 'fill-extrusion':
        break;
      default:
        layers.push(layer);
    }
  }
  return { ...style, layers };
}
