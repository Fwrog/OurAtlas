import { useState } from 'react';
import type { ComponentType } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarDays, Ellipsis, Feather, Heart, Images, Inbox, Map as MapIcon, MapPin, Search, Send, Settings2, X } from 'lucide-react';
import { syncLabel } from '@/state/types';
import type { SyncState } from '@/state/types';
import { IconButton, Menu, Wordmark, cx } from '@/ui';
import type { MenuEntry } from '@/ui';
import type { NavSection } from './layout';
import s from './Nav.module.css';

interface Tab {
  section: Exclude<NavSection, 'new'>;
  to: string;
  label: string;
  Icon: ComponentType<{ size?: number; 'aria-hidden'?: boolean }>;
}

const TABS: Tab[] = [
  { section: 'atlas', to: '/atlas', label: '地图', Icon: MapIcon },
  { section: 'time', to: '/time', label: '时间', Icon: CalendarDays },
  { section: 'places', to: '/places', label: '地方', Icon: MapPin },
  { section: 'wishes', to: '/wishes', label: '心愿', Icon: Heart },
];

/** 当前项：就是这一页写 page，这一页属于它（故事属于时间）写 true。 */
function currentOf(tab: Pick<Tab, 'section' | 'to'>, section: NavSection | null, pathname: string) {
  if (section !== tab.section) return undefined;
  return pathname === tab.to ? 'page' : 'true';
}

function settingsLabel(sync: SyncState): string {
  return `设置。${syncLabel(sync.status)}${sync.status === 'error' && sync.error ? `：${sync.error}` : ''}`;
}

/** 设置上的小圆点：没同步的是蓝点，同步失败是带「!」的酒红圆章（不只靠颜色），只能看的设备是空心圈；读屏念的是 settingsLabel。 */
function SyncDot({ status, className }: { status: SyncState['status']; className?: string }) {
  if (status === 'idle') return null;
  return <span className={cx(s.dot, className)} data-status={status} aria-hidden="true" />;
}

/** 桌面与平板的顶栏：字标、四个入口、找一找与设置、「写一段」。 */
export function TopBar({ pathname, section, atlasHref, sync, quietWrite }: {
  pathname: string;
  section: NavSection | null;
  atlasHref: string;
  sync: SyncState;
  /** 抽屉开着（主操作归抽屉里的页面），或地图上已经有「写下第一段回忆」时，这里退成次要按钮（每屏只一个酒红实心按钮）。 */
  quietWrite: boolean;
}) {
  const label = settingsLabel(sync);
  return (
    <header className={s.topbar}>
      <Link to="/" className={s.brand} aria-label="OurAtlas，回到信封">
        <Wordmark size={26} decorative />
      </Link>
      <nav className={s.tabs} aria-label="主要入口">
        {TABS.map((tab) => (
          <Link key={tab.section} to={tab.section === 'atlas' ? atlasHref : tab.to} className={s.tab}
            aria-current={currentOf(tab, section, pathname)}>
            <tab.Icon size={18} aria-hidden />
            <span>{tab.label}</span>
          </Link>
        ))}
      </nav>
      <div className={s.tools}>
        <Link to="/search" className={s.tool} aria-label="找一找" title="找一找"
          aria-current={pathname === '/search' ? 'page' : undefined}>
          <Search size={19} aria-hidden />
        </Link>
        <Link to="/settings" className={s.tool} aria-label={label} title={label}
          aria-current={pathname === '/settings' ? 'page' : undefined}>
          <Settings2 size={19} aria-hidden />
          <SyncDot status={sync.status} />
        </Link>
        <Link to="/new" className={cx(s.write, quietWrite && s.quiet)} aria-current={section === 'new' ? 'page' : undefined}>
          <Feather size={16} aria-hidden />
          写一段
        </Link>
      </div>
    </header>
  );
}

