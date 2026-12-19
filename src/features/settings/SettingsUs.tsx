/**
 * 「我们」与「首页给别人看的」两张信纸。
 * 称呼、墨水、在一起的日子写进加密库（updateCouple）；公开首页写进明文的 public.json，要连上仓库才能改。
 */
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useAtlas } from '@/app/atlas';
import { updateCouple } from '@/model/ops';
import type { FuzzyDate, PersonId, PublicConfig } from '@/model/types';
import { Button, Checkbox, Field, LetterSheet, PostcodeDate, TextInput, useToast } from '@/ui';
import { DEFAULT_INK, INK_CHOICES, inkOf, inkToStore, publicSince } from './settingsText';
import s from './Settings.module.css';

/** 「在一起的日子」停笔多久后收进库里。 */
const SINCE_SAVE_MS = 600;

function InkPicker({ id, name, color, onPick }: { id: PersonId; name: string; color?: string; onPick: (hex: string) => void }) {
  const current = inkOf(id, color);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const at = Math.max(0, INK_CHOICES.findIndex((ink) => ink.hex === current));
  const onKey = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (at + step + INK_CHOICES.length) % INK_CHOICES.length;
    onPick(INK_CHOICES[next]!.hex);
    refs.current[next]?.focus();
  };
  return (
    <div className={s.inks} role="radiogroup" aria-label={`${name}的墨水`} onKeyDown={onKey}>
      {INK_CHOICES.map((ink, i) => (
        <button
          key={ink.hex}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="radio"
          aria-checked={ink.hex === current}
          tabIndex={i === at ? 0 : -1}
          className={s.ink}
          style={{ ['--swatch' as string]: ink.hex, color: ink.hex }}
          onClick={() => onPick(ink.hex)}
        >
          {ink.name}
          {ink.hex === DEFAULT_INK[id] && '（默认）'}
        </button>
      ))}
    </div>
  );
}

