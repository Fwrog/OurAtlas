/**
 * 测试用的假「已解锁的库」：mutate 是真的 immer，其余方法都是可以断言的 vi.fn。
 * 只给 review、albums、settings 三个目录的 *.test.tsx 用。
 */
import { produce } from 'immer';
import { vi } from 'vitest';
import { create } from 'zustand';
import type { AtlasIndex, PersonId } from '@/model/types';
import type { AppState } from '@/state/types';

export type FakeState = AppState & { index: AtlasIndex; me: PersonId };

export function fakeAtlas(index: AtlasIndex, overrides: Partial<Omit<AppState, 'me' | 'index'>> = {}, me: PersonId = 'a') {
  const store = create<FakeState>()((set, get) => ({
    phase: 'unlocked',
    publicConfig: { schema: 1, featured: [] },
    me,
    index,
    sync: { status: 'idle', pending: 0 },
    canWrite: true,
    device: { basemap: 'paper', detail: { provider: 'openfreemap' }, geocoder: 'off', keepOriginal: true },
    github: null,
    remembered: false,
    boot: vi.fn(async () => {}),
    unlock: vi.fn(async () => {}),
    lock: vi.fn(),
    createVault: vi.fn(async () => {}),
    mutate: (recipe) => set({ index: produce(get().index, (d) => void recipe(d)) }),
    putBlob: vi.fn(async (_bytes: Uint8Array, mime: string) => ({ id: 'blob', size: 1, mime })),
    discardBlobs: vi.fn(async () => {}),
    saveIngested: vi.fn(async () => {
      throw new Error('测试里不导入照片');
    }),
    getBlobUrl: vi.fn(async () => 'data:image/gif;base64,R0lGODlhAQABAAAAACw='),
    getBlobBytes: vi.fn(async () => new Uint8Array()),
    saveDraft: vi.fn(async () => {}),
    loadDraft: vi.fn(async () => undefined) as AppState['loadDraft'],
    clearDraft: vi.fn(async () => {}),
    listDrafts: vi.fn(async () => []),
    syncNow: vi.fn(async () => {}),
    commitFiles: vi.fn(async () => {}),
    storageUsage: vi.fn(async () => null),
    forgetDevice: vi.fn(async () => {}),
    setDevice: (patch) => set({ device: { ...get().device, ...patch } }),
    connectGitHub: vi.fn(async () => {}),
    disconnectGitHub: vi.fn(),
    savePublicConfig: vi.fn(async (config) => set({ publicConfig: config })),
    setFeatured: vi.fn(async () => {}),
    changePassphrase: vi.fn(async () => {}),
    setPassphraseFor: vi.fn(async () => {}),
    ...overrides,
  }));
  return store;
}
