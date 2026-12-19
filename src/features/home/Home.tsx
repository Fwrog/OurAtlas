import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LockKeyhole, Mail } from 'lucide-react';
import type { PublicConfig } from '@/model/types';
// 首屏只带信封：按文件引入用到的几个组件，不经过 @/ui 的汇总导出，也不引入状态模块。
import { Button } from '@/ui/Button';
import { useReducedMotion } from '@/ui/useMediaQuery';
import { Desk } from './Desk';
import { Envelope } from './Envelope';
import type { EnvelopeStage } from './Envelope';
import { FADE_MS, OPENING, isUnlockedNow, markOpened, openingMode, sessionStore } from './opening';
import s from './Home.module.css';

// 陈列的分享（明信片、邮戳、解开分享包）只在首页配置里有陈列时才下载。
const FeaturedShelf = lazy(() => import('./Featured').then((m) => ({ default: m.FeaturedShelf })));

export { Desk } from './Desk';
export { Envelope, OpenedEnvelope } from './Envelope';

/** 访客只取明确公开的配置：不启动解锁、设备恢复或远端同步。undefined = 还在读。 */
function usePublicConfig(): PublicConfig | null | undefined {
  const [config, setConfig] = useState<PublicConfig | null>();
  useEffect(() => {
    const controller = new AbortController();
    fetch('./vault/public.json', { cache: 'no-store', signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: PublicConfig | null) => setConfig(data?.schema === 1 ? data : null))
      .catch((error: Error) => {
        if (error.name !== 'AbortError') setConfig(null);
      });
    return () => controller.abort();
  }, []);
  return config;
}

export function Home() {
  const config = usePublicConfig();
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const [stage, setStage] = useState<EnvelopeStage>('idle');
  const pending = useRef<{ to: string; timer: number } | null>(null);

  function go() {
    const next = pending.current;
    if (!next) return;
    window.clearTimeout(next.timer);
    pending.current = null;
    // 口令页据此知道信纸是从信封里抽出来的，不再自己淡入。
    navigate(next.to, { state: { from: 'envelope' } });
  }

  function open() {
    if (pending.current) return go();
    const unlocked = isUnlockedNow();
    const mode = openingMode(sessionStore(), { reducedMotion: reduced, unlocked });
    if (mode === 'full') markOpened(sessionStore());
    setStage(mode === 'full' ? 'opening' : 'leaving');
    pending.current = {
      to: unlocked ? '/atlas' : '/unlock',
      timer: window.setTimeout(go, mode === 'full' ? OPENING.done : FADE_MS),
    };
  }

  // 拆信进行中：任意一次点击、Enter、空格或 Esc 都直接跳到终点。
  // 晚一拍再挂监听，免得触发拆信的那一下点击冒泡到 window 时被当成「跳过」。
  useEffect(() => {
    if (stage === 'idle') return;
    const skip = (event: Event) => {
      if (event instanceof KeyboardEvent && !['Enter', ' ', 'Escape'].includes(event.key)) return;
      event.preventDefault();
      go();
    };
    const timer = window.setTimeout(() => {
      window.addEventListener('click', skip);
      window.addEventListener('keydown', skip);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('click', skip);
      window.removeEventListener('keydown', skip);
    };
    // go 只读 ref 和稳定的 navigate，跟着 stage 挂一次就够。
  }, [stage]);

  useEffect(() => () => window.clearTimeout(pending.current?.timer), []);

  const names = config?.names?.map((n) => n.trim()).filter(Boolean);
  return (
    <Desk>
      <div className={s.stack} data-loading={config === undefined ? '' : undefined}>
        <Envelope
          addressee={names?.length === 2 ? names.join(' 和 ') : '未来的我们'}
          tagline={config?.tagline?.trim() || '把一起走过的地方，写成一封慢慢读的信。'}
          since={config?.since}
          stage={stage}
          onOpen={open}
          action={
            <Button variant="primary" size="lg" iconStart={<Mail size={19} />} onClick={open}>
              拆开这封信
            </Button>
          }
        />
        <p className={s.private}>
          <LockKeyhole size={14} aria-hidden="true" />
          私密的回忆都用口令加密，只有我们两个能打开
        </p>
        {!!config?.featured?.length && (
          <Suspense fallback={null}>
            <FeaturedShelf items={config.featured} />
          </Suspense>
        )}
      </div>
    </Desk>
  );
}
