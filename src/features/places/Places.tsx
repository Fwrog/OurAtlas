import { useDeferredValue, useId, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { PageTitle, useMapFocus } from '@/app/chrome';
import { useAppStore } from '@/state/store';
import { Button, EmptyState, SegmentedControl, Stockbook, TextInput } from '@/ui';
import { PlaceEditor } from './PlaceEditor';
import { filterPlaceBook, groupByCity, groupByRecent, placeBook } from './placeBook';
import { PlaceStamp } from './PlaceStamp';
import s from './Places.module.css';

export { PlaceDetail } from './PlaceDetail';
export { PlaceEditor } from './PlaceEditor';
export type { PlaceEditorProps } from './PlaceEditor';

type Order = 'recent' | 'city';
const ORDERS = [
  { value: 'recent', label: '最近去过' },
  { value: 'city', label: '按城市' },
] as const;

/** /places 地方簿：一本集邮册，每个地方一枚邮票，按最近去过或按城市分组。 */
export function Places() {
  const index = useAppStore((st) => st.index)!;
  const [params, setParams] = useSearchParams();
  const order: Order = params.get('by') === 'city' ? 'city' : 'recent';
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query);
  const [adding, setAdding] = useState<{ name?: string } | null>(null);
  const groupId = useId();

  const entries = useMemo(() => placeBook(index), [index]);
  const shown = useMemo(() => filterPlaceBook(entries, deferred), [entries, deferred]);
  const groups = useMemo(() => (order === 'city' ? groupByCity(shown) : groupByRecent(shown)), [order, shown]);
  const searching = !!deferred.trim();

  // 正在找的时候，让背后的地图只框住找到的那几个地方。
  useMapFocus(searching ? { placeIds: shown.filter((e) => e.place.geo).map((e) => e.place.id) } : null);

  const setOrder = (next: Order) => {
    const nextParams = new URLSearchParams(params);
    if (next === 'city') nextParams.set('by', 'city');
    else nextParams.delete('by');
    setParams(nextParams, { replace: true });
  };

  return (
    <div className={s.page}>
      <PageTitle>地方簿</PageTitle>
      {entries.length === 0 ? (
        <EmptyState
          size="page"
          illustration="stamp"
          title="给常去的地方起个名字吧"
          action={<Button iconStart={<Plus size={16} />} onClick={() => setAdding({})}>添加一个地方</Button>}
        >
          哪怕只记得是那间躲雨的小店，没有坐标也可以先记下。
        </EmptyState>
      ) : (
        <>
          <div className={s.tools}>
            <TextInput
              type="search"
              className={s.search}
              autoComplete="off"
              enterKeyHint="search"
              aria-label="在地方簿里找"
              placeholder="找一个地方：称呼、别名或城市"
              prefix={<Search size={17} aria-hidden="true" />}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className={s.toolRow}>
              <SegmentedControl<Order> size="sm" aria-label="地方的排法" options={ORDERS} value={order} onChange={setOrder} />
              <Button size="sm" variant="secondary" iconStart={<Plus size={16} />} onClick={() => setAdding({})}>
                添加一个地方
              </Button>
            </div>
          </div>
          <div className={s.book}>
            {groups.map((group) => (
              <section key={group.key} className={s.group} aria-labelledby={`${groupId}-${group.key}`}>
                <h2 id={`${groupId}-${group.key}`} className={s.groupTitle}>
                  {group.label}
                </h2>
                <Stockbook>
                  {group.entries.map((entry) => (
                    <PlaceStamp key={entry.place.id} entry={entry} />
                  ))}
                </Stockbook>
              </section>
            ))}
          </div>
          {searching && shown.length === 0 && (
            <p className={s.none} role="status">
              地方簿里没有「{deferred.trim()}」。换个说法，或者
              <Button variant="text" onClick={() => setAdding({ name: deferred.trim() })}>
                用这个称呼添加一个地方
              </Button>
            </p>
          )}
        </>
      )}
      {adding && <PlaceEditor initialName={adding.name} onClose={() => setAdding(null)} />}
    </div>
  );
}
