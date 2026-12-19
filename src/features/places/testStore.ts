/**
 * 测试用的最小 store（只给本区的 *.test.tsx 用，不进页面代码）：
 *   vi.mock('@/state/store', () => import('./testStore'));
 * 只有页面用到的字段：index、me、mutate、device、setDevice、getBlobUrl。mutate 用 immer，和真的一样同步生效。
 */
import { produce } from 'immer';
import { create } from 'zustand';
import type { AtlasIndex, PersonId } from '@/model/types';
import type { DeviceSettings } from '@/state/types';

export interface TestState {
  phase: 'unlocked';
  me: PersonId | null;
  index: AtlasIndex | null;
  device: DeviceSettings;
  mutate(recipe: (draft: AtlasIndex) => void): void;
  setDevice(patch: Partial<DeviceSettings>): void;
  getBlobUrl(ref: { id: string }): Promise<string>;
}

export const useAppStore = create<TestState>()((set, get) => ({
  phase: 'unlocked',
  me: 'a',
  index: null,
  device: { basemap: 'paper', detail: { provider: 'openfreemap' }, geocoder: 'off', keepOriginal: false },
  mutate(recipe) {
    const index = get().index;
    if (!index) throw new Error('请先解锁');
    set({ index: produce(index, (d) => void recipe(d)) });
  },
  setDevice(patch) {
    set({ device: { ...get().device, ...patch } });
  },
  getBlobUrl: async (ref) => `blob:test/${ref.id}`,
}));

/** 换一份库、换一个人。 */
export function resetStore(index: AtlasIndex, me: PersonId = 'a', device?: Partial<DeviceSettings>): void {
  useAppStore.setState({
    index,
    me,
    device: { basemap: 'paper', detail: { provider: 'openfreemap' }, geocoder: 'off', keepOriginal: false, ...device },
  });
}
