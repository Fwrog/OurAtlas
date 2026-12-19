import { useEffect, useState } from 'react';
import type { FeatureCollection, MultiPolygon } from 'geojson';
import { loadLand } from './landLoader';
import styles from './PaperWorld.module.css';

// 静态纸面底图用等距经纬投影，不启动 WebGL，也不加载在线瓦片。
function outlinesOf(land: FeatureCollection<MultiPolygon>): string {
  return land.features.flatMap(f => f.geometry.coordinates).flatMap(polygon =>
    polygon.map(ring => 'M' + ring.map(([x, y]) => (x! + 180).toFixed(2) + ' ' + (90 - y!).toFixed(2)).join('L') + 'Z'),
  ).join('');
}

// 15° 一条的经纬网，和 MapLibre 纸面底图上的一致。
const graticule = [
  ...Array.from({ length: 23 }, (_, i) => `M${(i + 1) * 15} 0V180`),
  ...Array.from({ length: 11 }, (_, i) => `M0 ${(i + 1) * 15}H360`),
].join('');

let cached: string | undefined;

/** 海由父级的背景色负责；陆地轮廓按需下载，到了以后淡入。 */
export function PaperWorld({ className }: { className?: string }) {
  const [outlines, setOutlines] = useState(cached);
  useEffect(() => {
    if (outlines) return;
    let live = true;
    loadLand().then(
      (land) => {
        cached ??= outlinesOf(land);
        if (live) setOutlines(cached);
      },
      // 读不到陆地数据时只剩海和经纬网，不打扰人。
      () => {},
    );
    return () => {
      live = false;
    };
  }, [outlines]);
  return (
    <svg className={className} viewBox="0 0 360 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <path className={styles.graticule} d={graticule} />
      {outlines && <path className={styles.land} fillRule="evenodd" d={outlines} />}
    </svg>
  );
}
