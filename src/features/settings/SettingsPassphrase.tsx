/**
 * 「口令」：换自己的口令；共用一个口令时，给对方设一个只属于对方的。
 * 改的是仓库里的 vault.json，所以要连上可以写入的仓库。
 */
import { useState } from 'react';
import type { FormEvent } from 'react';
import { useAtlas } from '@/app/atlas';
import { Password } from '@/features/access/Access';
import { Button, LetterSheet } from '@/ui';
import s from './Settings.module.css';

function useForm(run: (current: string, next: string) => Promise<void>) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!current || !next) {
      setError('两格都要填。');
      return;
    }
    setBusy(true);
    setError('');
    setDone(false);
    try {
      await run(current, next);
      setCurrent('');
      setNext('');
      setDone(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { current, setCurrent, next, setNext, busy, error, done, submit };
}

export function PassphraseLetter() {
  const { index, me, canWrite, changePassphrase, setPassphraseFor } = useAtlas();
  const other = me === 'a' ? 'b' : 'a';
  const otherName = index.couple.people[other].name;
  const mine = useForm(changePassphrase);
  const theirs = useForm((current, next) => setPassphraseFor(other, current, next));

  return (
    <LetterSheet as="section" className={s.letter} aria-labelledby="settings-passphrase">
      <h2 id="settings-passphrase" className={s.title}>
        口令
      </h2>
      <p className={s.say}>
        换了口令以后，别的设备上「记住我」的解锁会失效，要用新口令重新解开一次。旧口令仍然能解开仓库历史里的旧版本，担心旧口令泄露的话，把仓库设成私有。
      </p>
      {!canWrite ? (
        <p className={s.small}>这台设备没连上可以写入的仓库，换不了口令。先在「保存到哪里」连上仓库。</p>
      ) : (
        <>
          <form className={s.group} onSubmit={mine.submit} noValidate>
            <Password label="现在的口令" value={mine.current} onChange={mine.setCurrent} />
            <Password label="新口令" value={mine.next} onChange={mine.setNext} creating />
            {mine.error && (
              <p className={s.error} role="alert">
                {mine.error}
              </p>
            )}
            <p className={s.small} role="status">
              {mine.done ? '换好了。下次解锁用新口令。' : ''}
            </p>
            <div>
              <Button type="submit" loading={mine.busy} loadingText="正在换">
                换成新口令
              </Button>
            </div>
          </form>
          <details className={s.disclosure}>
            <summary>给{otherName}设一个口令</summary>
            <form className={s.group} onSubmit={theirs.submit} noValidate>
              <p className={s.say}>
                如果你们共用一个口令，可以在这里给{otherName}设一个只属于{otherName}的，之后{otherName}写下的话会署{otherName}的名字。{otherName}原来的口令会失效，记得当面告诉{otherName}新的。
              </p>
              <Password label="你现在的口令" value={theirs.current} onChange={theirs.setCurrent} />
              <Password label={`给${otherName}的新口令`} value={theirs.next} onChange={theirs.setNext} creating />
              {theirs.error && (
                <p className={s.error} role="alert">
                  {theirs.error}
                </p>
              )}
              <p className={s.small} role="status">
                {theirs.done ? `设好了。${otherName}下次用新口令解锁。` : ''}
              </p>
              <div>
                <Button type="submit" loading={theirs.busy} loadingText="正在设">
                  给{otherName}设好口令
                </Button>
              </div>
            </form>
          </details>
        </>
      )}
    </LetterSheet>
  );
}
