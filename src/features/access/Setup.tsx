import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { normalizePassphrase, passphraseStrength } from '@/crypto';
import type { FuzzyDate } from '@/model/types';
import { useAppStore } from '@/state/store';
import { Button, Checkbox, Field, LetterSheet, PostcodeDate, TextInput, cx } from '@/ui';
import { OpenedEnvelope } from '@/features/home/Envelope';
import { sinceText } from './gateRules';
import { Password } from './Password';
import { Repository } from './Repository';
import { Sealing } from './Sealing';
import s from './Access.module.css';

type Step = 'names' | 'since' | 'keys' | 'home';

const STEPS: { id: Step; label: string }[] = [
  { id: 'names', label: '怎么称呼' },
  { id: 'since', label: '在一起的日子' },
  { id: 'keys', label: '各自的口令' },
  { id: 'home', label: '放在哪里' },
];

const NAME_MAX = 24;

export interface SetupLetterProps {
  onStart: () => void;
  onFail: () => void;
}

/**
 * 初次建册：一张信纸，分四步说人话。两个人怎么称呼、在一起从哪天开始（可以只到年或月，也可以不填）、
 * 各自的口令（丢了没法找回）、放在哪里（连 GitHub 仓库的技术细节折叠起来）。
 */
export function SetupLetter({ onStart, onFail }: SetupLetterProps) {
  const createVault = useAppStore((st) => st.createVault);
  const canWrite = useAppStore((st) => st.canWrite);
  const github = useAppStore((st) => st.github);
  const [step, setStep] = useState<Step>('names');
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [since, setSince] = useState<FuzzyDate>();
  const [separate, setSeparate] = useState(true);
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const titleId = useId();

  // 换步以后把焦点放到这一步的标题上，读屏从这里接着念；第一次打开不抢焦点。
  useEffect(() => {
    if (moved.current) heading.current?.focus();
    moved.current = true;
  }, [step]);

  const nameA = first.trim() || '你';
  const nameB = second.trim() || '另一个人';

  function go(next: Step) {
    setError('');
    setStep(next);
  }

  function submitNames(event: FormEvent) {
    event.preventDefault();
    if (!first.trim() || !second.trim()) return setError('两个人的称呼都写上，就能往下走。');
    go('since');
  }

  function submitKeys(event: FormEvent) {
    event.preventDefault();
    const weakA = passphraseStrength(a);
    if (!weakA.ok) return setError(`${separate ? `${nameA}的口令` : '口令'}还不够安全：${weakA.hint}`);
    if (separate) {
      const weakB = passphraseStrength(b);
      if (!weakB.ok) return setError(`${nameB}的口令还不够安全：${weakB.hint}`);
      if (normalizePassphrase(a) === normalizePassphrase(b)) return setError('两个人的口令要不一样。想共用一个，就取消上面那一项。');
    }
    go('home');
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    if (busy || !canWrite) return;
    setBusy(true);
    setError('');
    onStart();
    try {
      await createVault({
        names: [first.trim(), second.trim()],
        passphrases: { a, b: separate ? b : undefined },
        since: sinceText(since),
      });
    } catch (e) {
      onFail();
      setBusy(false);
      setError((e as Error).message);
    }
  }

  const index = STEPS.findIndex((x) => x.id === step);
  const back = index > 0 && !busy && (
    <Button variant="text" onClick={() => go(STEPS[index - 1]!.id)}>
      上一步
    </Button>
  );
  const errorLine = error && (
    <p className={s.error} role="alert">
      {error}
    </p>
  );

  let body: ReactNode;
  if (step === 'names') {
    body = (
      <form className={s.step} onSubmit={submitNames} noValidate>
        <p className={s.say}>写你们平时怎么叫彼此。只有你们两个看得到，访客看不到。</p>
        <div className={s.pair}>
          <Field label="你">
            <TextInput variant="line" hand value={first} maxLength={NAME_MAX} autoComplete="off" autoFocus
              onChange={(e) => setFirst(e.target.value)} style={{ color: 'var(--person-a)' }} />
          </Field>
          <Field label="另一个人">
            <TextInput variant="line" hand value={second} maxLength={NAME_MAX} autoComplete="off"
              onChange={(e) => setSecond(e.target.value)} style={{ color: 'var(--person-b)' }} />
          </Field>
        </div>
        {errorLine}
        <div className={s.actions}>
          <Button type="submit" variant="primary">下一步</Button>
        </div>
      </form>
    );
  } else if (step === 'since') {
    body = (
      <form className={s.step} onSubmit={(e) => { e.preventDefault(); go('keys'); }} noValidate>
        <p className={s.say}>记得哪天就写到哪天。只记得年份或月份也可以，不记得就先空着，以后在设置里补。</p>
        <PostcodeDate value={since} onChange={setSince} label="在一起的日子" allowNote={false} />
        <div className={s.actions}>
          {back}
          <Button type="submit" variant="primary">{since ? '下一步' : '先空着，下一步'}</Button>
        </div>
      </form>
    );
  } else if (step === 'keys') {
    body = (
      <form className={s.step} onSubmit={submitKeys} noValidate>
        <p className={s.say}>
          每个人用自己的口令打开，写下的话会署上自己的名字。口令丢了没有办法找回，请各自记好、各自保管；只要还有一个人记得，就能在设置里帮另一个人换新口令。
        </p>
        <Checkbox
          checked={separate}
          onChange={(v) => { setSeparate(v); setError(''); }}
          label="两个人各用各的口令"
          description={separate ? undefined : `共用一个口令时，写下的话都会署${nameA}的名字。`}
        />
        <Password label={separate ? `${nameA}的口令` : '共用的口令'} value={a} onChange={setA} creating variant="line"
          ink="var(--person-a)" />
        {separate && (
          <Password label={`${nameB}的口令`} value={b} onChange={setB} creating variant="line" ink="var(--person-b)" />
        )}
        {errorLine}
        <div className={s.actions}>
          {back}
          <Button type="submit" variant="primary">下一步</Button>
        </div>
      </form>
    );
  } else {
    body = (
      <div className={s.step}>
        {canWrite ? (
          <p className={s.say}>
            {github
              ? `回忆册会在这台设备上加密，再存进 ${github.owner}/${github.repo}。`
              : '回忆册会在这台设备上加密，再存进这个网站的仓库目录。'}
            {separate ? `建好以后先由你打开，${nameB}用自己的口令打开。` : `建好以后两个人都用共用的口令打开。`}
          </p>
        ) : (
          <Repository variant="line" />
        )}
        <form className={s.actions} onSubmit={create}>
          {back}
          {busy && <Sealing label="正在建册" />}
          <Button type="submit" variant="primary" disabled={!canWrite || busy}>
            建好回忆册
          </Button>
        </form>
        {!canWrite && !error && <p className={s.note}>连上仓库以后，就能建好回忆册。</p>}
        {errorLine}
      </div>
    );
  }

  return (
    <div className={s.paper} data-arrive="direct">
      <LetterSheet as="section" airmail writing className={s.sheet} aria-labelledby={titleId}>
        <Link to="/" className={s.close} aria-label="回到信封">
          <X size={20} aria-hidden="true" />
        </Link>
        <p id={titleId} className={s.kicker}>建一本两个人的回忆册</p>
        <ol className={s.steps} aria-label="建册的几步">
          {STEPS.map((x, i) => (
            <li key={x.id} aria-current={x.id === step ? 'step' : undefined} className={cx(i < index && s.done)}>
              <span className={s.dot} aria-hidden="true" />
              <span className={s.stepName}>{x.label}</span>
            </li>
          ))}
        </ol>
        <h1 ref={heading} tabIndex={-1} className={s.title}>
          {step === 'names' && '两个人怎么称呼'}
          {step === 'since' && '在一起从哪天开始'}
          {step === 'keys' && '各自的口令'}
          {step === 'home' && '回忆册放在哪里'}
        </h1>
        {body}
      </LetterSheet>
      <OpenedEnvelope className={s.under} />
    </div>
  );
}
