import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { MouseEvent, PointerEvent as ReactPointerEvent, ReactNode, Ref } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import { cx } from './cx';
import { IconButton } from './IconButton';
import { useEscapeLayer, useFocusScope, useScrollLock } from './overlay';
import { useIsPhoneLayout, useReducedMotion } from './useMediaQuery';
import styles from './Sheet.module.css';

export type SheetWidth = 'default' | 'wide' | 'timeline';
export type SheetMobileSize = 'half' | 'full';

export interface SheetProps {
  open: boolean;
  /** 关闭请求（关闭按钮、Esc、手机上往下拖、模态时点遮罩）。不传就没有关闭按钮，Esc 也不起作用。 */
  onClose?: () => void;
  /** 标题（文楷）。也是这张信纸的名称。 */
  title: ReactNode;
  /** 标题下面的一行次要信息，例如时间。 */
  subtitle?: ReactNode;
  /** 标题的层级：1（默认，信纸就是页面的主体）、2、3；false = 不作为标题（页面内容自己有 h1 时）。 */
  titleLevel?: 1 | 2 | 3 | false;
  /** 头部不显示标题文字（仍然是信纸的名称，读屏软件能念出）。内容里已经有大标题时用，避免重复。 */
  hideTitle?: boolean;
  /** 头部左侧的返回按钮；传了就显示。 */
  onBack?: () => void;
  /** 返回按钮的说明（默认「返回」）。 */
  backLabel?: string;
  /** 关闭按钮的说明（默认「关闭」）。 */
  closeLabel?: string;
  /** 头部右侧、「…」之前的操作（IconButton）。 */
  headerActions?: ReactNode;
  /** 头部右侧的「…」菜单（通常是 <OverflowMenu>）：修改、分享、删除都收在这里。 */
  menu?: ReactNode;
  /** 固定在底部的操作区（例如「保存这段回忆」）。 */
  footer?: ReactNode;
  children?: ReactNode;
  /** 桌面宽度：default 440px（平板 400px）、wide 560px（故事页、地方页）、timeline 最宽 960px，右边至少露出 200px 地图。 */
  width?: SheetWidth;
  /**
   * 是否模态（默认 false）。
   * 非模态：信纸放在地图上，地图照常可以操作；模态：后面盖一层遮罩，焦点圈在信纸里。
   */
  modal?: boolean;
  /** 模态时点遮罩是否关闭（默认 true）。 */
  closeOnBackdrop?: boolean;
  /** 按 Esc 是否关闭（默认 true）。写到一半的编辑页请在 onClose 里先确认。 */
  closeOnEscape?: boolean;
  /** 打开时是否把焦点移到信纸上（默认 true）。 */
  autoFocus?: boolean;
  /** 出现时是否播放滑入（默认 true）。同一张信纸里换页时由外壳关掉，只让内容交叉淡入。 */
  animateIn?: boolean;
  /** 内容的标识（例如路由的 pathname）。变化时正文交叉淡入 180ms。 */
  contentKey?: string;
  /**
   * 手机端的吸附高度：half 半开（44dvh，还能看到地图）、full 全开（默认）。
   * 拖手和头部可以跟手拖动；松手时按速度或距离吸附，从半开再往下拖就关闭。
   */
  mobileSize?: SheetMobileSize;
  /** 手机端高度变化时通知（用来调整地图的可视区域）。 */
  onMobileSizeChange?: (size: SheetMobileSize) => void;
  /** 标题不是纯文字时，给读屏软件的名称。 */
  'aria-label'?: string;
  className?: string;
  /** 滚动区的 className（例如去掉默认内边距）。 */
  bodyClassName?: string;
  /** 滚动区的 ref（外壳用它记住并恢复滚动位置）。 */
  scrollRef?: Ref<HTMLDivElement>;
  /** 信纸本身（section）的 ref（外壳用它算框选时要让开的范围、换页后把焦点交给信纸）。 */
  panelRef?: Ref<HTMLElement>;
}

/** 速度超过这个值（px/ms）就吸附到下一档。 */
const FLING = 0.5;
/** 手指移动超过这么多像素才算拖动，否则是点击。 */
const SLOP = 4;

interface DragState {
  pointer: number;
  startY: number;
  base: number;
  full: number;
  half: number;
  lastY: number;
  lastT: number;
  velocity: number;
  moved: boolean;
}

function translateYOf(el: HTMLElement): number {
  const t = getComputedStyle(el).transform;
  if (!t || t === 'none') return 0;
  const m = /matrix(?:3d)?\(([^)]+)\)/.exec(t);
  if (!m) return 0;
  const values = m[1]!.split(',').map(Number);
  return (t.startsWith('matrix3d') ? values[13] : values[5]) ?? 0;
}