function PersonCard({ id }: { id: PersonId }) {
  const { index, me, mutate } = useAtlas();
  const toast = useToast();
  const person = index.couple.people[id];
  const other = index.couple.people[id === 'a' ? 'b' : 'a'];
  const [name, setName] = useState(person.name);
  const [error, setError] = useState('');

  // 另一台设备改了称呼、同步进来：没在改的时候跟上。
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setName(person.name);
  }, [person.name]);

  const save = (patch: Parameters<typeof updateCouple>[1]) => {
    try {
      mutate((d) => updateCouple(d, patch, me));
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  };

  const commitName = () => {
    editing.current = false;
    const next = name.trim();
    if (!next) {
      setError('称呼不能空着，写一个对方平时叫的名字就好。');
      return;
    }
    setError('');
    if (next !== person.name) save({ people: { [id]: { name: next } } });
  };

  const ink = inkOf(id, person.color);
  const sameInk = ink === inkOf(other.id, other.color);

  return (
    <div className={s.person}>
      <Field label={id === me ? '你的称呼' : '对方的称呼'} error={error}>
        <TextInput
          variant="line"
          hand
          size="lg"
          value={name}
          maxLength={20}
          autoComplete="off"
          style={{ color: ink }}
          onFocus={() => {
            editing.current = true;
          }}
          onChange={(e) => setName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
      </Field>
      <InkPicker id={id} name={person.name} color={person.color} onPick={(hex) => save({ people: { [id]: { color: inkToStore(id, hex) } } })} />
      <p className={s.sample} style={{ color: ink }}>
        今天也想和你去看海。—— {person.name}
      </p>
      {sameInk && <p className={s.small}>和{other.name}用的是同一支墨水。署名还分得清，只是一眼看去像一个人写的。</p>}
    </div>
  );
}

function SinceField() {
  const { index, me, mutate } = useAtlas();
  const toast = useToast();
  const [value, setValue] = useState<FuzzyDate | undefined>(index.couple.since);
  const latest = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const flush = useRef(() => {});
  flush.current = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    try {
      mutate((d) => updateCouple(d, { since: latest.current }, me));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  useEffect(
    () => () => {
      if (timer.current !== undefined) flush.current();
    },
    [],
  );

  return (
    <PostcodeDate
      label="在一起的日子"
      value={value}
      onChange={(next) => {
        setValue(next);
        latest.current = next;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => flush.current(), SINCE_SAVE_MS);
      }}
    />
  );
}

export function UsLetter() {
  return (
    <LetterSheet as="section" className={s.letter} aria-labelledby="settings-us">
      <h2 id="settings-us" className={s.title}>
        我们
      </h2>
      <p className={s.say}>称呼和墨水会跟着每一段写下的话。墨水只列在纸上读得清的几种。</p>
      <div className={s.people}>
        <PersonCard id="a" />
        <PersonCard id="b" />
      </div>
      <SinceField />
      <p className={s.small}>只记得哪年哪月也可以，不用补到哪一天。纪念日按它来算。</p>
    </LetterSheet>
  );
}

function sameConfig(a: PublicConfig | null, b: PublicConfig): boolean {
  return (
    JSON.stringify([a?.names, a?.since, a?.tagline ?? undefined]) === JSON.stringify([b.names, b.since, b.tagline ?? undefined])
  );
}

export function PublicLetter() {
  const { index, publicConfig, savePublicConfig, canWrite } = useAtlas();
  const people = index.couple.people;
  const since = publicSince(index.couple.since);
  const [showNames, setShowNames] = useState(!!publicConfig?.names);
  const [names, setNames] = useState<[string, string]>(publicConfig?.names ?? [people.a.name, people.b.name]);
  const [showSince, setShowSince] = useState(!!publicConfig?.since);
  const [tagline, setTagline] = useState(publicConfig?.tagline ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const featured = publicConfig?.featured ?? [];

  const next: PublicConfig = {
    schema: 1,
    names: showNames ? [names[0].trim(), names[1].trim()] : undefined,
    since: showSince ? (since ?? publicConfig?.since) : undefined,
    tagline: tagline.trim() || undefined,
    featured,
    repo: publicConfig?.repo,
  };
  const changed = !sameConfig(publicConfig, next);

  async function save() {
    if (next.names && !next.names.every(Boolean)) {
      setError('两个称呼都写上，或者取消「在首页写上我们的称呼」。');
      return;
    }
    setError('');
    setDone(false);
    setBusy(true);
    try {
      await savePublicConfig(next);
      setDone(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <LetterSheet as="section" className={s.letter} aria-labelledby="settings-public">
      <h2 id="settings-public" className={s.title}>
        首页给别人看的
      </h2>
      <p className={s.say}>
        公开首页谁都能打开，不用口令。这里写的称呼、日子和一句话以明文放在仓库里；回忆、照片和地点都看不到，除非你们把某个分享陈列到首页。
      </p>
      {!canWrite && <p className={s.small}>这台设备没连上可以写入的仓库，改不了公开首页。先在下面「保存到哪里」连上仓库。</p>}
      <fieldset className={s.fieldset} disabled={!canWrite || busy}>
        <legend className={s.hidden}>公开首页上的内容</legend>
        <Checkbox label="在首页写上我们的称呼" description="可以用昵称或者首字母。" checked={showNames} onChange={setShowNames} />
        {showNames && (
          <div className={s.row}>
            <Field label="第一个称呼" hideLabel>
              <TextInput variant="line" hand value={names[0]} maxLength={20} onChange={(e) => setNames([e.target.value, names[1]])} />
            </Field>
            <span className={s.small}>和</span>
            <Field label="第二个称呼" hideLabel>
              <TextInput variant="line" hand value={names[1]} maxLength={20} onChange={(e) => setNames([names[0], e.target.value])} />
            </Field>
          </div>
        )}
        <Checkbox
          label="印上在一起的日子"
          description={
            since
              ? `首页的邮票上会印「${since.replaceAll('-', '.')}」，只印到你们记得的那一级。`
              : '先在上面「我们」里填上在一起的日子。'
          }
          checked={showSince && !!(since ?? publicConfig?.since)}
          disabled={!since && !publicConfig?.since}
          onChange={setShowSince}
        />
        <Field label="首页上的一句话" hint="不写就用默认的那一句。">
          <TextInput
            variant="line"
            hand
            value={tagline}
            maxLength={60}
            placeholder="把一起走过的地方，写成一封慢慢读的信。"
            onChange={(e) => setTagline(e.target.value)}
          />
        </Field>
      </fieldset>
      <p className={s.small}>
        {featured.length
          ? `首页上陈列着 ${featured.length} 个分享：${featured.map((f) => `「${f.title || '一封时空情书'}」`).join('')}。`
          : '首页上还没有陈列任何分享。'}
        <Button variant="text" size="sm" href="#/shares">
          去分享里看看
        </Button>
      </p>
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      <p className={s.small} role="status">
        {done && !changed ? '更新好了。网站重新发布以后（通常几分钟），访客就能看到。' : ''}
      </p>
      {canWrite && (
        <div>
          <Button onClick={save} loading={busy} loadingText="正在更新" disabled={!changed}>
            更新公开首页
          </Button>
        </div>
      )}
    </LetterSheet>
  );
}
