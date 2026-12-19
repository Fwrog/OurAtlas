import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { nowIso } from '@/model/clock';
import { openShare, ShareExpiredError } from '@/share/open';
import type { SharePlan } from '@/share/redact';
import { useAppStore } from '@/state/store';
import { BlobSourceProvider, Button, LetterSheet, Wordmark } from '@/ui';
import type { BlobSource } from '@/ui';
import { Desk } from '@/features/home/Desk';
import { Sealing } from '@/features/access/Sealing';
import { ShareLetter } from './Letter';
import v from './Viewer.module.css';

export { ShareLetter, footerLines, formatExpiry } from './Letter';

type Opened = Awaited<ReturnType<typeof openShare>>;

export type ShareProblem = 'expired' | 'missing' | 'key' | 'offline';

/** 打不开的原因。open.ts 的错误按 name 区分；其余（网络、格式）都算暂时取不到。 */
export function shareProblemOf(error: unknown): ShareProblem {
  const name = (error as { name?: string } | undefined)?.name;
  if (name === 'ShareExpiredError') return 'expired';
  if (name === 'ShareMissingError') return 'missing';
  if (name === 'ShareKeyError') return 'key';
  return 'offline';
}

const PROBLEMS: Record<ShareProblem, { title: string; body: string }> = {
  expired: {
    title: '这封信已经收回了',
    body: '寄信的人给它定了能打开的日子，现在已经过了。还想看的话，请向他们再要一份。',
  },
  missing: {
    title: '这封信已经收回了',
    body: '也可能刚寄出、还在路上：过几分钟再打开试试。一直打不开的话，请向寄信的人确认。',
  },
  key: {
    title: '这条链接不完整',
    body: '链接最后那一段像是被截断了。请把整条链接重新复制一遍，再打开。',
  },
  offline: {
    title: '现在取不到这封信',
    body: '可能是网络断了。检查网络后再试一次。',
  },
};

/** 打不开时也是一封信：说清楚发生了什么、怎么办，不是报错页。 */
function Returned({ problem, onRetry }: { problem: ShareProblem; onRetry: () => void }) {
  const { title, body } = PROBLEMS[problem];
  return (
    <LetterSheet airmail className={v.returned}>
      <Wordmark size={20} className={v.mark} />
      <h1 className={v.returnedTitle}>{title}</h1>
      <p className={v.returnedBody}>{body}</p>
      <div className={v.returnedActions}>
        {problem === 'offline' && (
          <Button variant="primary" onClick={onRetry}>
            再试一次
          </Button>
        )}
        <Link to="/" className={v.homeLink}>
          去 OurAtlas 首页看看
        </Link>
      </div>
    </LetterSheet>
  );
}

function GuestLetter({ shareId, secret, onRetry }: { shareId: string; secret: string; onRetry: () => void }) {
  const [opened, setOpened] = useState<Opened>();
  const [problem, setProblem] = useState<ShareProblem>();

  useEffect(() => {
    let active = true;
    let session: Opened | undefined;
    let timer: number | undefined;
    openShare(shareId, secret)
      .then((result) => {
        if (!active) return result.close();
        session = result;
        setOpened(result);
        const expires = result.manifest.expiresAt;
        if (!expires) return;
        // 开着页面时到期：收回解密出来的照片，换成「已经收回」的信。
        const check = () => {
          const left = Date.parse(expires) - Date.parse(nowIso());
          if (left > 0) timer = window.setTimeout(check, Math.min(left, 2_147_483_647));
          else {
            result.close();
            setOpened(undefined);
            setProblem(shareProblemOf(new ShareExpiredError()));
          }
        };
        check();
      })
      .catch((e) => {
        if (active) setProblem(shareProblemOf(e));
      });
    return () => {
      active = false;
      window.clearTimeout(timer);
      session?.close();
    };
  }, [shareId, secret]);

  const source = useMemo<BlobSource | undefined>(
    () => opened && { getUrl: (ref) => opened.getUrl(ref.id, ref.mime) },
    [opened],
  );

  if (opened && source) {
    return (
      <BlobSourceProvider value={source}>
        <ShareLetter manifest={opened.manifest} />
      </BlobSourceProvider>
    );
  }
  if (problem) return <Returned problem={problem} onRetry={onRetry} />;
  return <Sealing label="正在拆开这封信" className={v.waiting} />;
}

/** 访客的分享页：只读这一个分享包，不碰私密库，也不发任何第三方请求。 */
export function ShareViewer() {
  const { shareId = '', key = '' } = useParams();
  const [attempt, setAttempt] = useState(0);
  return (
    <Desk className={v.desk}>
      <GuestLetter key={`${shareId}/${key}/${attempt}`} shareId={shareId} secret={key} onRetry={() => setAttempt((n) => n + 1)} />
    </Desk>
  );
}

/** 发出前的预览：同一封信，照片从库里解密（只用计划里列出的文件）。 */
export function SharePreview({ plan }: { plan: SharePlan }) {
  const getBlobUrl = useAppStore((st) => st.getBlobUrl);
  const source = useMemo<BlobSource>(() => {
    const sources = new Map(plan.blobs.map((b) => [b.blobId, b.source]));
    return {
      getUrl: async (ref) => {
        const found = sources.get(ref.id);
        if (!found) throw new Error('预览里找不到这张照片。');
        return getBlobUrl(found);
      },
    };
  }, [plan, getBlobUrl]);
  return (
    <BlobSourceProvider value={source}>
      <ShareLetter manifest={plan.manifest} preview />
    </BlobSourceProvider>
  );
}

