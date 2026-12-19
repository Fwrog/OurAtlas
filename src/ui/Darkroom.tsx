import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FocusEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Info, Play, X } from 'lucide-react';
import { useBlobUrl } from './BlobSource';
import type { BlobLike } from './BlobSource';
import { BlobImage, Reveal } from './Reveal';
import { IconButton } from './IconButton';
import { Portal } from './Portal';
import { cx } from './cx';
import { useEscapeLayer, useFocusScope, useScrollLock } from './overlay';
import { mediaTransitionName } from './PhotoMosaic';
import { useReducedMotion } from './useMediaQuery';
import styles from './Darkroom.module.css';

export interface DarkroomItem {
  id: string;
  kind: 'photo' | 'video';
  /** 照片：看大图用的版本；视频：播放用的文件。 */
  view: BlobLike;
  /** 视频的封面帧。 */
  poster?: BlobLike;
  /** 胶片条里的小图。 */
  thumb?: BlobLike;
  /** 原始宽高，用来算放大后能拖多远。 */
  width: number;
  height: number;
  /** 给读屏的描述；缺省「第 3 张照片」。 */
  alt?: string;
}

/** 插槽：直接给内容，或者按当前这张生成内容。 */
export type DarkroomSlot = ReactNode | ((item: DarkroomItem, index: number) => ReactNode);

export interface DarkroomProps {
  items: readonly DarkroomItem[];
  index: number;
  /** 左右滑、←/→、两侧按钮、胶片条都走这里；请据此更新 index。 */
  onIndexChange: (index: number) => void;
  /** ×、Esc、下滑都走这里。 */
  onClose: () => void;
  /** 底部说明层：邮戳、说明、地点和时间、「这张照片的故事」。界面显示时才出现。 */
  caption?: DarkroomSlot;
  /** 信息层：右上角「照片信息」按钮、按 i 或上滑打开（同一次到访、也在这里……）。 */
  info?: DarkroomSlot;
  /** 右上角，通常放一个 OverflowMenu（variant="onDark"）。 */
  menu?: DarkroomSlot;
  /** 桌面底部的胶片条（默认有两张以上时显示；手机上不显示）。 */
  filmstrip?: boolean;
  /** 一打开就显示界面（默认 false：只有照片，点一下才出现）。 */
  defaultChromeVisible?: boolean;
  /** 当前照片带上 view-transition-name，与缩略图做共享元素过渡（默认 true）。 */
  viewTransition?: boolean;
  /** 视频放不了时的说明。 */
  videoErrorText?: string;
  /** 默认「看照片」。 */
  'aria-label'?: string;
  className?: string;
}

const SLOP = 8;
const TAP_MAX_MS = 350;
const DOUBLE_TAP_MS = 250;
const SWIPE_SPEED = 0.5; // px/ms
const CLOSE_DISTANCE = 120;
const CLOSE_SPEED = 0.6; // px/ms
const INFO_DISTANCE = 60;
const MAX_ZOOM = 4;
const DEFAULT_VIDEO_ERROR = '这段视频在这个浏览器里放不了，换个浏览器或设备再试。';
/** 胶片条只摆当前这张前后各多少张（几千张的照片墙也只挂几十个缩略图）。 */
const FILM_WINDOW = 40;
/** 胶片条一格的宽度与间距，和 Darkroom.module.css 的 .thumb、.film 一致。 */
const FILM_GAP = 4;
const FILM_STEP = 48 + FILM_GAP;

type Mode = 'idle' | 'pending' | 'swipe' | 'close' | 'lift' | 'pan' | 'pinch';

interface Point {
  x: number;
  y: number;
}

interface Gesture {
  pointers: Map<number, Point>;
  mode: Mode;
  start: Point;
  startTime: number;
  last: Point & { t: number };
  velocity: Point;
  pan0: Point;
  pinchDistance: number;
  pinchScale: number;
  /** 捏合开始时两指中点落在照片上的哪一点（照片坐标）。 */
  anchor: Point;
}

/** 不经过 React 渲染、直接写到 CSS 变量上的跟手状态。 */
interface View {
  dx: number;
  dy: number;
  s: number;
  zx: number;
  zy: number;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function renderSlot(slot: DarkroomSlot | undefined, item: DarkroomItem, index: number): ReactNode {
  return typeof slot === 'function' ? slot(item, index) : slot;
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT|VIDEO|AUDIO)$/.test(target.tagName))
  );
}

