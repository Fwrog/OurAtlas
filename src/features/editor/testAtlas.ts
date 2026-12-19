/**
 * 测试用的假「已解锁的库」：真的 immer mutate，草稿放在内存 Map 里，暂存文件只记调用。
 * 只给本目录和 tidy 的 *.test.tsx 用。
 */
import { produce } from 'immer';
import { vi } from 'vitest';
import { create } from 'zustand';
import type { AtlasIndex, BlobRef, PersonId } from '@/model/types';
import type { AppState } from '@/state/types';

export type FakeAtlas = Pick<
  AppState,
  'mutate' | 'saveDraft' | 'loadDraft' | 'clearDraft' | 'discardBlobs' | 'putBlob' | 'getBlobUrl' | 'device' | 'canWrite' | 'sync' | 'listDrafts'
> & { index: AtlasIndex; me: PersonId };

export function fakeAtlas(index: AtlasIndex, me: PersonId = 'a') {
  const drafts = new Map<string, string>();
  const calls: string[] = [];
  let blob = 0;
  const store = create<FakeAtlas>()((set, get) => ({
    index,
    me,
    canWrite: true,
    sync: { status: 'idle', pending: 0 },
    device: { basemap: 'paper', detail: { provider: 'openfreemap' }, geocoder: 'off', keepOriginal: false },
    mutate: (recipe) => set({ index: produce(get().index, (d) => void recipe(d)) }),
    saveDraft: vi.fn(async (key: string, value: unknown) => {
      calls.push(`save:${key}`);
      drafts.set(key, JSON.stringify(value));
    }),
    loadDraft: vi.fn(async <T,>(key: string) => {
      const raw = drafts.get(key);
      return raw === undefined ? undefined : (JSON.parse(raw) as T);
    }) as AppState['loadDraft'],
    clearDraft: vi.fn(async (key: string) => {
      calls.push(`clear:${key}`);
      drafts.delete(key);
    }),
    listDrafts: vi.fn(async () => [...drafts.keys()].map((key) => ({ key, updatedAt: '2026-12-19T00:00:00.000Z' }))),
    discardBlobs: vi.fn(async (refs: readonly BlobRef[]) => {
      calls.push(`discard:${refs.map((r) => r.id).join(',')}`);
    }),
    putBlob: vi.fn(async (_bytes: Uint8Array, mime: string) => ({ id: `blob${++blob}`, size: 1, mime })),
    getBlobUrl: vi.fn(async () => 'data:image/gif;base64,R0lGODlhAQABAAAAACw='),
  }));
  return { store, drafts, calls };
}
