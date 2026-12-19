import { StrictMode } from 'react';
import type { ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { createHashRouter, Navigate, RouterProvider } from 'react-router-dom';
import './styles/global.css';
import { ToastProvider } from './ui/Toast';
import { Home } from './features/home/Home';
import { PaperLoading, Root, RouteError } from './app/routing';

/**
 * 按需下载的页面：首屏只带公开首页，其余页面（以及地图）第一次用到时才下载。
 * load 返回的模块里叫 name 的那个组件就是这条路由的页面。
 */
function page<K extends string>(load: () => Promise<Record<NoInfer<K>, ComponentType>>, name: K) {
  return async () => ({ Component: (await load())[name] });
}

const router = createHashRouter([
  {
    Component: Root,
    HydrateFallback: PaperLoading,
    ErrorBoundary: RouteError,
    children: [
      { path: '/', Component: Home },
      { path: '/s/:shareId/:key', lazy: page(() => import('./features/share/Viewer'), 'ShareViewer') },
      {
        lazy: page(() => import('./features/access/Access'), 'Gate'),
        ErrorBoundary: RouteError,
        children: [
          { path: '/setup', element: null },
          { path: '/unlock', element: null },
          {
            lazy: page(() => import('./app/Shell'), 'Shell'),
            ErrorBoundary: RouteError,
            children: [
              { path: '/atlas', element: null },
              { path: '/time/:year?', lazy: page(() => import('./features/memories/Stories'), 'Timeline'), ErrorBoundary: RouteError },
              { path: '/new', lazy: page(() => import('./features/editor/Editor'), 'Editor'), ErrorBoundary: RouteError },
              { path: '/e/:id', lazy: page(() => import('./features/memories/Stories'), 'Story'), ErrorBoundary: RouteError },
              { path: '/e/:id/edit', lazy: page(() => import('./features/editor/Editor'), 'Editor'), ErrorBoundary: RouteError },
              { path: '/m/:id', lazy: page(() => import('./features/memories/Photo'), 'Photo'), ErrorBoundary: RouteError },
              { path: '/search', lazy: page(() => import('./features/memories/Stories'), 'SearchPage'), ErrorBoundary: RouteError },
              { path: '/places', lazy: page(() => import('./features/places/Places'), 'Places'), ErrorBoundary: RouteError },
              { path: '/p/:id', lazy: page(() => import('./features/places/Places'), 'PlaceDetail'), ErrorBoundary: RouteError },
              { path: '/wishes', lazy: page(() => import('./features/wishes/Wishes'), 'Wishes'), ErrorBoundary: RouteError },
              { path: '/settings', lazy: page(() => import('./features/settings/Settings'), 'Settings'), ErrorBoundary: RouteError },
              { path: '/albums/:id?', lazy: page(() => import('./features/albums/Albums'), 'Albums'), ErrorBoundary: RouteError },
              { path: '/review/:year?', lazy: page(() => import('./features/review/Review'), 'Review'), ErrorBoundary: RouteError },
              { path: '/tidy', lazy: page(() => import('./features/tidy/Tidy'), 'Tidy'), ErrorBoundary: RouteError },
              { path: '/shares', lazy: page(() => import('./features/share/Manage'), 'Shares'), ErrorBoundary: RouteError },
              { path: '/shares/new', lazy: page(() => import('./features/share/Manage'), 'NewShare'), ErrorBoundary: RouteError },
            ],
          },
        ],
      },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <RouterProvider router={router} />
    </ToastProvider>
  </StrictMode>,
);