/**
 * 暗房：全屏看照片和视频。深墨蓝底，照片不加白边；界面默认隐藏，点一下出现，不会自己消失。
 * 手势：左右滑切换（跟手，松手 240ms 吸附）、下滑关闭、上滑打开信息层、双击放大、两指缩放。
 * 每个手势都有可见按钮：×、上一张、下一张。键盘：←/→ 切换，Esc 关闭，i 打开信息层。
 * 减少动态效果时只保留跟手，松手直接到位。
 */
export function Darkroom({
  items,
  index,
  onIndexChange,
  onClose,
  caption,
  info,
  menu,
  filmstrip,
  defaultChromeVisible = false,
  viewTransition = true,
  videoErrorText = DEFAULT_VIDEO_ERROR,
  className,
  ...rest
}: DarkroomProps) {
  const reduced = useReducedMotion();
  const root = useRef<HTMLDivElement | null>(null);
  const stage = useRef<HTMLDivElement | null>(null);
  const infoPanel = useRef<HTMLElement | null>(null);
  const film = useRef<HTMLDivElement | null>(null);
  const [chrome, setChrome] = useState(defaultChromeVisible);
  const [infoOpen, setInfoOpen] = useState(false);
  const view = useRef<View>({ dx: 0, dy: 0, s: 1, zx: 0, zy: 0 });
  const gesture = useRef<Gesture>({
    pointers: new Map(),
    mode: 'idle',
    start: { x: 0, y: 0 },
    startTime: 0,
    last: { x: 0, y: 0, t: 0 },
    velocity: { x: 0, y: 0 },
    pan0: { x: 0, y: 0 },
    pinchDistance: 1,
    pinchScale: 1,
    anchor: { x: 0, y: 0 },
  });
  const lastTap = useRef<(Point & { t: number }) | null>(null);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // 换张时新的一张从手指所在的位置接着滑进来。
  const entering = useRef(0);
  const shown = useRef(index);

  const count = items.length;
  const item = items[index];
  const hasInfo = info !== undefined && info !== null && info !== false;
  const showFilm = (filmstrip ?? count > 1) && count > 1;
  const filmFrom = Math.max(0, index - FILM_WINDOW);
  const filmTo = Math.min(count, index + FILM_WINDOW + 1);

  useScrollLock(true);
  useFocusScope(root, true, { trap: true });
  useEscapeLayer(true, () => {
    if (infoOpen) closeInfo();
    else onClose();
  });

  useEffect(() => () => clearTimeout(tapTimer.current), []);

  const paint = (animate: boolean) => {
    const el = root.current;
    if (!el) return;
    const v = view.current;
    el.dataset.animate = animate && !reduced ? 'true' : 'false';
    el.dataset.zoomed = v.s > 1.01 ? 'true' : 'false';
    const s = el.style;
    s.setProperty('--dx', `${v.dx}px`);
    s.setProperty('--dy', `${v.dy}px`);
    s.setProperty('--close-s', String(v.dy > 0 ? Math.max(0.6, 1 - v.dy / 1200) : 1));
    s.setProperty('--backdrop', String(v.dy > 0 ? Math.max(0.3, 1 - v.dy / 400) : 1));
    s.setProperty('--zs', String(v.s));
    s.setProperty('--zx', `${v.zx}px`);
    s.setProperty('--zy', `${v.zy}px`);
  };

  /** 放大到 s 倍时照片最多能往一边拖多远（照片按 contain 摆在舞台里）。 */
  const bounds = (s: number): Point => {
    const el = stage.current;
    if (!el || !item) return { x: 0, y: 0 };
    const W = el.clientWidth;
    const H = el.clientHeight;
    const ok = item.width > 0 && item.height > 0;
    const k = ok ? Math.min(W / item.width, H / item.height) : 1;
    const iw = ok ? item.width * k : W;
    const ih = ok ? item.height * k : H;
    return { x: Math.max(0, (iw * s - W) / 2), y: Math.max(0, (ih * s - H) / 2) };
  };

  const stageCenter = (): Point => {
    const r = stage.current?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: 0, y: 0 };
  };

  const setZoom = (s: number, zx: number, zy: number, animate: boolean) => {
    const b = bounds(s);
    view.current = { ...view.current, s, zx: clamp(zx, -b.x, b.x), zy: clamp(zy, -b.y, b.y) };
    paint(animate);
  };

  const go = (next: number) => {
    if (next < 0 || next >= count || next === index) {
      view.current.dx = 0;
      paint(true);
      return;
    }
    entering.current = view.current.dx;
    onIndexChange(next);
  };

  // 换了一张：清掉缩放，新的一张从旁边滑到正中（键盘、按钮）或从手指处接着滑（手势）。
  useLayoutEffect(() => {
    const prev = shown.current;
    shown.current = index;
    if (prev === index) return;
    const from = entering.current;
    entering.current = 0;
    view.current = { dx: 0, dy: 0, s: 1, zx: 0, zy: 0 };
    const w = stage.current?.clientWidth ?? 0;
    if (Math.abs(index - prev) === 1 && !reduced && w > 0) {
      view.current.dx = from + (index > prev ? w : -w);
      paint(false);
      // 先让浏览器记住起点，过渡才会发生。
      void root.current?.offsetWidth;
      view.current.dx = 0;
    }
    paint(!reduced);
  });

  // 胶片条跟着当前这张滚。
  useEffect(() => {
    if (!chrome || !showFilm) return;
    const current = film.current?.querySelector<HTMLElement>('[aria-current="true"]');
    current?.scrollIntoView?.({ block: 'nearest', inline: 'center', behavior: reduced ? 'auto' : 'smooth' });
  }, [index, chrome, showFilm, reduced]);

  const openInfo = () => {
    setInfoOpen(true);
    requestAnimationFrame(() => infoPanel.current?.focus({ preventScroll: true }));
  };
  function closeInfo() {
    setInfoOpen(false);
    root.current?.focus({ preventScroll: true });
  }

  // 键盘：焦点在暗房里（或掉在 body 上）时才响应，叠在上面的对话框、菜单里按方向键不会换照片。
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  onKey.current = (e) => {
    if (e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
    const el = root.current;
    const target = e.target;
    if (!el || !(target instanceof Node)) return;
    if (!el.contains(target) && target !== document.body && target !== document.documentElement) return;
    if (isTyping(target)) return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      go(index - 1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      go(index + 1);
    } else if ((e.key === 'i' || e.key === 'I') && hasInfo) {
      e.preventDefault();
      if (infoOpen) closeInfo();
      else openInfo();
    }
  };
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey.current(e);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);

  const tap = (x: number, y: number, duration: number) => {
    if (duration > TAP_MAX_MS) return;
    const now = performance.now();
    const last = lastTap.current;
    if (last && now - last.t < DOUBLE_TAP_MS && Math.hypot(x - last.x, y - last.y) < 30) {
      // 双击：放大到 2 倍（以点的位置为中心），再双击复原。
      lastTap.current = null;
      clearTimeout(tapTimer.current);
      if (item?.kind !== 'photo') return;
      if (view.current.s > 1.01) setZoom(1, 0, 0, true);
      else {
        const c = stageCenter();
        setZoom(2, (x - c.x) * -1, (y - c.y) * -1, true);
      }
      return;
    }
    lastTap.current = { x, y, t: now };
    clearTimeout(tapTimer.current);
    tapTimer.current = setTimeout(() => {
      lastTap.current = null;
      setChrome((v) => !v);
    }, DOUBLE_TAP_MS);
  };

  const startPinch = () => {
    const g = gesture.current;
    const [a, b] = [...g.pointers.values()];
    if (!a || !b) return;
    g.mode = 'pinch';
    root.current?.setAttribute('data-gesture', 'pinch');
    g.pinchDistance = distance(a, b) || 1;
    g.pinchScale = view.current.s;
    const c = stageCenter();
    const m = midpoint(a, b);
    const v = view.current;
    g.anchor = { x: (m.x - c.x - v.zx) / v.s, y: (m.y - c.y - v.zy) / v.s };
    view.current.dx = 0;
    view.current.dy = 0;
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const g = gesture.current;
    g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 指针已经不在了（例如很快抬起），不影响手势。
    }
    if (g.pointers.size === 1) {
      const now = performance.now();
      g.mode = 'pending';
      g.start = { x: e.clientX, y: e.clientY };
      g.startTime = now;
      g.last = { x: e.clientX, y: e.clientY, t: now };
      g.velocity = { x: 0, y: 0 };
      g.pan0 = { x: view.current.zx, y: view.current.zy };
    } else if (g.pointers.size === 2 && item?.kind === 'photo') {
      startPinch();
    }
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    const p = g.pointers.get(e.pointerId);
    if (!p || g.mode === 'idle') return;
    p.x = e.clientX;
    p.y = e.clientY;
    const v = view.current;

    if (g.mode === 'pinch') {
      const [a, b] = [...g.pointers.values()];
      if (!a || !b) return;
      const s = clamp((g.pinchScale * distance(a, b)) / g.pinchDistance, 1, MAX_ZOOM);
      const c = stageCenter();
      const m = midpoint(a, b);
      setZoom(s, m.x - c.x - s * g.anchor.x, m.y - c.y - s * g.anchor.y, false);
      return;
    }

    const now = performance.now();
    const dt = now - g.last.t;
    if (dt > 0) g.velocity = { x: (e.clientX - g.last.x) / dt, y: (e.clientY - g.last.y) / dt };
    g.last = { x: e.clientX, y: e.clientY, t: now };
    const dx = e.clientX - g.start.x;
    const dy = e.clientY - g.start.y;

    if (g.mode === 'pending') {
      if (Math.hypot(dx, dy) < SLOP) return;
      if (v.s > 1.01) g.mode = 'pan';
      else if (Math.abs(dx) > Math.abs(dy)) g.mode = 'swipe';
      else g.mode = dy > 0 ? 'close' : 'lift';
      root.current?.setAttribute('data-gesture', g.mode);
    }

    if (g.mode === 'swipe') {
      // 第一张往右、最后一张往左只给一点阻尼，表示到头了。
      const atEdge = (dx > 0 && index === 0) || (dx < 0 && index === count - 1);
      v.dx = atEdge ? dx * 0.3 : dx;
      paint(false);
    } else if (g.mode === 'close') {
      v.dy = Math.max(0, dy);
      paint(false);
    } else if (g.mode === 'lift') {
      v.dy = hasInfo ? Math.min(0, dy) * 0.3 : 0;
      paint(false);
    } else if (g.mode === 'pan') {
      setZoom(v.s, g.pan0.x + dx, g.pan0.y + dy, false);
    }
  };

  const onPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g.pointers.has(e.pointerId)) return;
    g.pointers.delete(e.pointerId);
    const v = view.current;

    if (g.mode === 'pinch') {
      const [remaining] = [...g.pointers.values()];
      if (remaining) {
        // 抬起一根手指：剩下那根接着拖动放大后的照片。
        g.mode = 'pan';
        g.start = { ...remaining };
        g.pan0 = { x: v.zx, y: v.zy };
        root.current?.setAttribute('data-gesture', 'pan');
      } else {
        g.mode = 'idle';
        root.current?.removeAttribute('data-gesture');
        if (v.s < 1.05) setZoom(1, 0, 0, true);
      }
      return;
    }
    if (g.pointers.size > 0) return;

    const mode = g.mode;
    g.mode = 'idle';
    root.current?.removeAttribute('data-gesture');
    const dx = e.clientX - g.start.x;
    const dy = e.clientY - g.start.y;
    // 停住再抬手不算甩。
    const still = performance.now() - g.last.t > 80;
    const vx = still ? 0 : g.velocity.x;
    const vy = still ? 0 : g.velocity.y;

    if (e.type === 'pointercancel') {
      v.dx = 0;
      v.dy = 0;
      paint(true);
      return;
    }
    if (mode === 'pending') {
      tap(e.clientX, e.clientY, performance.now() - g.startTime);
    } else if (mode === 'swipe') {
      const width = stage.current?.clientWidth ?? 0;
      const fling = Math.abs(vx) > SWIPE_SPEED && Math.sign(vx) === Math.sign(dx);
      if (Math.abs(dx) > width / 4 || fling) go(index + (dx < 0 ? 1 : -1));
      else go(index);
    } else if (mode === 'close') {
      if (dy > CLOSE_DISTANCE || vy > CLOSE_SPEED) onClose();
      else {
        v.dy = 0;
        paint(true);
      }
    } else if (mode === 'lift') {
      v.dy = 0;
      paint(true);
      if (hasInfo && (dy < -INFO_DISTANCE || vy < -CLOSE_SPEED)) openInfo();
    }
  };

  // 用键盘 Tab 到隐藏着的按钮时，把界面亮出来。
  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    if (!chrome && e.target instanceof Element && e.target.closest('[data-chrome]')) setChrome(true);
  };

  const label = rest['aria-label'] ?? '看照片';

  if (!item) {
    return (
      <Portal>
        <div ref={root} className={cx(styles.root, className)} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} data-overlay-layer="">
          <div className={styles.backdrop} />
          <div className={styles.top} data-chrome="">
            <IconButton variant="onDark" icon={<X size={22} />} aria-label="关闭" onClick={onClose} />
          </div>
          <p className={styles.empty}>这里没有可以看的照片。</p>
        </div>
      </Portal>
    );
  }

  const visible = [index - 1, index, index + 1].filter((i) => i >= 0 && i < count);

  return (
    <Portal>
      <div
        ref={root}
        className={cx(styles.root, className)}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        data-chrome-visible={chrome ? 'true' : 'false'}
        data-overlay-layer=""
        onFocus={onFocus}
      >
        <div className={styles.backdrop} />
        <div
          ref={stage}
          className={styles.stage}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
        >
          <div className={styles.strip}>
            {visible.map((i) => {
              const it = items[i]!;
              const current = i === index;
              return (
                <div
                  key={it.id}
                  className={styles.slide}
                  style={{ left: `${(i - index) * 100}%` }}
                  data-current={current ? 'true' : undefined}
                  aria-hidden={current ? undefined : true}
                >
                  <div className={styles.media}>
                    <Slide
                      item={it}
                      alt={it.alt ?? `第 ${i + 1} 张${it.kind === 'video' ? '视频' : '照片'}`}
                      current={current}
                      viewTransitionName={current && viewTransition ? mediaTransitionName(it.id) : undefined}
                      videoErrorText={videoErrorText}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className={cx(styles.top, styles.chrome)} data-chrome="">
          <IconButton variant="onDark" icon={<X size={22} />} aria-label="关闭" onClick={onClose} />
          {count > 1 && (
            <span className={styles.counter} aria-hidden="true">
              {index + 1} / {count}
            </span>
          )}
          <div className={styles.menu}>
            {hasInfo && (
              <IconButton variant="onDark" icon={<Info size={20} />} aria-label="照片信息" aria-expanded={infoOpen}
                onClick={() => (infoOpen ? closeInfo() : openInfo())} />
            )}
            {renderSlot(menu, item, index)}
          </div>
        </div>

        {index > 0 && (
          <div className={cx(styles.nav, styles.prev, styles.chrome)} data-chrome="">
            <IconButton variant="onDark" size="lg" icon={<ChevronLeft size={26} />} aria-label="上一张" onClick={() => go(index - 1)} />
          </div>
        )}
        {index < count - 1 && (
          <div className={cx(styles.nav, styles.next, styles.chrome)} data-chrome="">
            <IconButton variant="onDark" size="lg" icon={<ChevronRight size={26} />} aria-label="下一张" onClick={() => go(index + 1)} />
          </div>
        )}

        {(caption !== undefined || showFilm) && (
          <div className={cx(styles.bottom, styles.chrome)} data-chrome="">
            {caption !== undefined && <div className={styles.caption}>{renderSlot(caption, item, index)}</div>}
            {showFilm && (
              <div ref={film} className={styles.film} role="group" aria-label="同一组的照片">
                {/* 照片很多时只摆当前这张前后各 FILM_WINDOW 张，两头用同样宽的空白撑住，滚动位置不跳。 */}
                {filmFrom > 0 && <span aria-hidden="true" style={{ flex: `0 0 ${filmFrom * FILM_STEP - FILM_GAP}px` }} />}
                {items.slice(filmFrom, filmTo).map((it, k) => {
                  const i = filmFrom + k;
                  return (
                    <button
                      key={it.id}
                      type="button"
                      className={styles.thumb}
                      aria-label={`第 ${i + 1} 张`}
                      aria-current={i === index ? 'true' : undefined}
                      onClick={() => go(i)}
                    >
                      {it.thumb || it.poster ? (
                        <BlobImage blob={it.thumb ?? it.poster} alt="" className={styles.thumbImage} />
                      ) : (
                        <span className={styles.thumbNumber} aria-hidden="true">
                          {i + 1}
                        </span>
                      )}
                    </button>
                  );
                })}
                {filmTo < count && <span aria-hidden="true" style={{ flex: `0 0 ${(count - filmTo) * FILM_STEP - FILM_GAP}px` }} />}
              </div>
            )}
          </div>
        )}

        {hasInfo && infoOpen && (
          <section ref={infoPanel} className={styles.info} tabIndex={-1} aria-label="这张照片的更多信息">
            <div className={styles.infoHead}>
              <button type="button" className={styles.textButton} onClick={closeInfo}>
                收起
              </button>
            </div>
            {renderSlot(info, item, index)}
          </section>
        )}

        <p className="visually-hidden" aria-live="polite">
          {count > 1 ? `第 ${index + 1} 张，共 ${count} 张` : ''}
        </p>
      </div>
    </Portal>
  );
}

interface SlideProps {
  item: DarkroomItem;
  alt: string;
  current: boolean;
  viewTransitionName?: string;
  videoErrorText: string;
}

function Slide({ item, alt, current, viewTransitionName, videoErrorText }: SlideProps) {
  if (item.kind === 'video') return <VideoSlide item={item} alt={alt} current={current} viewTransitionName={viewTransitionName} videoErrorText={videoErrorText} />;
  return <PhotoSlide item={item} alt={alt} viewTransitionName={viewTransitionName} />;
}

function PhotoSlide({ item, alt, viewTransitionName }: Pick<SlideProps, 'item' | 'alt' | 'viewTransitionName'>) {
  const { url, error, retry } = useBlobUrl(item.view);
  return (
    <>
      <Reveal
        src={url}
        alt={alt}
        fit="contain"
        position="50% 50%"
        error={error}
        onError={retry}
        viewTransitionName={viewTransitionName}
        className={styles.reveal}
      />
      {error && <p className={styles.failed}>{error}</p>}
    </>
  );
}

function VideoSlide({ item, alt, current, viewTransitionName, videoErrorText }: SlideProps) {
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const poster = useBlobUrl(item.poster);
  // 点了播放才解密视频文件：视频大，不点就不花这个功夫。
  const video = useBlobUrl(playing ? item.view : undefined);

  // 滑到别的照片就停下。
  useEffect(() => {
    if (!current) setPlaying(false);
  }, [current]);

  const problem = playing ? (video.error ?? (failed ? videoErrorText : undefined)) : undefined;
  const stop = (e: ReactPointerEvent) => e.stopPropagation();

  return (
    <>
      {!(playing && video.url && !problem) && (
        <Reveal
          src={poster.url}
          alt={alt}
          fit="contain"
          position="50% 50%"
          onError={poster.retry}
          viewTransitionName={viewTransitionName}
          className={styles.reveal}
        />
      )}
      {playing && video.url && !problem && (
        // 原生控件自己处理点按和拖动进度，不让暗房的手势插手。
        <video
          className={styles.video}
          src={video.url}
          poster={poster.url}
          controls
          autoPlay
          playsInline
          aria-label={alt}
          style={{ viewTransitionName }}
          onPointerDown={stop}
          onError={() => setFailed(true)}
        />
      )}
      {!playing && (
        <button
          type="button"
          className={styles.play}
          aria-label="播放这段视频"
          onPointerDown={stop}
          onClick={() => {
            setFailed(false);
            setPlaying(true);
          }}
        >
          <Play size={28} aria-hidden="true" />
        </button>
      )}
      {playing && !video.url && !problem && (
        <p className={styles.failed} role="status">
          正在打开视频
        </p>
      )}
      {problem && (
        <p className={styles.failed} role="status">
          {problem}
        </p>
      )}
    </>
  );
}
