import { lazy, Suspense } from 'react';
import type { ReactNode } from 'react';
import { cx } from '@/ui/cx';
import s from './Desk.module.css';

// 纸面世界地图带着整份海岸线数据，晚一点再来，先让信封出现。
const PaperWorld = lazy(() => import('@/map/PaperWorld').then((m) => ({ default: m.PaperWorld })));

/**
 * 公开页的桌面：米白底，淡淡的纸面世界地图和纸纹。首页、口令页、分享页共用。
 * 只用随包的海岸线，不加载任何在线底图。
 */
export function Desk({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <main className={cx(s.desk, className)}>
      <Suspense fallback={null}>
        <PaperWorld className={s.world} />
      </Suspense>
      {children}
    </main>
  );
}