/**
 * 信纸抽屉。桌面：左侧一张信纸（距顶部 --sheet-top + 16px）；手机：从底部升起，两档吸附，
 * 底部给底栏让出 --bottom-nav-height；横屏的矮屏：改到右侧。
 * 头部 52px：返回、文楷标题、右侧操作与「…」、关闭。
 */
export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  titleLevel = 1,
  hideTitle = false,
  onBack,
  backLabel = '返回',
  closeLabel = '关闭',
  headerActions,
  menu,
  footer,
  children,
  width = 'default',
  modal = false,
  closeOnBackdrop = true,
  closeOnEscape = true,
  autoFocus = true,
  animateIn = true,
  contentKey,
  mobileSize = 'full',
  onMobileSizeChange,
  className,
  bodyClassName,
  scrollRef,
  panelRef,
  ...rest
}: SheetProps) {
  const auto = useId();
  const titleId = `${auto}-title`;
  const panel = useRef<HTMLElement | null>(null);
  const setPanel = useCallback(
    (el: HTMLElement | null) => {
      panel.current = el;
      if (typeof panelRef === 'function') panelRef(el);
      else if (panelRef) panelRef.current = el;
    },
    [panelRef],
  );
  const [size, setSize] = useState<SheetMobileSize>(mobileSize);
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<DragState | null>(null);
  const suppressClick = useRef(false);
  const pressedOnBackdrop = useRef(false);
  const phone = useIsPhoneLayout();
  const reduced = useReducedMotion();

  // 调用方改了初始高度（例如换了一页内容）时跟随。
  useEffect(() => {
    setSize(mobileSize);
  }, [mobileSize]);

  useEffect(() => {
    if (open) return;
    closingRef.current = false;
    setClosing(false);
  }, [open]);

  useEscapeLayer(open && !!onClose, closeOnEscape ? onClose : undefined);
  useFocusScope(panel, open && (modal || autoFocus), { trap: modal });
  useScrollLock(open && modal);

  const changeSize = useCallback(
    (next: SheetMobileSize) => {
      setSize(next);
      if (next !== size) onMobileSizeChange?.(next);
    },
    [size, onMobileSizeChange],
  );

  // 手机上往下拖着关掉：先滑出去，再通知调用方。减少动态效果时直接关。
  const closeBySwipe = useCallback(() => {
    if (!onClose) return;
    if (reduced) {
      onClose();
      return;
    }
    closingRef.current = true;
    setClosing(true);
  }, [onClose, reduced]);

  // 滑出去以后只通知一次（transitionend 与兜底计时谁先到算谁）。
  const finishClose = useCallback(() => {
    if (!closingRef.current) return;
    closingRef.current = false;
    onClose?.();
  }, [onClose]);

  useEffect(() => {
    if (!closing) return;
    // transitionend 可能不来（标签页在后台、样式被覆盖），兜底计时。
    const timer = setTimeout(finishClose, 360);
    return () => clearTimeout(timer);
  }, [closing, finishClose]);

  if (!open) return null;

  const onDragStart = (e: ReactPointerEvent<HTMLElement>) => {
    if (!phone || closing || e.button !== 0 || !e.isPrimary) return;
    const target = e.target as Element;
    const control = target.closest('button, a, input, textarea, select, [role="menuitem"]');
    if (control && !control.hasAttribute('data-sheet-handle')) return;
    const el = panel.current;
    if (!el) return;
    const full = el.getBoundingClientRect().height;
    const half = Math.max(0, full - Math.min(window.innerHeight * 0.44, full));
    drag.current = {
      pointer: e.pointerId,
      startY: e.clientY,
      base: translateYOf(el),
      full,
      half,
      lastY: e.clientY,
      lastT: e.timeStamp,
      velocity: 0,
      moved: false,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const onDragMove = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    const el = panel.current;
    if (!d || !el || e.pointerId !== d.pointer) return;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.abs(dy) < SLOP) return;
    if (!d.moved) {
      d.moved = true;
      setDragging(true);
    }
    const dt = Math.max(1, e.timeStamp - d.lastT);
    // 速度做一点平滑，避免最后一帧的抖动决定吸附方向。
    d.velocity = d.velocity * 0.4 + ((e.clientY - d.lastY) / dt) * 0.6;
    d.lastY = e.clientY;
    d.lastT = e.timeStamp;
    // 往上超过全开时有阻尼。
    const pos = d.base + dy;
    const offset = pos < 0 ? -d.base + pos * 0.2 : dy;
    el.style.setProperty('--sheet-drag', `${offset}px`);
  };

  const onDragEnd = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    const el = panel.current;
    if (!d || e.pointerId !== d.pointer) return;
    drag.current = null;
    if (!d.moved || !el) return;
    suppressClick.current = true;
    setTimeout(() => (suppressClick.current = false), 0);
    const dy = e.clientY - d.startY;
    const pos = Math.max(0, d.base + dy);
    const visible = d.full - d.base;
    const dir =
      Math.abs(d.velocity) > FLING ? Math.sign(d.velocity) : Math.abs(dy) > visible / 3 ? Math.sign(dy) : 0;
    const snaps: { at: number; state: SheetMobileSize | 'closed' }[] = [
      { at: 0, state: 'full' },
      { at: d.half, state: 'half' },
    ];
    if (onClose) snaps.push({ at: d.full, state: 'closed' });
    const start = snaps.find((s) => s.state === size) ?? snaps[0]!;
    let target = start;
    if (dir > 0) target = snaps.find((s) => s.at > pos - 1 && s.at > start.at) ?? snaps[snaps.length - 1]!;
    else if (dir < 0) target = [...snaps].reverse().find((s) => s.at < pos + 1 && s.at < start.at) ?? snaps[0]!;
    el.style.removeProperty('--sheet-drag');
    setDragging(false);
    if (target.state === 'closed') closeBySwipe();
    else changeSize(target.state);
  };

  const dragHandlers = {
    onPointerDown: onDragStart,
    onPointerMove: onDragMove,
    onPointerUp: onDragEnd,
    onPointerCancel: onDragEnd,
  };

  const Heading = titleLevel === false ? 'div' : (`h${titleLevel}` as const);

  const sheet = (
    <section
      ref={setPanel}
      role={modal ? 'dialog' : 'region'}
      aria-modal={modal ? 'true' : undefined}
      aria-label={rest['aria-label']}
      aria-labelledby={rest['aria-label'] ? undefined : titleId}
      tabIndex={-1}
      data-mobile-size={size}
      data-width={width}
      data-dragging={dragging ? '' : undefined}
      data-closing={closing ? '' : undefined}
      className={cx(styles.sheet, styles[width], size === 'half' && styles.half, animateIn && styles.animate, className)}
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget && e.propertyName === 'transform') finishClose();
      }}
    >
      {/* 只在手机上显示：拖手。可以拖，也可以点一下在半开与全开之间切换。 */}
      <button
        type="button"
        data-sheet-handle=""
        className={styles.handle}
        aria-label={size === 'full' ? '收起一半，露出地图' : '展开到全屏'}
        aria-expanded={size === 'full'}
        onClick={() => {
          if (suppressClick.current) return;
          changeSize(size === 'full' ? 'half' : 'full');
        }}
        {...dragHandlers}
      >
        <span className={styles.handleBar} aria-hidden="true" />
      </button>
      <header className={styles.header} {...dragHandlers}>
        <div className={styles.lead}>
          {onBack && (
            <IconButton aria-label={backLabel} icon={<ArrowLeft size={20} />} onClick={onBack} />
          )}
        </div>
        <div className={cx(styles.heading, hideTitle && 'visually-hidden')}>
          <Heading id={titleId} className={styles.title}>
            {title}
          </Heading>
          {subtitle != null && subtitle !== false && <div className={styles.subtitle}>{subtitle}</div>}
        </div>
        <div className={styles.actions}>
          {headerActions}
          {menu}
          {onClose && <IconButton aria-label={closeLabel} icon={<X size={20} />} onClick={onClose} />}
        </div>
      </header>
      <div ref={scrollRef} className={cx(styles.body, bodyClassName)}>
        {contentKey === undefined ? (
          children
        ) : (
          <div key={contentKey} className={styles.content}>
            {children}
          </div>
        )}
      </div>
      {footer != null && footer !== false && <footer className={styles.footer}>{footer}</footer>}
    </section>
  );

  if (!modal) return sheet;

  return (
    <div
      className={styles.backdrop}
      data-overlay-layer=""
      onMouseDown={(e: MouseEvent) => {
        pressedOnBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e: MouseEvent) => {
        const hit = pressedOnBackdrop.current && e.target === e.currentTarget;
        pressedOnBackdrop.current = false;
        if (hit && closeOnBackdrop) onClose?.();
      }}
    >
      {sheet}
    </div>
  );
}
