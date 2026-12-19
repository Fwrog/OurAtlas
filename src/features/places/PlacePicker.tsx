import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { MapPinOff, Plus, Search } from 'lucide-react';
import { useAppStore } from '@/state/store';
import type { Place } from '@/model/types';
import { Dialog, TextInput, useMediaQuery } from '@/ui';
import { filterPlaceBook, placeBook } from './placeBook';
import { areaText, normalizeQuery } from './placeText';
import s from './PlacePicker.module.css';

/** 一次最多列出多少个；再多就请人多写几个字。 */
const LIST_LIMIT = 60;

export interface PlacePickerProps {
  open: boolean;
  title: string;
  description?: ReactNode;
  /** 不能选的地方（例如自己和自己下面的地方）。 */
  exclude?: readonly string[];
  onPick: (place: Place) => void;
  onClose: () => void;
  /** 给了就允许用写下的称呼新起一个地方（先不放上地图）。 */
  onPickNew?: (name: string) => void;
  /** 列表最前面的一项，例如「不属于任何地方」。 */
  extra?: { label: string; onSelect: () => void };
}

/** 从地方簿里挑一个地方：最近去过的在前，可以按称呼、别名、城市找。 */
export function PlacePicker({ open, title, description, exclude, onPick, onClose, onPickNew, extra }: PlacePickerProps) {
  const index = useAppStore((st) => st.index)!;
  const coarse = useMediaQuery('(pointer: coarse)');
  const [query, setQuery] = useState('');
  const entries = useMemo(() => placeBook(index), [index]);
  const skip = useMemo(() => new Set(exclude), [exclude]);
  const matches = useMemo(
    () => filterPlaceBook(entries, query).filter((e) => !skip.has(e.place.id)),
    [entries, query, skip],
  );
  const name = query.trim();
  const exact = !!name && entries.some((e) => normalizeQuery(e.place.name) === normalizeQuery(name));
  const shown = matches.slice(0, LIST_LIMIT);

  const close = () => {
    setQuery('');
    onClose();
  };

  return (
    <Dialog open={open} onClose={close} title={title} description={description}>
      <div className={s.picker}>
        <TextInput
          type="search"
          autoComplete="off"
          enterKeyHint="search"
          aria-label="按称呼、别名或城市找"
          placeholder="按称呼、别名或城市找"
          prefix={<Search size={17} aria-hidden="true" />}
          value={query}
          data-autofocus={coarse ? undefined : ''}
          onChange={(e) => setQuery(e.target.value)}
        />
        <ul className={s.list} role="list">
          {extra && !name && (
            <li>
              <button type="button" className={s.row} onClick={extra.onSelect}>
                <span className={s.name}>{extra.label}</span>
              </button>
            </li>
          )}
          {onPickNew && name && !exact && (
            <li>
              <button type="button" className={s.row} onClick={() => { setQuery(''); onPickNew(name); }}>
                <span className={s.name}>
                  <Plus size={16} aria-hidden="true" className={s.icon} />
                  新起一个地方：「{name}」
                </span>
                <span className={s.meta}>先不放上地图，以后可以再补</span>
              </button>
            </li>
          )}
          {shown.map(({ place, city, stories }) => {
            const where = areaText(place.area) ?? city;
            return (
              <li key={place.id}>
                <button type="button" className={s.row} onClick={() => { setQuery(''); onPick(place); }}>
                  <span className={s.name}>{place.name}</span>
                  <span className={s.meta}>
                    {where && <span>{where}</span>}
                    {stories > 0 && <span>{stories} 段回忆</span>}
                    {!place.geo && (
                      <span className={s.unmapped}>
                        <MapPinOff size={13} aria-hidden="true" />
                        还没放上地图
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {!shown.length && (
          <p className={s.hint} role="status">
            {name
              ? onPickNew ? '地方簿里没有这个称呼，可以用它新起一个。' : `地方簿里没有「${name}」。换个说法试试。`
              : onPickNew ? '地方簿还是空的。在上面写下它的称呼，就能新起一个。' : '地方簿里还没有可以选的地方。'}
          </p>
        )}
        {matches.length > LIST_LIMIT && <p className={s.hint}>只列出了前 {LIST_LIMIT} 个，多写几个字可以缩小范围。</p>}
      </div>
    </Dialog>
  );
}