/** 手机底栏：地图、时间、写一段（中间凸起的酒红邮票）、地方、心愿。 */
export function BottomNav({ pathname, section, atlasHref }: { pathname: string; section: NavSection | null; atlasHref: string }) {
  const [atlas, time, places, wishes] = TABS as [Tab, Tab, Tab, Tab];
  const cell = (tab: Tab) => (
    <li key={tab.section}>
      <Link to={tab.section === 'atlas' ? atlasHref : tab.to} className={s.cell} aria-current={currentOf(tab, section, pathname)}>
        <tab.Icon size={22} aria-hidden />
        <span className={s.cellLabel}>{tab.label}</span>
      </Link>
    </li>
  );
  return (
    <nav className={s.bottom} aria-label="主要入口">
      <ul role="list" className={s.cells}>
        {cell(atlas)}
        {cell(time)}
        <li>
          <Link to="/new" className={cx(s.cell, s.seal)} aria-current={section === 'new' ? 'page' : undefined}>
            <span className={s.sealDisc} aria-hidden="true">
              <Feather size={22} />
            </span>
            <span className={s.cellLabel}>写一段</span>
          </Link>
        </li>
        {cell(places)}
        {cell(wishes)}
      </ul>
    </nav>
  );
}

/** 地图右上角的「…」：照片墙、待整理、分享、设置。同步出错时带一个小红点。 */
function MoreMenu({ sync, tidy }: { sync: SyncState; tidy: number }) {
  const navigate = useNavigate();
  const problem = sync.status === 'error';
  const items: MenuEntry[] = [
    { id: 'albums', label: '照片墙', icon: <Images size={16} />, onSelect: () => navigate('/albums') },
    ...(tidy > 0 ? [{ id: 'tidy', label: `待整理（${tidy}）`, icon: <Inbox size={16} />, onSelect: () => navigate('/tidy') }] : []),
    { id: 'shares', label: '分享', icon: <Send size={16} />, onSelect: () => navigate('/shares') },
    {
      id: 'settings',
      label: sync.status === 'error' || sync.status === 'readonly' ? `设置（${syncLabel(sync.status)}）` : '设置',
      icon: <Settings2 size={16} />,
      onSelect: () => navigate('/settings'),
    },
  ];
  return (
    <span className={s.more}>
      <Menu
        trigger={<IconButton variant="paper" icon={<Ellipsis size={20} />}
          aria-label={problem ? '更多入口（同步出了问题）' : '更多入口：照片墙、待整理、分享、设置'} />}
        items={items}
      />
      {problem && <span className={s.alert} aria-hidden="true" />}
    </span>
  );
}

/**
 * 压在地图上的纸质小按钮。手机：左上角缩小的字标，右上角「找一找」和「…」；
 * 桌面：顶栏里已经有找一找和设置，这里只放「…」。
 */
export function MapCorner({ phone, sync, tidy }: { phone: boolean; sync: SyncState; tidy: number }) {
  return (
    <>
      {phone && (
        <Link to="/" className={s.miniBrand} aria-label="OurAtlas，回到信封">
          <Wordmark size={18} decorative />
        </Link>
      )}
      <div className={s.corner}>
        {phone && (
          <Link to="/search" className={s.round} aria-label="找一找" title="找一找">
            <Search size={20} aria-hidden />
          </Link>
        )}
        <MoreMenu sync={sync} tidy={tidy} />
      </div>
    </>
  );
}

// 关掉的提示在这次打开网站期间不再出现；原因变了（新的错误）才再提醒。
let dismissedNote: string | null = null;

/** 同步出错或只读设备：一句人话加「去设置」。可以先关掉，不挡住内容。 */
export function SyncNote({ sync, className }: { sync: SyncState; className?: string }) {
  const key = sync.status === 'error' ? `error:${sync.error ?? ''}` : sync.status === 'readonly' ? 'readonly' : null;
  const [dismissed, setDismissed] = useState(dismissedNote);
  if (!key || dismissed === key) return null;
  const text = sync.status === 'error'
    ? `没能寄到仓库，改动先留在这台设备上，稍后会自动再试。${sync.error ? `原因：${sync.error}` : ''}`
    : '这台设备没有连上仓库：可以翻看，改动只留在这台设备上。';
  return (
    <div className={cx(s.note, className)} role="status">
      <p className={s.noteText} title={text}>{text}</p>
      <Link to="/settings" className={s.noteLink}>去设置</Link>
      <IconButton size="sm" icon={<X size={16} />} aria-label="先收起这条提示"
        onClick={() => {
          dismissedNote = key;
          setDismissed(key);
        }} />
    </div>
  );
}
