import type { FeatureCollection, MultiPolygon } from 'geojson';
import { feature } from 'topojson-client';
import type { Topology } from 'topojson-specification';
import world from 'world-atlas/land-50m.json';

// Natural Earth 的陆地轮廓；只在本地展开一次，纸面底图与信封共用。
const topology = world as unknown as Topology;
export const land = feature(topology, topology.objects.land) as FeatureCollection<MultiPolygon>;

// land-50m 按球面拼接了日期变更线两侧的陆地。平面投影要分别在 ±180° 闭合，
// 否则西伯利亚和斐济的海岸线会横穿整张地图。南极洲沿南极点闭合。
for (const { geometry } of land.features) {
  geometry.coordinates = geometry.coordinates.flatMap(polygon => {
    const [ring, ...holes] = polygon;
    if (ring[0][0] !== -180 || ring.at(-2)![0] < 0) return [polygon];
    const seam = ring.findIndex(([x], i) => i > 0 && x === -180);
    const end = [180, ring[0][1]];
    if (ring[1][0] === 180) return [[[end, ...ring.slice(1, -1), end]]];
    if (seam === ring.length - 1) {
      return [[ring.slice(0, -1).concat([end, [180, -90], [-180, -90], ring[0]])]];
    }
    const east = [[180, ring[seam][1]], ...ring.slice(seam + 1, -1), end, [180, ring[seam][1]]];
    const west = ring.slice(0, seam + 1).concat([ring[0]]);
    return [[west], [east, ...holes]];
  });
}
