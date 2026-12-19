import type { FeatureCollection, MultiPolygon } from 'geojson';

let pending: Promise<FeatureCollection<MultiPolygon>> | undefined;

/**
 * 陆地轮廓（Natural Earth 1:50m，约半兆）单独成块，用到时才下载。纸面底图与静态世界图共用同一次下载；
 * 下载失败（离线、网站刚更新过）时不缓存失败结果，下次还能再试。
 */
export function loadLand(): Promise<FeatureCollection<MultiPolygon>> {
  pending ??= import('./land').then(
    (m) => m.land,
    (error: unknown) => {
      pending = undefined;
      throw error;
    },
  );
  return pending;
}
