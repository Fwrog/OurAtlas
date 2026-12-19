import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { formatFuzzyTime } from '@/model/fuzzyDate';
import type { ID, Wish } from '@/model/types';
import { useAppStore } from '@/state/store';
import { Dialog, TextInput, useMediaQuery } from '@/ui';
import { MetaLine } from '../places/MetaLine';
import s from '../places/PlacePicker.module.css';
import { experienceChoices } from './wishBook';

/** 一次最多列出多少段；再多就请人多写几个字。 */
const LIST_LIMIT = 60;

export interface ExperiencePickerProps {
  open: boolean;
  wish: Wish;
  onPick: (experienceId: ID) => void;
  onClose: () => void;
}

/** 「已经写过那段回忆」：从写下的回忆里挑实现了这个心愿的那一段。去过心愿那个地方的排在前面。 */
export function ExperiencePicker({ open, wish, onPick, onClose }: ExperiencePickerProps) {
  const index = useAppStore((st) => st.index)!;
  const coarse = useMediaQuery('(pointer: coarse)');
  const [query, setQuery] = useState('');
  const choices = useMemo(() => (open ? experienceChoices(index, wish, query) : []), [open, index, wish, query]);
  const shown = choices.slice(0, LIST_LIMIT);
  const place = wish.placeId !== undefined ? index.places[wish.placeId] : undefined;
  const empty = query.trim()
    ? `没有找到「${query.trim()}」。换个说法试试。`
    : Object.keys(index.experiences).length
      ? '写下的回忆都已经挂在这个心愿上了。'
      : '还没有写下的回忆。可以用「实现了，写下来」直接写一段。';

  const close = () => {
    setQuery('');
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title="是哪一段回忆实现了它？"
      description={`「${wish.title}」——从已经写下的回忆里挑一段。`}
    >
      <div className={s.picker}>
        <TextInput
          type="search"
          autoComplete="off"
          enterKeyHint="search"
          aria-label="按标题或地方找"
          placeholder="按标题或地方找"
          prefix={<Search size={17} aria-hidden="true" />}
          value={query}
          data-autofocus={coarse ? undefined : ''}
          onChange={(e) => setQuery(e.target.value)}
        />
        <ul className={s.list} role="list">
          {shown.map(({ experience, time, places, atPlace }) => (
            <li key={experience.id}>
              <button
                type="button"
                className={s.row}
                onClick={() => {
                  setQuery('');
                  onPick(experience.id);
                }}
              >
                <span className={s.name}>{experience.title.trim() || '没有名字的回忆'}</span>
                <MetaLine as="span" className={s.meta}>
                  {formatFuzzyTime(time)}
                  {places.map((p) => p.name).join('、')}
                  {atPlace && place && <span className={s.unmapped}>去过{place.name}</span>}
                </MetaLine>
              </button>
            </li>
          ))}
        </ul>
        {!shown.length && (
          <p className={s.hint} role="status">
            {empty}
          </p>
        )}
        {choices.length > LIST_LIMIT && <p className={s.hint}>只列出了前 {LIST_LIMIT} 段，多写几个字可以缩小范围。</p>}
      </div>
    </Dialog>
  );
}
