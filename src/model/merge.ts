/**
 * 合并两份索引（本机的与远端的）。
 *
 * 规则：
 *  1. 每条记录独立比较，updatedAt 晚的那一版胜出；时间相同则用确定性规则（内容更多的一版，
 *     再不行按字典序），所以 mergeIndex(a, b) 与 mergeIndex(b, a) 结果相同。
 *  2. 墓碑取两边较晚的时间。墓碑时间 >= 记录的 updatedAt，删除成立；否则记录复活、墓碑去掉。
 *  3. 删除不拆散一段回忆：
 *     - 记录复活时，同一次删除里被连带删掉的下级记录（墓碑时间与它相同）一起复活；
 *     - 下级记录还活着（删除的人没见过它，或它在删除之后被改过），上级记录跟着复活；
 *     - 到访或心愿在某个地方被删除之后又被改过、且仍指向它，这个地方跟着复活。
 *     靠这几条规则复活的记录，updatedAt 会被推到墓碑之后 1 毫秒，其他设备再合并时不会又把它删掉。
 *  4. 最后用 repairIndex 修复顺序数组和悬空引用。
 *
 * 不读时钟、不修改输入，返回全新的对象。
 */
import { compareIso, justAfter, maxIso } from './clock';
import { repairIndex, tombstoneKey, voiceTargetCollection } from './ops';
import type { AtlasIndex, CollectionName, ID, ISODateTime, Media, PersonId, Visit, Voice, Wish } from './types';

const COLLECTIONS: readonly CollectionName[] = [
  'places',
  'experiences',
  'visits',
  'media',
  'voices',
  'wishes',
  'albums',
  'reviews',
  'shares',
];

interface Rec {
  id: ID;
  updatedAt: ISODateTime;
  updatedBy?: PersonId;
}

/** 键按字典序排列的 JSON，用来在时间相同时做确定性的比较。 */
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of Object.keys(obj).sort()) {
    if (obj[key] === undefined) continue;
    parts.push(`${JSON.stringify(key)}:${canonical(obj[key])}`);
  }
  return `{${parts.join(',')}}`;
}

/** 两个版本里胜出的那个：后写为准；同一时刻取内容更多的，再按字典序。 */
function pick<T extends { updatedAt: ISODateTime }>(a: T | undefined, b: T | undefined): T | undefined {
  if (a === undefined) return b;
  if (b === undefined || a === b) return a;
  const order = compareIso(a.updatedAt, b.updatedAt);
  if (order !== 0) return order > 0 ? a : b;
  const ca = canonical(a);
  const cb = canonical(b);
  if (ca === cb) return a;
  if (ca.length !== cb.length) return ca.length > cb.length ? a : b;
  return ca > cb ? a : b;
}

function sortedUnion(a: object | undefined, b: object | undefined): string[] {
  return [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])].sort();
}

/** 记录的上级（权威的父指针，或文字所写的对象）。 */
function parentKey(collection: CollectionName, rec: Rec): string | undefined {
  switch (collection) {
    case 'visits':
      return tombstoneKey('experiences', (rec as Visit).experienceId);
    case 'media':
      return tombstoneKey('visits', (rec as Media).visitId);
    case 'voices': {
      const target = (rec as Voice).target;
      const coll = target ? voiceTargetCollection(target.kind) : undefined;
      return coll ? tombstoneKey(coll, target.id) : undefined;
    }
    default:
      return undefined;
  }
}

/** 记录指向的地方（不是上下级，只是引用）。 */
function placeRefKey(collection: CollectionName, rec: Rec): string | undefined {
  if (collection !== 'visits' && collection !== 'wishes') return undefined;
  const placeId = (rec as Visit | Wish).placeId;
  return placeId !== undefined ? tombstoneKey('places', placeId) : undefined;
}

