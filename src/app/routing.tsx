/**
 * 路由外围：首次打开按需下载页面时的纸色占位、换页时顶上的一道航空信斜纹、页面出错（多半是网断了、
 * 网站刚更新过导致旧的页面代码下载不到）时的一页说明。这里的代码进首屏，只依赖很轻的几个组件。
 */
import { useEffect, useState } from 'react';
import { Outlet, isRouteErrorResponse, useNavigation, useRouteError } from 'react-router-dom';
import { Button } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';
import s from './routing.module.css';

/** 顶层：换页进度 + 页面。 */
export function Root() {
  return (
    <>
      <RouteProgress />
      <Outlet />
    </>
  );
}

/** 换页时下一页的代码还在路上：等一小会儿还没好，顶上才出现一道斜纹，快的时候什么也看不见。 */
function RouteProgress() {
  const busy = useNavigation().state !== 'idle';
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!busy) {
      setShown(false);
      return;
    }
    const timer = setTimeout(() => setShown(true), 150);
    return () => clearTimeout(timer);
  }, [busy]);
  return (
    <div className={s.progress} data-shown={shown || undefined} role="status">
      {shown && <span className="visually-hidden">正在打开</span>}
    </div>
  );
}

/** 第一次打开某个页面、代码还没下载好时：一张空白的米色纸，过一会儿才出一行小字。 */
export function PaperLoading() {
  return (
    <div className={s.loading} role="status">
      <span className={s.loadingText}>正在打开</span>
    </div>
  );
}

const CHUNK_ERROR = /dynamically imported module|Importing a module script failed|module script|Unable to preload CSS|Loading (CSS )?chunk/i;

function isChunkError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'ChunkLoadError' || CHUNK_ERROR.test(error.message));
}

/** 页面出错时的一页说明。外壳里的页面出错时它出现在信纸里，地图和导航都还在。 */
export function RouteError() {
  const error = useRouteError();
  const missing = isRouteErrorResponse(error) && error.status === 404;
  const chunk = isChunkError(error);

  useEffect(() => {
    if (!missing && !chunk) console.error(error);
  }, [error, missing, chunk]);

  const reload = <Button onClick={() => window.location.reload()}>重新载入</Button>;
  return (
    <div className={s.error} role="alert">
      {missing ? (
        <EmptyState illustration="envelope" title="这里什么也没有" action={<Button href="#/">回到首页</Button>}>
          链接可能写错了，或者这一页已经不在了。
        </EmptyState>
      ) : chunk ? (
        <EmptyState illustration="envelope" title="这一页没能打开" action={reload}>
          这一页的内容没能下载下来。可能是网断了，或者网站刚更新过。
        </EmptyState>
      ) : (
        <EmptyState illustration="envelope" title="这一页出了点问题" action={reload}>
          重新载入一次通常就好了。
        </EmptyState>
      )}
    </div>
  );
}
