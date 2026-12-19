import { useState } from 'react';
import type { FormEvent } from 'react';
import { useAppStore } from '@/state/store';
import { Button, Field, TextInput } from '@/ui';
import { inferRepo, parseRepoInput } from './gateRules';
import s from './Access.module.css';

/**
 * 把回忆册放在哪里：用白话说清楚「存进你们自己的 GitHub 仓库」，技术步骤折叠在「怎么获取」里。
 * 设置页也用它（不传参数）。
 */
export function Repository({ variant = 'box' }: { variant?: 'box' | 'line' } = {}) {
  const connectGitHub = useAppStore((st) => st.connectGitHub);
  const disconnectGitHub = useAppStore((st) => st.disconnectGitHub);
  const github = useAppStore((st) => st.github);
  const publicRepo = useAppStore((st) => st.publicConfig?.repo);
  const creating = useAppStore((st) => st.phase === 'no-vault');
  const guess = publicRepo ? { owner: publicRepo.owner, repo: publicRepo.name } : inferRepo(location.href);
  const [repo, setRepo] = useState(guess ? `${guess.owner}/${guess.repo}` : '');
  const [branch, setBranch] = useState(publicRepo?.branch || 'main');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ref = parseRepoInput(repo);
    if (!ref) return setError('仓库要写成「用户名/仓库名」，或者直接粘贴仓库的网址。');
    if (!token.trim()) return setError('还差钥匙：按下面「怎么获取」拿到以后粘贴进来。');
    setBusy(true);
    setError('');
    try {
      await connectGitHub({ owner: ref.owner, repo: ref.repo, branch: branch.trim() || 'main', token: token.trim() });
      setToken('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (github) {
    return (
      <div className={s.repo}>
        <p className={s.say}>
          回忆册存在 <strong>{github.owner}/{github.repo}</strong>（{github.branch} 分支）里，这台设备写的会自动寄回去。
        </p>
        <div>
          <Button onClick={disconnectGitHub}>断开仓库连接</Button>
        </div>
      </div>
    );
  }

  return (
    <form className={s.repo} onSubmit={connect} noValidate>
      <p className={s.say}>
        {creating
          ? '回忆册先在这台设备上加密，再存进你们自己的 GitHub 仓库，网站从那里读。连上仓库就能建册。'
          : '连上仓库，这台设备上写的回忆才能寄回去，另一个人那边也看得到。'}
      </p>
      <Field label="仓库">
        <TextInput variant={variant} value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="用户名/仓库名"
          autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      </Field>
      <Field label="钥匙" hint="只在这台设备上加密保存，不会写进仓库。">
        <TextInput variant={variant} type="password" value={token} onChange={(e) => setToken(e.target.value)}
          autoComplete="off" spellCheck={false} placeholder="github_pat_…" />
      </Field>
      <details className={s.howto}>
        <summary>怎么获取这把钥匙</summary>
        <ol>
          <li>在 GitHub 打开 Settings → Developer settings → Personal access tokens → Fine-grained tokens，点 Generate new token。</li>
          <li>Repository access 选 Only select repositories，只勾这个仓库。</li>
          <li>Permissions 里把 Contents 设成 Read and write，其他保持默认。</li>
          <li>生成后复制以 github_pat_ 开头的那一串，粘贴到上面的「钥匙」。它过期以后，照样再生成一把换上。</li>
        </ol>
        <Field label="网站从哪个分支发布" hint="一般是 main，不用改。">
          <TextInput variant={variant} value={branch} onChange={(e) => setBranch(e.target.value)} autoCapitalize="none" spellCheck={false} />
        </Field>
      </details>
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      <div>
        <Button type="submit" loading={busy} loadingText="正在连接">
          连接仓库
        </Button>
      </div>
    </form>
  );
}
