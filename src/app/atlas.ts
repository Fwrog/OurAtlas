import { useAppStore } from '@/state/store';
import type { AtlasIndex, PersonId } from '@/model/types';
import type { AppState } from '@/state/types';

// 只有 Gate 解锁后的子页面挂载这些组件。
export function useAtlas() {
  return useAppStore() as AppState & { index: AtlasIndex; me: PersonId };
}
