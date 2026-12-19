import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { tidyBuckets } from '@/model/stories';
import { PHONE_QUERY, Sheet, useMediaQuery } from '@/ui';
import { AtlasLayer } from './AtlasLayer';
import { useAtlas } from './atlas';
import { ChromeContext } from './chrome';
import type { ChromeSlots, MapFocus } from './chrome';
import { atlasSearchOf, defaultTitleOf, layoutOf, navSectionOf, sheetWidthOf, stepsBackToMap } from './layout';
import type { HistoryOrigin } from './layout';
import { BottomNav, MapCorner, SyncNote, TopBar } from './Nav';
import { ScrollMemory, useScrollMemory } from './scrollMemory';
import s from './Shell.module.css';

/** 滚动记忆跨外壳的重新挂载保留（锁上再解锁以后，返回仍回到原处）。 */
const scrollMemory = new ScrollMemory();
/** 每条历史记录是从哪一条推进来的：决定抽屉头部要不要「返回」，关掉抽屉时退几步回到地图。 */
const origins = new Map<string, HistoryOrigin>();
/** 已经盖过邮票的那次进入（location.key）：同一条历史记录回来时不再盖一遍。 */
let arrivedAt: string | null = null;

/**
 * 解锁后的外壳：背后一张大地图，页面放在信纸抽屉里（桌面在左，手机从底部升起），
 * 写一段、年度小册、照片查看器占满整个屏幕。抽屉在页面之间不重建，只让内容交叉淡入。
 */
