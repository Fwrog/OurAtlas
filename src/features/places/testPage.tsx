/**
 * 测试用的页面外壳（只给本区的 *.test.tsx 用）：内存路由、抽屉头部的两个插槽、提示条、照片来源。
 */
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import type { RouteObject } from 'react-router-dom';
import { ChromeContext } from '@/app/chrome';
import type { ChromeSlots, MapFocus } from '@/app/chrome';
import { BlobSourceProvider, ToastProvider } from '@/ui';
import type { BlobSource } from '@/ui';
import { render } from '@/ui/testRender';

const source: BlobSource = { getUrl: async (ref) => `blob:test/${ref.id}` };

export function renderRoutes(routes: RouteObject[], path: string) {
  const title = document.createElement('div');
  const actions = document.createElement('div');
  document.body.append(title, actions);
  const mapFocus: { current: MapFocus | null } = { current: null };
  const chrome: ChromeSlots = {
    title,
    actions,
    claimTitle: () => () => {},
    setMapFocus: (focus) => {
      mapFocus.current = focus;
    },
  };
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(
    <ToastProvider>
      <BlobSourceProvider value={source}>
        <ChromeContext.Provider value={chrome}>
          <RouterProvider router={router} />
        </ChromeContext.Provider>
      </BlobSourceProvider>
    </ToastProvider>,
  );
  return { ...view, router, title, actions, mapFocus };
}

/** 按可见文字找元素（去掉首尾空白后完全相同）。 */
export function byText<T extends Element = HTMLElement>(root: ParentNode, selector: string, text: string): T | undefined {
  return Array.from(root.querySelectorAll<T>(selector)).find((el) => el.textContent?.trim() === text);
}