export function mergeIndex(local: AtlasIndex, remote: AtlasIndex): AtlasIndex {
  // 1. 墓碑：两边取较晚的时间。
  const tomb: Record<string, ISODateTime> = {};
  for (const key of sortedUnion(local.deleted, remote.deleted)) {
    tomb[key] = maxIso(local.deleted?.[key], remote.deleted?.[key]) as ISODateTime;
  }

  // 2. 记录：逐条后写为准。
  // written = 这一版实际写下的时间；连带复活会改 rec.updatedAt，但判断「之后有没有改过」要看它。
  const all = new Map<string, { collection: CollectionName; rec: Rec; written: ISODateTime }>();
  const childrenOf = new Map<string, string[]>();
  for (const collection of COLLECTIONS) {
    const l = (local[collection] ?? {}) as Record<ID, Rec>;
    const r = (remote[collection] ?? {}) as Record<ID, Rec>;
    for (const id of sortedUnion(l, r)) {
      const rec = pick(l[id], r[id]);
      if (!rec) continue;
      const key = tombstoneKey(collection, id);
      all.set(key, { collection, rec, written: rec.updatedAt });
      const parent = parentKey(collection, rec);
      if (parent) {
        const list = childrenOf.get(parent);
        if (list) list.push(key);
        else childrenOf.set(parent, [key]);
      }
    }
  }

  // 3. 谁活着：没有墓碑，或在墓碑之后被改过。
  const alive = new Set<string>();
  const work: string[] = [];
  for (const [key, { rec }] of all) {
    const t = tomb[key];
    if (t === undefined || compareIso(t, rec.updatedAt) < 0) {
      alive.add(key);
      work.push(key);
    }
  }

  /** 靠连带规则复活：updatedAt 推到墓碑之后，让这次复活在以后的合并里站得住。 */
  const revive = (key: string): void => {
    const entry = all.get(key);
    if (!entry || alive.has(key)) return;
    const t = tomb[key];
    if (t !== undefined && compareIso(t, entry.rec.updatedAt) >= 0) {
      entry.rec = { ...entry.rec, updatedAt: justAfter(t) };
    }
    alive.add(key);
    work.push(key);
  };

  while (work.length) {
    const key = work.pop() as string;
    const entry = all.get(key);
    if (!entry) continue;
    const { collection, rec, written } = entry;

    // 下级还活着，上级跟着复活。
    const parent = parentKey(collection, rec);
    if (parent && !alive.has(parent)) revive(parent);

    // 指向的地方在被删除之后，这条记录又被改过：地方跟着复活。
    const place = placeRefKey(collection, rec);
    if (place && !alive.has(place)) {
      const t = tomb[place];
      if (t !== undefined && compareIso(written, t) > 0) revive(place);
    }

    // 自己是复活的：同一次删除里被连带删掉的下级一起复活。
    const t = tomb[key];
    if (t !== undefined) {
      for (const child of childrenOf.get(key) ?? []) {
        if (alive.has(child)) continue;
        const ct = tomb[child];
        if (ct !== undefined && compareIso(ct, t) === 0) revive(child);
      }
    }
  }

  // 4. 组装结果。
  const pickCouple = pick(local.couple, remote.couple) ?? local.couple;
  const merged: AtlasIndex = {
    schema: 1,
    rev: Math.max(local.rev ?? 0, remote.rev ?? 0),
    updatedAt: maxIso(local.updatedAt, remote.updatedAt) as ISODateTime,
    couple: pickCouple,
    places: {},
    experiences: {},
    visits: {},
    media: {},
    voices: {},
    wishes: {},
    albums: {},
    reviews: {},
    shares: {},
    deleted: {},
  };
  for (const [key, { collection, rec }] of all) {
    if (!alive.has(key)) continue;
    (merged[collection] as Record<ID, Rec>)[rec.id] = rec;
    if (compareIso(rec.updatedAt, merged.updatedAt) > 0) merged.updatedAt = rec.updatedAt;
  }
  for (const key of Object.keys(tomb)) {
    if (!alive.has(key)) merged.deleted[key] = tomb[key] as ISODateTime;
  }

  // 5. 与输入彻底脱钩后再修复（索引本来就是一份 JSON）。
  const result = JSON.parse(JSON.stringify(merged)) as AtlasIndex;
  repairIndex(result);
  return result;
}
