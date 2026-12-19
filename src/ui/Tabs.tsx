import { useId, useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { cx } from './cx';
import styles from './Tabs.module.css';

export interface TabItem<V extends string = string> {
  id: V;
  label: ReactNode;
  /** 标签后面的小数字（例如这一类有几条）。0 也会显示；不想显示就不传。 */
  count?: number;
  disabled?: boolean;
  /** 这一页的内容。传了就由 Tabs 负责渲染当前页；也可以不传，自己在外面按 value 渲染。 */
  content?: ReactNode;
}

export interface TabsProps<V extends string = string> {
  items: ReadonlyArray<TabItem<V>>;
  value: V;
  onChange: (value: V) => void;
  /** 这组标签是在切换什么（读屏软件会念）。 */
  'aria-label': string;
  /** 各标签等宽、占满一行。 */
  fill?: boolean;
  /**
   * id 前缀。标签的 id 是 `${idBase}-tab-${id}`，内容区的 id 是 `${idBase}-panel-${id}`。
   * 自己在外面渲染内容时，用它把内容区和标签关联起来（见 README）。缺省自动生成。
   */
  idBase?: string;
  className?: string;
  panelClassName?: string;
}

/** 标签页。键盘：← → 在标签之间移动并切换，Home / End 到头尾。 */
export function Tabs<V extends string = string>({
  items,
  value,
  onChange,
  fill,
  idBase,
  className,
  panelClassName,
  ...rest
}: TabsProps<V>) {
  const auto = useId();
  const base = idBase ?? auto;
  const list = useRef<HTMLDivElement | null>(null);
  const active = items.find((t) => t.id === value);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const enabled = items.filter((t) => !t.disabled);
    if (enabled.length === 0) return;
    const i = enabled.findIndex((t) => t.id === value);
    let next: TabItem<V> | undefined;
    if (e.key === 'ArrowRight') next = enabled[(i + 1) % enabled.length];
    else if (e.key === 'ArrowLeft') next = enabled[(i - 1 + enabled.length) % enabled.length];
    else if (e.key === 'Home') next = enabled[0];
    else if (e.key === 'End') next = enabled[enabled.length - 1];
    if (!next) return;
    e.preventDefault();
    onChange(next.id);
    const id = `${base}-tab-${next.id}`;
    // 焦点跟着走（标签用的是游走的 tabIndex）。
    Array.from(list.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])
      .find((el) => el.id === id)
      ?.focus();
  };

  return (
    <>
      <div
        ref={list}
        role="tablist"
        aria-label={rest['aria-label']}
        className={cx(styles.list, fill && styles.fill, className)}
        onKeyDown={onKeyDown}
      >
        {items.map((t) => {
          const selected = t.id === value;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`${base}-tab-${t.id}`}
              aria-selected={selected}
              aria-controls={`${base}-panel-${t.id}`}
              tabIndex={selected ? 0 : -1}
              disabled={t.disabled}
              className={cx(styles.tab, selected && styles.selected)}
              onClick={() => onChange(t.id)}
            >
              <span>{t.label}</span>
              {t.count !== undefined && <span className={styles.count}>{t.count}</span>}
            </button>
          );
        })}
      </div>
      {active && active.content !== undefined && (
        <div
          role="tabpanel"
          id={`${base}-panel-${active.id}`}
          aria-labelledby={`${base}-tab-${active.id}`}
          tabIndex={0}
          className={cx(styles.panel, panelClassName)}
        >
          {active.content}
        </div>
      )}
    </>
  );
}
