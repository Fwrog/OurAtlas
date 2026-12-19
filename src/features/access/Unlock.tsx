import { useId, useRef, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Check, X } from 'lucide-react';
import type { PersonId } from '@/model/types';
import { useAppStore } from '@/state/store';
import { Button, Checkbox, Chip, ChipGroup, LetterSheet, useToast } from '@/ui';
import { OpenedEnvelope } from '@/features/home/Envelope';
import { localStore, readLastPerson, unlockErrorText, writeLastPerson } from './gateRules';
import { Password } from './Password';
import { Sealing } from './Sealing';
import s from './Access.module.css';

export interface UnlockLetterProps {
  /** 马上要解锁（Gate 据此在解锁后带上 state.from = 'unlock' 跳转）。 */
  onStart: () => void;
  /** 没解开：撤销 onStart。 */
  onFail: () => void;
}

/**
 * 口令信纸：「是谁回来了」点自己的名字（只有公开了称呼时才有），写口令，拆开。
 * 口令决定是谁：点的名字只用来上墨色、说清楚怎么办，并记住这台设备上次是谁。
 */
export function UnlockLetter({ onStart, onFail }: UnlockLetterProps) {
  const unlock = useAppStore((st) => st.unlock);
  const publicNames = useAppStore((st) => st.publicConfig?.names);
  const toast = useToast();
  const { state } = useLocation();
  const titleId = useId();
  const input = useRef<HTMLInputElement>(null);
  const names = publicNames?.every((n) => n.trim()) ? ([publicNames[0].trim(), publicNames[1].trim()] as const) : undefined;
  const [who, setWho] = useState<PersonId | undefined>(() => (names ? readLastPerson(localStore()) : undefined));
  const [passphrase, setPassphrase] = useState('');
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fromEnvelope = (state as { from?: string } | null)?.from === 'envelope';

  async function open(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!passphrase) {
      setError('先写下口令，再拆开。');
      input.current?.focus();
      return;
    }
    setBusy(true);
    setError('');
    onStart();
    try {
      await unlock(passphrase, { remember });
      const { me, index } = useAppStore.getState();
      if (me) {
        writeLastPerson(localStore(), me);
        const name = index?.couple.people[me]?.name;
        if (names && who && who !== me && name) toast.show(`这是${name}的口令，已经按${name}打开。`);
      }
    } catch (e) {
      onFail();
      setBusy(false);
      setError(unlockErrorText(e, names, who));
      input.current?.select();
    }
  }

  const ink = who ? `var(--person-${who})` : undefined;
  const label = names && who ? `${names[who === 'a' ? 0 : 1]}的口令` : '我们的口令';
  return (
    <div className={s.paper} data-arrive={fromEnvelope ? 'envelope' : 'direct'}>
      <LetterSheet as="form" airmail className={s.sheet} onSubmit={open} aria-labelledby={titleId} noValidate>
        <Link to="/" className={s.close} aria-label="回到信封">
          <X size={20} aria-hidden="true" />
        </Link>
        <h1 id={titleId} className={s.title}>
          致{names ? names.join(' 和 ') : '我们'}：
        </h1>
        <p className={s.lead}>写下我们的口令，就能打开这本回忆册。</p>
        {names && (
          <fieldset className={s.who}>
            <legend>是谁回来了？</legend>
            <ChipGroup>
              {(['a', 'b'] as const).map((id, i) => (
                <Chip
                  key={id}
                  selected={who === id}
                  onChange={() => {
                    setWho(id);
                    setError('');
                    input.current?.focus();
                  }}
                  icon={who === id ? <Check size={15} strokeWidth={2.4} /> : undefined}
                  className={s.person}
                  style={{ '--ink-author': `var(--person-${id})` } as CSSProperties}
                >
                  {names[i]}
                </Chip>
              ))}
            </ChipGroup>
          </fieldset>
        )}
        <Password ref={input} label={label} value={passphrase} onChange={(v) => { setPassphrase(v); if (error) setError(''); }}
          variant="line" ink={ink} autoFocus />
        <Checkbox
          checked={remember}
          onChange={setRemember}
          label="在这台设备上记住我"
          description="只在自己的手机或电脑上勾。之后打开不用再写口令；在设置里锁上以后要重新写。"
        />
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
        <div className={s.actions}>
          {busy && <Sealing label="正在拆信" />}
          <Button type="submit" variant="primary" size="lg" disabled={busy}>
            拆开
          </Button>
        </div>
      </LetterSheet>
      <OpenedEnvelope className={s.under} />
    </div>
  );
}
