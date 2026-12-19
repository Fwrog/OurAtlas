import { MoreHorizontal } from 'lucide-react';
import { IconButton } from './IconButton';
import type { IconButtonSize, IconButtonVariant } from './IconButton';
import { Menu } from './Menu';
import type { MenuEntry } from './Menu';

export interface OverflowMenuProps {
  /** 菜单项：写清楚会发生什么，例如「设为重要时刻」「修改说明和时间」。 */
  items: readonly MenuEntry[];
  /** 按钮的读屏名称和悬停提示（默认「更多操作」）。 */
  label?: string;
  /** 菜单和按钮哪一边对齐（默认 end）。 */
  align?: 'start' | 'end';
  /** 默认 ghost；暗房里用 onDark。 */
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  className?: string;
}

/** 右上角的「…」：不常用的操作都收在这里。没有可用的菜单项时不渲染。 */
export function OverflowMenu({ items, label = '更多操作', align = 'end', variant = 'ghost', size = 'md', className }: OverflowMenuProps) {
  if (!items.some((entry) => entry.type !== 'separator')) return null;
  return (
    <Menu
      trigger={<IconButton icon={<MoreHorizontal size={20} />} aria-label={label} variant={variant} size={size} className={className} />}
      items={items}
      align={align}
    />
  );
}
