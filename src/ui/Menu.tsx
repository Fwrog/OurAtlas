import { cloneElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, KeyboardEventHandler, MouseEventHandler, ReactElement, ReactNode, Ref } from 'react';
import { cx } from './cx';
import { Portal } from './Portal';
import { useEscapeLayer } from './overlay';
import styles from './Menu.module.css';

export interface MenuItem {
  /** 省略 type 或写 'item' 都表示一个普通菜单项。 */
  type?: 'item';
  id: string;
  /** 写清楚会发生什么，例如「挪到别的到访」。 */
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  /** 收不回来的操作（删除、撤销），用危险色。 */
  danger?: boolean;
  disabled?: boolean;
}

export interface MenuSeparator {
  type: 'separator';
}

export type MenuEntry = MenuItem | MenuSeparator;

/** 触发元素需要接受的属性（Button、IconButton 都满足）。 */
export interface MenuTriggerProps {
  onClick?: MouseEventHandler<HTMLElement>;
  onKeyDown?: KeyboardEventHandler<HTMLElement>;
  ref?: Ref<HTMLElement>;
  id?: string;
  'aria-haspopup'?: 'menu';
  'aria-expanded'?: boolean;
  'aria-controls'?: string;
}

export interface MenuProps {
  /** 打开菜单的按钮：一个 Button 或 IconButton 元素。Menu 会给它加上点击、键盘与 aria 属性。 */
  trigger: ReactElement<MenuTriggerProps>;
  items: ReadonlyArray<MenuEntry>;
  /** 菜单与按钮的哪一边对齐（默认 end：右边对齐，适合放在右上角的「更多」）。 */
  align?: 'start' | 'end';
  /** 菜单的名称；缺省用按钮来命名。 */
  'aria-label'?: string;
  className?: string;
}

const GAP = 6;
const MARGIN = 8;

function isItem(entry: MenuEntry): entry is MenuItem {
  return entry.type !== 'separator';
}

/**
 * 下拉菜单。键盘：回车/空格/↓ 打开，↑↓ 移动，Home/End 到头尾，回车选中，Esc 关闭并回到按钮。
 */
export function Menu({ trigger, items, align = 'end', className, ...rest }: MenuProps) {
  const auto = useId();
  const menuId = `${auto}-menu`;
  const triggerId = trigger.props.id ?? `${auto}-trigger`;
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden' });
  const triggerRef = useRef<HTMLElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);
  // 打开后焦点落在第一项还是最后一项（用 ↑ 打开时落在最后一项）。
  const focusOnOpen = useRef<'first' | 'last'>('first');

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus({ preventScroll: true });
  }, []);

  useEscapeLayer(open, () => close(true));

  const enabledItems = (): HTMLElement[] =>
    Array.from(popupRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? []);

  // 定位：默认在按钮下方；下面放不下就翻到上面；左右不超出屏幕。
  useLayoutEffect(() => {
    if (!open) {
      setStyle({ visibility: 'hidden' });
      return;
    }
    const t = triggerRef.current;
    const p = popupRef.current;
    if (!t || !p) return;
    const tr = t.getBoundingClientRect();
    const pw = p.offsetWidth;
    const ph = p.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = align === 'end' ? tr.right - pw : tr.left;
    left = Math.max(MARGIN, Math.min(left, vw - pw - MARGIN));
    let top = tr.bottom + GAP;
    if (top + ph > vh - MARGIN && tr.top - GAP - ph >= MARGIN) top = tr.top - GAP - ph;
    setStyle({ top, left, maxHeight: Math.max(120, vh - MARGIN * 2) });
    const list = enabledItems();
    const target = focusOnOpen.current === 'last' ? list[list.length - 1] : list[0];
    (target ?? p).focus({ preventScroll: true });
  }, [open, align, items]);

  // 点到外面、页面滚动、窗口变化时收起。
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: Event) => {
      const target = e.target;
      if (!(target instanceof Node)) return;
      if (popupRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      close(false);
    };
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && popupRef.current?.contains(e.target)) return;
      close(false);
    };
    const onResize = () => close(false);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('mousedown', onPointerDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('mousedown', onPointerDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open, close]);

  const onMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const list = enabledItems();
    const index = list.indexOf(document.activeElement as HTMLElement);
    const focusAt = (i: number) => {
      if (list.length === 0) return;
      list[(i + list.length) % list.length]?.focus();
    };
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        focusAt(index + 1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        focusAt(index < 0 ? list.length - 1 : index - 1);
        break;
      case 'Home':
        e.preventDefault();
        focusAt(0);
        break;
      case 'End':
        e.preventDefault();
        focusAt(list.length - 1);
        break;
      case 'Tab':
        // 菜单不在 Tab 顺序里：收起并回到按钮，下一次 Tab 再从按钮继续。
        e.preventDefault();
        close(true);
        break;
      default:
    }
  };

  const original = trigger.props;
  const triggerEl = cloneElement(trigger, {
    id: triggerId,
    ref: (node: HTMLElement | null) => {
      triggerRef.current = node;
      const r = original.ref;
      if (typeof r === 'function') r(node);
      else if (r) r.current = node;
    },
    'aria-haspopup': 'menu',
    'aria-expanded': open,
    'aria-controls': open ? menuId : undefined,
    onClick: (e) => {
      original.onClick?.(e);
      if (e.defaultPrevented) return;
      focusOnOpen.current = 'first';
      setOpen((v) => !v);
    },
    onKeyDown: (e) => {
      original.onKeyDown?.(e);
      if (e.defaultPrevented) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        focusOnOpen.current = e.key === 'ArrowUp' ? 'last' : 'first';
        setOpen(true);
      }
    },
  });

  return (
    <>
      {triggerEl}
      {open && (
        <Portal>
          <div
            ref={popupRef}
            id={menuId}
            role="menu"
            aria-label={rest['aria-label']}
            aria-labelledby={rest['aria-label'] ? undefined : triggerId}
            tabIndex={-1}
            data-overlay-layer=""
            className={cx(styles.menu, className)}
            style={style}
            onKeyDown={onMenuKeyDown}
          >
            {items.map((entry, i) =>
              isItem(entry) ? (
                <button
                  key={entry.id}
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  disabled={entry.disabled}
                  className={cx(styles.item, entry.danger && styles.danger)}
                  onClick={() => {
                    // 先把焦点还给按钮再执行：如果这一项会打开对话框，对话框关闭后焦点能回到按钮上。
                    close(true);
                    entry.onSelect();
                  }}
                >
                  {entry.icon != null && entry.icon !== false && (
                    <span className={styles.icon} aria-hidden="true">
                      {entry.icon}
                    </span>
                  )}
                  <span className={styles.label}>{entry.label}</span>
                </button>
              ) : (
                <div key={`sep-${i}`} role="separator" className={styles.separator} />
              ),
            )}
          </div>
        </Portal>
      )}
    </>
  );
}
