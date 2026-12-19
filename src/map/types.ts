/**
 * 契约文件：地图组件的对外接口。实现见 src/map/MapCanvas.tsx。
 * 所有坐标一律 WGS-84；若底图是 GCJ-02，由 MapCanvas 内部在渲染与拾取时换算。
 */
import type { ReactNode } from 'react';
import type { FuzzyDate, GeoPoint, GeoPrecision } from '../model/types';
import type { BlobLike } from '../ui/BlobSource';

export type BasemapMode =
  /** 随包携带的海岸线底图：不发任何第三方请求。公开页与分享页强制使用。 */
  | 'paper'
  /** 在线街道底图（来源见设备设置）。只在解锁后的页面里可用。 */
  | 'detail';

export interface MapMarker {
  id: string;
  point: GeoPoint;
  /** 不是 exact 时，画成一片与精度相称的范围，而不是针尖。 */
  precision: GeoPrecision;
  /**
   * place = 去过的地方；wish = 心愿（虚线空位）；draft = 正在放置的位置（选地点时，虚线缓缓转动）；
   * mentioned = 这一页讲到、但还没去过的地方（静止的铅笔草稿戳）。
   */
  kind: 'place' | 'wish' | 'draft' | 'mentioned';
  /** 地点称呼 */
  label?: string;
  /** 邮戳中央显示的时间（最近一次或当前筛选下的到访） */
  date?: FuzzyDate;
  /** 这个地方有几段回忆（>1 时显示叠戳） */
  count?: number;
  dimmed?: boolean;
  selected?: boolean;
  /** 照片邮票的封面缩略图（只在 markerStyle='stamp' 时用；进入视野才解密）。 */
  photo?: BlobLike | null;
  /** 叠在后面的较早到访的封面（最多用 2 张）。 */
  behind?: (BlobLike | null | undefined)[];
  /** 重要时刻：邮戳换成纪念戳，label 是纪念戳上的名字（可以没有）。 */
  moment?: { label?: string };
}

export interface MapLink {
  from: GeoPoint;
  to: GeoPoint;
  /** confirmed = 两人确认过的先后顺序（实线）；recorded = 仅记录顺序（虚线，且需配文字说明不代表路线） */
  style: 'confirmed' | 'recorded';
}

/** 框选时四边让出的像素（例如让开左侧的信纸、底部的日期轮）。 */
export interface MapPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** 要框进视野的一个地点：精度不是 exact 时连同它的范围一起框进去。 */
export interface FrameTarget {
  point: GeoPoint;
  precision: GeoPrecision;
}

export interface MapCanvasProps {
  markers: MapMarker[];
  links?: MapLink[];
  /** 缺省 = 设备设置里的选择；公开页/分享页必须显式传 'paper'。 */
  basemap?: BasemapMode;
  interactive?: boolean;
  /** 初始视野：缺省 = 适配全部 markers；没有 marker 时显示世界。 */
  initialView?: { center: GeoPoint; zoom: number };
  /** markers 变化时是否自动重新适配视野（默认 false，只在首次适配）。 */
  refitOnChange?: boolean;
  onMarkerClick?: (id: string) => void;
  /** 点击空白处（用于在地图上指定位置）。 */
  onMapClick?: (point: GeoPoint) => void;
  /** 是否显示「纸面/街道」底图切换与缩放控件（默认 true，interactive=false 时不显示）。 */
  controls?: boolean;
  className?: string;
  children?: ReactNode;
  /**
   * 标记的样子：postmark（默认）只画邮戳，公开页、分享页、地点选择用；
   * stamp = 照片邮票（解锁后的大地图），封面进入视野才解密。
   */
  markerStyle?: 'postmark' | 'stamp';
  /**
   * 手势：cooperative（默认）= 嵌在可滚动的页面里，手机上两指拖动、桌面上按住 Ctrl/⌘ 滚轮缩放，
   * 免得滚动页面时被地图吃掉；full = 占满屏幕的大地图。
   */
  gestures?: 'cooperative' | 'full';
  /** 地图建好后调用一次（外壳据此执行等着的框选）。 */
  onReady?: (handle: MapHandle) => void;
  /** 邮票依次轻轻盖下（解锁后第一次进入地图）。减少动态效果时只淡入。 */
  arrival?: boolean;
  /**
   * 锚定在某个标记旁边的浮层（桌面的明信片）。标记不在地图上时贴在右侧。
   * 内容自己负责语义、焦点与 Esc；这里只负责摆放和跟随地图移动。
   */
  popup?: {
    markerId: string;
    content: ReactNode;
    /** 浮层不进入的边距（例如底部日期轮的高度），缺省各 12px。 */
    inset?: Partial<MapPadding>;
  };
  /** 同时解密几张邮票封面（默认 40）。超出的显示地名首字。 */
  maxPhotos?: number;
}

export interface MapHandle {
  flyTo(point: GeoPoint, zoom?: number): void;
  fitTo(points: GeoPoint[], opts?: { maxZoom?: number; padding?: number | MapPadding }): void;
  getView(): { center: GeoPoint; zoom: number };
  /**
   * 把一组地点（含精度范围）框进视野，四边让出 padding。没有目标时什么也不做。
   * animate 默认 true；减少动态效果时总是直接跳过去。
   */
  frame(targets: readonly FrameTarget[], opts?: { padding?: number | MapPadding; animate?: boolean }): void;
  /** 地点不在「让开 padding 之后」的可见区域里时，平移过去（不改缩放）。 */
  reveal(point: GeoPoint, padding?: number | MapPadding): void;
}

export interface GeoSearchResult {
  name?: string;
  label: string;
  point: GeoPoint;
  precision: GeoPrecision;
  area: { country?: string; region?: string; city?: string; district?: string };
}