export function Shell() {
  const { index, me, sync } = useAtlas();
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const { pathname } = location;
  const layout = layoutOf(pathname);
  const compact = useMediaQuery(PHONE_QUERY);
  const state = location.state as { from?: string } | null;

  const tidy = useMemo(() => tidyBuckets(index, me), [index, me]);
  // 每屏只一个酒红实心按钮：抽屉开着时主操作归抽屉里的页面；地图上空库时让给「写下第一段回忆」。
  const quietWrite = layout === 'sheet' || (layout === 'map' && Object.keys(index.experiences).length === 0);

  // ── 历史：返回按钮、关掉抽屉回到原来那一年 ──
  const seen = useRef<HistoryOrigin | null>(null);
  if (seen.current?.key !== location.key) {
    const prev = seen.current;
    if (prev && navigationType === 'PUSH') origins.set(location.key, prev);
    else if (prev && navigationType === 'REPLACE' && origins.has(prev.key)) origins.set(location.key, origins.get(prev.key)!);
    seen.current = { key: location.key, pathname, search: location.search };
  }
  const origin = origins.get(location.key)?.pathname;
  const canGoBack = layout === 'sheet' && !!origin && origin !== pathname && layoutOf(origin) === 'sheet';

  const atlasSearch = useRef('');
  if (layout === 'map') atlasSearch.current = atlasSearchOf(location.search);
  const atlasHref = `/atlas${atlasSearch.current}`;

  // ── 信纸滑入：只在从地图打开时滑；在抽屉里换页只让内容淡入 ──
  const [prevLayout, setPrevLayout] = useState(layout);
  const [animateIn, setAnimateIn] = useState(true);
  if (prevLayout !== layout) {
    setPrevLayout(layout);
    if (layout === 'sheet') setAnimateIn(prevLayout === 'map' && state?.from !== 'postcard');
  }

  // ── 解锁后的第一眼：邮票依次盖下 ──
  // 直接进了全屏页面（写一段）时不盖：地图这时看不见，回来再盖就晚了。
  const [arrival] = useState(() => state?.from === 'unlock' && arrivedAt !== location.key && layout !== 'full');
  useEffect(() => {
    if (arrival) arrivedAt = location.key;
    // 只记第一次挂载时的那条记录。
  }, [arrival]);

  // ── 抽屉头部：页面通过 PageTitle / PageActions 把内容放进这两个节点 ──
  const [titleEl, setTitleEl] = useState<HTMLElement | null>(null);
  const [actionsEl, setActionsEl] = useState<HTMLElement | null>(null);
  const [claims, setClaims] = useState(0);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const claimTitle = useCallback(() => {
    setClaims((n) => n + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      setClaims((n) => n - 1);
    };
  }, []);
  const chrome = useMemo<ChromeSlots>(() => ({
    title: layout === 'sheet' ? titleEl : null,
    actions: layout === 'sheet' ? actionsEl : null,
    claimTitle,
    setMapFocus: setFocus,
  }), [layout, titleEl, actionsEl, claimTitle]);

  // ── 滚动：按路径记住，返回时恢复 ──
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const [panelEl, setPanelEl] = useState<HTMLElement | null>(null);
  useScrollMemory(scrollEl, pathname, navigationType === 'POP', scrollMemory);
  const sheetBox = useCallback(() => panelEl?.getBoundingClientRect() ?? null, [panelEl]);

  // 在抽屉里换了页、原来按下的链接已经不在了：把焦点交给信纸，读屏从新标题读起。
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    if (layout !== 'sheet') return;
    const active = document.activeElement;
    if (!active || active === document.body || !active.isConnected) {
      panelEl?.focus({ preventScroll: true });
    }
  }, [pathname, layout, panelEl]);

  // 手机底栏的高度给抽屉、提示条让位；全屏页面没有底栏。
  const bottomNav = compact && layout !== 'full';
  useLayoutEffect(() => {
    const root = document.documentElement.style;
    if (bottomNav) root.setProperty('--bottom-nav-height', 'calc(64px + var(--safe-bottom))');
    else root.removeProperty('--bottom-nav-height');
    return () => {
      root.removeProperty('--bottom-nav-height');
    };
  }, [bottomNav]);

  // 关掉抽屉：退回打开它的那张地图（手机的返回键不会再把它打开）；退不回去就原地换成地图，不新增历史。
  const closeSheet = useCallback(() => {
    const steps = stepsBackToMap((key) => origins.get(key), location.key);
    if (steps) navigate(-steps);
    else navigate(atlasHref, { replace: true });
  }, [navigate, atlasHref, location.key]);
  const section = navSectionOf(pathname);
  const full = layout === 'full';
  const note = <SyncNote sync={sync} />;

  return (
    <ChromeContext.Provider value={chrome}>
      <div className={s.shell} data-layout={layout}>
        {!full && (
          <TopBar pathname={pathname} section={section} atlasHref={atlasHref} sync={sync} quietWrite={quietWrite} />
        )}

        <div className={s.stage} role={layout === 'map' ? 'main' : undefined}
          aria-hidden={full || undefined} inert={full}>
          {layout === 'map' && <h1 className="visually-hidden">我们的地图</h1>}
          <AtlasLayer index={index} layout={layout} focus={focus} arrival={arrival} sheetBox={sheetBox}
            unmapped={tidy.unmapped.length} placeless={tidy.placeless.length}
            notice={compact && layout === 'map' ? note : null} />
          {!full && <MapCorner phone={compact} sync={sync} tidy={tidy.total} />}
          {!full && !compact && <div className={s.notice}>{note}</div>}
        </div>

        {layout === 'sheet' && (
          <main>
            <Sheet open onClose={closeSheet} closeLabel="收起，回到地图"
              onBack={canGoBack ? () => navigate(-1) : undefined} backLabel="回到上一页"
              title={(
                <>
                  <span ref={setTitleEl} className={s.titleSlot} />
                  {claims === 0 && <span className={s.defaultTitle}>{defaultTitleOf(pathname)}</span>}
                </>
              )}
              headerActions={<span ref={setActionsEl} className={s.actionsSlot} />}
              width={sheetWidthOf(pathname)} animateIn={animateIn} contentKey={pathname}
              scrollRef={setScrollEl} panelRef={setPanelEl}>
              <Outlet />
            </Sheet>
          </main>
        )}
        {full && (
          <main className={s.full}>
            <Outlet />
          </main>
        )}
        {layout === 'map' && <Outlet />}

        {bottomNav && <BottomNav pathname={pathname} section={section} atlasHref={atlasHref} />}
      </div>
    </ChromeContext.Provider>
  );
}
