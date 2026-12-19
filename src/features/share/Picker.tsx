/**
 * 「分享什么」的挑选区：一段一段挑（故事卡片），或者一下子挑一个地方、一个相册、一整年。
 * 一段一段挑时可以多选；后三种是整份换掉。
 */
import { useMemo, useState, type KeyboardEvent } from 'react';
import { Check } from 'lucide-react';
import { useAtlas } from '@/app/atlas';
import { compareFuzzyTime, formatFuzzyTime, hasKnownTime } from '@/model/fuzzyDate';
import { experienceTime, experiencesInYear, yearsWithMemories } from '@/model/queries';
import { storyCard } from '@/model/stories';
import type { AtlasIndex, ID } from '@/model/types';
import { Button, Chip, ChipGroup, StoryCard, storyCardPropsOf } from '@/ui';
import { EMPTY_ITEMS, experiencesAtPlace, experiencesOfReview, isEmptyItems, type Preselection } from './shareRules';
import m from './Manage.module.css';

/** 一次先摆这么多张卡片，免得一下子解密几百张小图。 */
const PAGE = 12;
/** 按地方挑时最多列出这么多个地方（回忆最多的在前）。 */
const PLACE_LIMIT = 24;

type Mode = 'stories' | 'place' | 'album' | 'year';

/** 回忆按时间排，最近的在前；不知道时间的放最后。 */
function storiesByTime(index: AtlasIndex, year: number | null): ID[] {
  const list = year === null ? Object.values(index.experiences) : experiencesInYear(index, year);
  const timed = list.map((e) => ({ id: e.id, time: experienceTime(index, e) }));
  const known = timed.filter((x) => hasKnownTime(x.time)).sort((a, b) => compareFuzzyTime(b.time, a.time));
  return [...known, ...timed.filter((x) => !hasKnownTime(x.time))].map((x) => x.id);
}

/** 回忆最多的几个地方（只数直接记在这个地方的；选中以后连同下面的小地方一起带上）。 */
function busiestPlaces(index: AtlasIndex): { id: ID; name: string; count: number }[] {
  const direct = new Map<ID, Set<ID>>();
  for (const v of Object.values(index.visits)) {
    if (!v.placeId || !index.places[v.placeId] || !index.experiences[v.experienceId]) continue;
    const set = direct.get(v.placeId) ?? new Set<ID>();
    set.add(v.experienceId);
    direct.set(v.placeId, set);
  }
  return [...direct.entries()]
    .sort((a, b) => b[1].size - a[1].size)
    .slice(0, PLACE_LIMIT)
    .map(([id]) => ({ id, name: index.places[id]!.name, count: experiencesAtPlace(index, id).length }));
}

function StoryOption({ id, selected, onToggle }: { id: ID; selected: boolean; onToggle: (on: boolean) => void }) {
  const { index } = useAtlas();
  const card = storyCard(index, id);
  if (!card) return null;
  const data = storyCardPropsOf(card, index.couple.people);
  const name = [data.title.trim() || '没有名字的回忆', data.places.map((p) => p.name).join('、'), formatFuzzyTime(data.time)]
    .filter(Boolean)
    .join('，');
  const onKey = (e: KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      onToggle(!selected);
    }
  };
  return (
    <li className={m.option}>
      <div
        role="checkbox"
        aria-checked={selected}
        aria-label={name}
        tabIndex={0}
        className={m.optionBox}
        data-selected={selected || undefined}
        onClick={() => onToggle(!selected)}
        onKeyDown={onKey}
      >
        <span className={m.optionMark} aria-hidden="true">
          {selected && <Check size={16} strokeWidth={2.5} />}
        </span>
        <StoryCard {...data} voices={[]} extraPhotos={[]} moreCount={0} />
      </div>
    </li>
  );
}

function StoryGrid({ selected, onToggle }: { selected: readonly ID[]; onToggle: (id: ID, on: boolean) => void }) {
  const { index } = useAtlas();
  const years = useMemo(() => yearsWithMemories(index).reverse(), [index]);
  const [year, setYear] = useState<number | null>(null);
  const [shown, setShown] = useState(PAGE);
  const ids = useMemo(() => storiesByTime(index, year), [index, year]);
  const pickYear = (y: number | null) => {
    setYear(y);
    setShown(PAGE);
  };
  return (
    <div className={m.grid}>
      {years.length > 1 && (
        <ChipGroup layout="scroll" aria-label="只看哪一年">
          <Chip font="ui" selected={year === null} onChange={() => pickYear(null)}>
            全部
          </Chip>
          {years.map((y) => (
            <Chip key={y} font="ui" selected={year === y} onChange={() => pickYear(y)}>
              {y}
            </Chip>
          ))}
        </ChipGroup>
      )}
      <ul className={m.options} aria-label="回忆">
        {ids.slice(0, shown).map((id) => (
          <StoryOption key={id} id={id} selected={selected.includes(id)} onToggle={(on) => onToggle(id, on)} />
        ))}
      </ul>
      {ids.length > shown && (
        <Button variant="text" onClick={() => setShown((n) => n + PAGE)}>
          再看 {Math.min(PAGE, ids.length - shown)} 段
        </Button>
      )}
    </div>
  );
}

