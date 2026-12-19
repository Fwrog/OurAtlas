/**
 * 外壳按路由决定的事：布局（只有地图 / 信纸抽屉 / 全屏）、抽屉宽度、抽屉头部的默认标题、
 * 当前属于哪个导航入口，以及框选地图时要让开多少。都是纯函数，测试见 layout.test.ts。
 */
import type { MapPadding } from '@/map/types';
import type { SheetWidth } from '@/ui/Sheet';

/** map = /atlas 只有地图；sheet = 页面在信纸抽屉里，地图在背后；full = 页面自己占满整个视口。 */
export type LayoutMode = 'map' | 'sheet' | 'full';
export type NavSection = 'atlas' | 'time' | 'new' | 'places' | 'wishes';

function segments(pathname: string): string[] {
  return pathname.split('/').filter(Boolean);
}

export function layoutOf(pathname: string): LayoutMode {
  const [first, second, third] = segments(pathname);
  if (!first || first === 'atlas') return 'map';
  if (first === 'new' || first === 'review' || first === 'm') return 'full';
  if (first === 'e' && second && third === 'edit') return 'full';
  return 'sheet';
}

/** 故事、地方、搜索、照片墙用宽信纸；时间线最宽，右边仍露出一条地图。 */
export function sheetWidthOf(pathname: string): SheetWidth {
  const [first] = segments(pathname);
  if (first === 'time') return 'timeline';
  if (first === 'e' || first === 'p' || first === 'search' || first === 'albums') return 'wide';
  return 'default';
}

/** 页面还没用 <PageTitle> 接管标题时，抽屉头部先写这个。 */
export function defaultTitleOf(pathname: string): string {
  const [first, second] = segments(pathname);
  switch (first) {
    case 'time': return '时间线';
    case 'e': return '一段回忆';
    case 'search': return '找一找';
    case 'places': return '地方簿';
    case 'p': return '一个地方';
    case 'wishes': return '心愿';
    case 'albums': return '照片墙';
    case 'tidy': return '待整理';
    case 'shares': return second === 'new' ? '寄出一份分享' : '分享';
    case 'settings': return '设置';
    default: return '';
  }
}

/** 导航上哪一格是当前项：故事归「时间」，地方页归「地方」。搜索、设置这些不属于任何一格。 */
export function navSectionOf(pathname: string): NavSection | null {
  const [first, second, third] = segments(pathname);
  switch (first) {
    case 'atlas': return 'atlas';
    case 'time': return 'time';
    case 'e': return third === 'edit' ? null : second ? 'time' : null;
    case 'new': return 'new';
    case 'places':
    case 'p': return 'places';
    case 'wishes': return 'wishes';
    default: return null;
  }
}

/** /atlas 的筛选（年份、月份）原样保留，明信片（place）不保留：关掉抽屉回到地图时还是原来那一年。 */
export function atlasSearchOf(search: string): string {
  const params = new URLSearchParams(search);
  params.delete('place');
  const rest = params.toString();
  return rest ? `?${rest}` : '';
}

/** 一条历史记录是从哪一条推进来的（外壳记在内存里，刷新以后就没有了）。 */
export interface HistoryOrigin {
  key: string;
  pathname: string;
  search: string;
}

/**
 * 关掉抽屉时要退几步，才回到打开它的那张地图：顺着「从哪里来」往回找，抽屉里翻过的页面、
 * 开着明信片的那一步都一起退掉，停在最近一张没开明信片的地图上。
 * 找不到（直接打开的链接、刷新过、中间隔着全屏页面）时返回 null，外壳就原地换成地图，不新增历史。
 */
export function stepsBackToMap(originOf: (key: string) => HistoryOrigin | undefined, key: string): number | null {
  let at = key;
  for (let steps = 1; steps <= 50; steps++) {
    const from = originOf(at);
    if (!from) return null;
    const layout = layoutOf(from.pathname);
    if (layout === 'full') return null;
    if (layout === 'map' && !new URLSearchParams(from.search).get('place')) return steps;
    at = from.key;
  }
  return null;
}

export interface FrameInsetInput {
  layout: LayoutMode;
  /** 手机竖屏：抽屉从底部升起。 */
  phone: boolean;
  /** 地图容器的尺寸。 */
  width: number;
  height: number;
  /** 非手机：信纸抽屉相对地图容器的左右边（没有抽屉时 null）。横屏矮屏上抽屉在右侧。 */
  sheet: { left: number; right: number } | null;
  /** 地图底部被日期轮等占去的高度。 */
  bottomUi: number;
  /** 地图顶部被浮在上面的按钮占去的高度。 */
  topUi: number;
}

/**
 * 框选时四边让出的距离：桌面让开信纸（通常在左侧），手机让开底部半开的抽屉（抽屉全开时地图看不见，
 * 按半开算，拖下来就能看到框好的地方）。
 */
export function frameInsets({ layout, phone, width, height, sheet, bottomUi, topUi }: FrameInsetInput): MapPadding {
  const edge = phone ? 28 : 56;
  const padding: MapPadding = { top: topUi + edge, right: edge, bottom: bottomUi + edge, left: edge };
  if (layout !== 'sheet') return padding;
  if (phone) {
    padding.bottom = Math.max(padding.bottom, Math.round(height * 0.44) + edge);
  } else if (sheet) {
    // 抽屉在哪一边，就让开哪一边。
    const open = uncoveredSpan(width, sheet);
    if (open.from > 0) padding.left = Math.max(edge, open.from + edge);
    else padding.right = Math.max(edge, width - open.to + edge);
  }
  return padding;
}

/**
 * 非手机布局里，信纸抽屉旁边露出来的那一段地图（相对地图容器的左右边）。抽屉通常在左侧，
 * 横屏矮屏上在右侧；没有抽屉时就是整张地图。框选和连线说明都据此让开抽屉。
 */
export function uncoveredSpan(width: number, sheet: { left: number; right: number } | null): { from: number; to: number } {
  if (!sheet) return { from: 0, to: width };
  const left = Math.max(0, Math.min(width, sheet.left));
  const right = Math.max(0, Math.min(width, sheet.right));
  return left + right > width ? { from: 0, to: left } : { from: right, to: width };
}
