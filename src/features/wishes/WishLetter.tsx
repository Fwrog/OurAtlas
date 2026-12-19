import { useId, useState } from 'react';
import { createPlace, createWish, updateWish } from '@/model/ops';
import type { Wish } from '@/model/types';
import { useAppStore } from '@/state/store';
import { Button, LetterSheet, PlaceChip, TextInput, useMediaQuery } from '@/ui';
import { PlacePicker } from '../places/PlacePicker';
import s from './WishLetter.module.css';

export interface WishLetterProps {
  /** 缺省 = 许一个新心愿。 */
  wish?: Wish;
  /** 新心愿预先放上的地方（地方页里「在这里许个心愿」）。 */
  placeId?: string;
  /** 保存按钮用酒红实心：只在这一屏没有别的主按钮时传 true。 */
  primary?: boolean;
  onDone: (wish: Wish) => void;
  onCancel: () => void;
}

/**
 * 许一个心愿：一张小信纸，写一句话就能记下；想去的地方、想在什么时候都可以不填。
 * 地方可以从地方簿里挑，也可以写一个新称呼——新地方在心愿记下时才建，取消就什么也不留。
 */
export function WishLetter({ wish, placeId: presetPlace, primary = false, onDone, onCancel }: WishLetterProps) {
  const index = useAppStore((st) => st.index)!;
  const me = useAppStore((st) => st.me);
  const mutate = useAppStore((st) => st.mutate);
  const coarse = useMediaQuery('(pointer: coarse)');
  const id = useId();
  const [title, setTitle] = useState(wish?.title ?? '');
  const [placeId, setPlaceId] = useState(wish ? wish.placeId : presetPlace);
  const [newPlace, setNewPlace] = useState('');
  const [when, setWhen] = useState(wish?.note ?? '');
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState('');

  const place = placeId !== undefined ? index.places[placeId] : undefined;
  const shownPlace = newPlace ? { id: 'new', name: newPlace } : place ? { id: place.id, name: place.name } : null;

  function save() {
    if (!title.trim()) {
      setError('先写下想一起做什么，再记下这个心愿。');
      return;
    }
    let savedId = wish?.id;
    try {
      mutate((d) => {
        const target = newPlace ? createPlace(d, { name: newPlace }, me).id : place?.id;
        const note = when.trim() || undefined;
        if (wish) updateWish(d, wish.id, { title, placeId: target, note }, me);
        else savedId = createWish(d, { title, placeId: target, note }, me).id;
      });
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    // 从新的索引里取，不要把 mutate 里的草稿带出来。
    const saved = savedId !== undefined ? useAppStore.getState().index?.wishes[savedId] : undefined;
    if (saved) onDone(saved);
  }

  return (
    <LetterSheet
      as="form"
      writing
      className={s.letter}
      aria-label={wish ? '修改这个心愿' : '许一个心愿'}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <label className={s.label} htmlFor={`${id}-title`}>
        {wish ? '这个心愿' : '下一次，想一起做什么？'}
      </label>
      <TextInput
        id={`${id}-title`}
        variant="line"
        hand
        size="lg"
        value={title}
        placeholder="比如：坐最早一班车去看海"
        enterKeyHint="done"
        autoFocus={!coarse}
        onChange={(e) => {
          setTitle(e.target.value);
          if (error) setError('');
        }}
      />
      <div className={s.row}>
        <span className={s.rowLabel}>想去的地方</span>
        <PlaceChip
          place={shownPlace}
          missingText="加上地方，可以不填"
          onClick={() => setPicking(true)}
        />
        {shownPlace && (
          <Button
            variant="text"
            size="sm"
            onClick={() => {
              setPlaceId(undefined);
              setNewPlace('');
            }}
          >
            不写地方
          </Button>
        )}
      </div>
      {newPlace && <p className={s.hint}>「{newPlace}」会作为一个新地方记进地方簿，以后可以再放上地图。</p>}
      <div className={s.row}>
        <label className={s.rowLabel} htmlFor={`${id}-when`}>
          想在什么时候
        </label>
        <TextInput
          id={`${id}-when`}
          className={s.when}
          variant="line"
          hand
          value={when}
          placeholder="比如：明年春天，可以不填"
          onChange={(e) => setWhen(e.target.value)}
        />
      </div>
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      <div className={s.actions}>
        <Button variant="ghost" onClick={onCancel}>
          {wish ? '先不改' : '先不写'}
        </Button>
        <Button type="submit" variant={primary ? 'primary' : 'secondary'}>
          {wish ? '改好了' : '记下这个心愿'}
        </Button>
      </div>
      <PlacePicker
        open={picking}
        title="想去哪里？"
        description="从地方簿里挑一个，或者写下它的称呼，新起一个。"
        onClose={() => setPicking(false)}
        onPick={(picked) => {
          setPlaceId(picked.id);
          setNewPlace('');
          setPicking(false);
        }}
        onPickNew={(name) => {
          setNewPlace(name);
          setPicking(false);
        }}
      />
    </LetterSheet>
  );
}