export interface SharePickerProps {
  value: Preselection;
  onChange: (next: Preselection) => void;
}

export function SharePicker({ value, onChange }: SharePickerProps) {
  const { index } = useAtlas();
  const { items, origin } = value;
  const [mode, setMode] = useState<Mode>(
    origin?.kind === 'place' ? 'place' : origin?.kind === 'album' ? 'album' : origin?.kind === 'review' ? 'year' : 'stories',
  );
  const places = useMemo(() => (mode === 'place' ? busiestPlaces(index) : []), [index, mode]);
  const albums = Object.values(index.albums).filter((a) => a.mediaIds.length);
  const years = useMemo(() => yearsWithMemories(index).reverse(), [index]);
  const hasPlaces = Object.values(index.visits).some((v) => v.placeId && index.places[v.placeId]);
  const yearCounts = useMemo(
    () => new Map(mode === 'year' ? years.map((y) => [y, experiencesOfReview(index, y).length]) : []),
    [index, mode, years],
  );

  const toggleStory = (id: ID, on: boolean) => {
    const rest = items.experienceIds.filter((x) => x !== id);
    onChange({ items: { ...items, experienceIds: on ? [...rest, id] : rest } });
  };

  const modes: { value: Mode; label: string; show: boolean }[] = [
    { value: 'stories', label: '一段一段挑', show: true },
    { value: 'place', label: '一个地方的全部', show: hasPlaces },
    { value: 'album', label: '整个相册', show: albums.length > 0 },
    { value: 'year', label: '一整年', show: years.length > 0 },
  ];

  return (
    <div className={m.picker}>
      {modes.filter((x) => x.show).length > 1 && (
        <ChipGroup layout="scroll" aria-label="怎么挑">
          {modes
            .filter((x) => x.show)
            .map((x) => (
              <Chip key={x.value} font="ui" selected={mode === x.value} onChange={() => setMode(x.value)}>
                {x.label}
              </Chip>
            ))}
        </ChipGroup>
      )}

      {mode === 'stories' && <StoryGrid selected={items.experienceIds} onToggle={toggleStory} />}

      {mode === 'place' && (
        <>
          <p className={m.hint}>选一个地方，就分享在那里的全部回忆。</p>
          <ChipGroup aria-label="地方">
            {places.map((p) => (
              <Chip
                key={p.id}
                selected={origin?.kind === 'place' && origin.placeId === p.id}
                onChange={() =>
                  onChange({
                    items: { ...EMPTY_ITEMS, experienceIds: experiencesAtPlace(index, p.id) },
                    origin: { kind: 'place', placeId: p.id },
                  })
                }
              >
                {p.name}
                <span className={m.count}>{p.count} 段</span>
              </Chip>
            ))}
          </ChipGroup>
        </>
      )}

      {mode === 'album' && (
        <>
          <p className={m.hint}>选一个相册，就分享里面的全部照片和视频。</p>
          <ChipGroup aria-label="相册">
            {albums.map((a) => (
              <Chip
                key={a.id}
                selected={origin?.kind === 'album' && origin.albumId === a.id}
                onChange={() => onChange({ items: { ...EMPTY_ITEMS, albumIds: [a.id] }, origin: { kind: 'album', albumId: a.id } })}
              >
                {a.title}
                <span className={m.count}>{a.mediaIds.length} 张</span>
              </Chip>
            ))}
          </ChipGroup>
        </>
      )}

      {mode === 'year' && (
        <>
          <p className={m.hint}>那一年的年度小册里挑过的回忆；没挑过，就是那一年的全部回忆。</p>
          <ChipGroup aria-label="年份">
            {years.map((y) => (
              <Chip
                key={y}
                font="ui"
                selected={origin?.kind === 'review' && origin.year === y}
                onChange={() =>
                  onChange({ items: { ...EMPTY_ITEMS, experienceIds: experiencesOfReview(index, y) }, origin: { kind: 'review', year: y } })
                }
              >
                {y} 年<span className={m.count}>{yearCounts.get(y) ?? 0} 段</span>
              </Chip>
            ))}
          </ChipGroup>
        </>
      )}

      {!isEmptyItems(items) && (
        <Button variant="text" onClick={() => onChange({ items: EMPTY_ITEMS })}>
          清空，重新挑
        </Button>
      )}
    </div>
  );
}
