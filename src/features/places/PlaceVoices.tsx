import { useCallback, useEffect, useRef, useState } from 'react';
import { upsertVoice } from '@/model/ops';
import { voicesOf } from '@/model/queries';
import type { Person, PersonId, Voice } from '@/model/types';
import { useAppStore } from '@/state/store';
import { Button, VoiceAwaiting, VoiceBlock, VoiceEditor, useToast } from '@/ui';
import s from './PlaceVoices.module.css';

const PEOPLE: readonly PersonId[] = ['a', 'b'];
/** 停笔这么久就把写的话收好。 */
const SAVE_AFTER_MS = 1200;

/** 我写在这个地方上的话：没写过就直接是一块信纸；写过了先读，点「改写」再写。 */
function MyVoice({ person, voice, placeId }: { person: Person; voice?: Voice; placeId: string }) {
  const mutate = useAppStore((st) => st.mutate);
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(voice?.text ?? '');
  const saved = useRef(voice?.text ?? '');
  const latest = useRef(text);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const save = useCallback(
    (value: string, finishing: boolean) => {
      clearTimeout(timer.current);
      if (value === saved.current) return;
      // 写到一半删光了不算删掉，等人说「写好了」或者离开时再定。
      if (!value.trim() && !finishing) return;
      // 这个地方刚被合并或删掉（页面正在离开）：没有地方可写了。
      if (!useAppStore.getState().index?.places[placeId]) return;
      try {
        mutate((d) => {
          upsertVoice(d, { kind: 'place', id: placeId }, person.id, value);
        });
        saved.current = value;
      } catch (e) {
        toast.error((e as Error).message);
      }
    },
    [mutate, placeId, person.id, toast],
  );

  // 离开页面时，没来得及收好的话也收好。
  useEffect(() => () => save(latest.current, true), [save]);

  const showEditor = editing || !voice;
  if (!showEditor && voice) {
    return (
      <div className={s.mine}>
        <VoiceBlock voice={voice} person={person} />
        <Button
          variant="text"
          size="sm"
          className={s.edit}
          onClick={() => {
            setText(voice.text);
            latest.current = voice.text;
            saved.current = voice.text;
            setEditing(true);
          }}
        >
          改写
        </Button>
      </div>
    );
  }
  return (
    <div className={s.mine}>
      <VoiceEditor
        person={person}
        value={text}
        minRows={2}
        writtenAt={voice?.createdAt}
        placeholder="像在明信片背面那样，写几句关于这里的话"
        autoFocus={editing}
        aria-label={`${person.name}写给这个地方的话`}
        onChange={(next) => {
          // 第一次落笔就进入书写状态：收好以后也不要在写的时候突然换成阅读的样子。
          setEditing(true);
          setText(next);
          latest.current = next;
          clearTimeout(timer.current);
          timer.current = setTimeout(() => save(next, false), SAVE_AFTER_MS);
        }}
        onBlur={() => save(text, false)}
      />
      {(editing || text.trim()) && (
        <Button
          variant="text"
          size="sm"
          className={s.edit}
          onClick={() => {
            save(text, true);
            setEditing(false);
          }}
        >
          写好了
        </Button>
      )}
    </div>
  );
}

/** 写在这个地方上的话：两个人各写各的，就像在明信片背面写字。 */
export function PlaceVoices({ placeId }: { placeId: string }) {
  const index = useAppStore((st) => st.index)!;
  const me = useAppStore((st) => st.me);
  const people = index.couple.people;
  const voices = voicesOf(index, { kind: 'place', id: placeId });
  const of = (author: PersonId) => voices.filter((v) => v.author === author).at(-1);
  return (
    <div className={s.voices}>
      {PEOPLE.map((pid) => {
        const person = people[pid];
        const voice = of(pid);
        if (pid === me) return <MyVoice key={`${placeId}:${pid}`} person={person} voice={voice} placeId={placeId} />;
        return voice ? <VoiceBlock key={pid} voice={voice} person={person} /> : <VoiceAwaiting key={pid} person={person} />;
      })}
    </div>
  );
}
