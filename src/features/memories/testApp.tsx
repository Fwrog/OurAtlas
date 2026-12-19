/**
 * 回忆区页面测试的外壳：把一份小库放进 store、用内存路由挂上页面，给照片一个假的解密来源。
 * 只给 *.test.tsx 用；用到它的测试文件自己声明 happy-dom 环境并先引入 fake-indexeddb/auto。
 */
import { produce } from 'immer';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import type { RouteObject } from 'react-router-dom';
import { ChromeContext } from '@/app/chrome';
import type { ChromeSlots } from '@/app/chrome';
import type { AtlasIndex, PersonId } from '@/model/types';
import { useAppStore } from '@/state/store';
import { BlobSourceProvider, ToastProvider } from '@/ui';
import type { BlobSource } from '@/ui';
import { render } from '@/ui/testRender';

const source: BlobSource = { getUrl: async (ref) => `blob:test/${ref.id}` };

/** 解锁一份库：mutate 用 immer 直接改 store 里的快照，和真实的会话一样每次换一个新对象。 */
export function unlock(index: AtlasIndex, me: PersonId = 'a'): void {
  useAppStore.setState({
    phase: 'unlocked',
    me,
    index: produce(index, () => {}),
    sync: { status: 'idle', pending: 0 },
    canWrite: true,
    mutate: (recipe) => {
      const next = produce(useAppStore.getState().index!, recipe);
      useAppStore.setState({ index: next, sync: { status: 'dirty', pending: 1 } });
    },
  });
}

export function current(): AtlasIndex {
  return useAppStore.getState().index!;
}

/**
 * 在内存路由里打开页面。sheet 为 true 时像外壳那样提供抽屉头部（标题和「…」放进去），
 * 返回的 actions 就是放「…」的那个节点。
 */
export function open(routes: RouteObject[], entries: string[], opts: { sheet?: boolean } = {}) {
  const router = createMemoryRouter(routes, { initialEntries: entries, initialIndex: entries.length - 1 });
  const title = document.createElement('div');
  const actions = document.createElement('div');
  document.body.append(title, actions);
  const slots: ChromeSlots = {
    title: opts.sheet ? title : null,
    actions: opts.sheet ? actions : null,
    claimTitle: () => () => {},
    setMapFocus: () => {},
  };
  const view = render(
    <ChromeContext.Provider value={slots}>
      <ToastProvider>
        <BlobSourceProvider value={source}>
          <RouterProvider router={router} />
        </BlobSourceProvider>
      </ToastProvider>
    </ChromeContext.Provider>,
  );
  return { router, title, actions, ...view };
}
