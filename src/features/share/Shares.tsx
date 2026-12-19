/**
 * /shares：寄出去的分享，一张明信片一份。还能打开的在上面，收回或过期的在下面。
 * 每张可以复制链接、放到公开首页或从首页撤下、收回（要确认）。
 */
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Copy } from 'lucide-react';
import { PageTitle } from '@/app/chrome';
import { useAtlas } from '@/app/atlas';
import { compareIso, nowIso } from '@/model/clock';
import { fuzzyDateFromParts } from '@/model/fuzzyDate';
import { deleteShare, revokeShare, upsertShare } from '@/model/ops';
import { localToday } from '@/model/stories';
import type { Share } from '@/model/types';
import { shareUrl } from '@/share/bundle';
import { listShareFiles, useAppStore } from '@/state/store';
import {
  Button, ConfirmDialog, Dialog, EmptyState, OverflowMenu, Postcard, PostcardImage, Postmark, TextInput, storyPhotoOf,
  useToast, type MenuEntry,
} from '@/ui';
import { formatExpiry } from './Letter';
import { privacySummary, shareCover, shareScope, shareState, type ShareState } from './shareRules';
import m from './Manage.module.css';

/** 寄出以后带回列表的 location.state：哪一张是刚寄出的。 */
export interface SentState {
  sent: string;
}

/** 复制链接；浏览器不让写剪贴板时，弹出一个能手动复制的框。 */
export function useCopyLink() {
  const toast = useToast();
  const [manual, setManual] = useState('');
  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success('链接复制好了，发给想给看的人就行。');
    } catch {
      setManual(url);
    }
  };
  const dialog = (
    <Dialog
      open={!!manual}
      onClose={() => setManual('')}
      title="手动复制这条链接"
      description="浏览器没让我们直接复制。长按或全选下面这条链接，再复制。整条都要，最后那一段是打开它的钥匙。"
      footer={<Button onClick={() => setManual('')}>好了</Button>}
    >
      <TextInput readOnly value={manual} aria-label="分享链接" onFocus={(e) => e.currentTarget.select()} autoFocus />
    </Dialog>
  );
  return { copy, dialog };
}

function statusText(share: Share, state: ShareState, fresh: boolean, waitsForSite: boolean): string {
  switch (state) {
    case 'revoked':
      return `${formatExpiry(share.revokedAt!)} 收回了。`;
    case 'expired':
      return `${formatExpiry(share.expiresAt!)} 过期了，链接打不开了。收回它，会顺便删掉留在仓库里的那一份。`;
    case 'unbuilt':
      return '没有寄完：生成到一半停了。收回它，再重新分享一次。';
    default: {
      const until = share.expiresAt ? `${formatExpiry(share.expiresAt)} 以后打不开。` : '一直能打开，直到你们收回。';
      if (fresh && waitsForSite) return `刚寄出。网站重新发布以后链接才能打开，一般要几分钟。${until}`;
      return fresh ? `刚寄出。${until}` : until;
    }
  }
}

interface CardProps {
  share: Share;
  state: ShareState;
  featured: boolean;
  fresh: boolean;
  onCopy: (url: string) => void;
  onFeature: (share: Share, on: boolean) => void;
  onRevoke: (share: Share) => void;
  onForget: (share: Share) => void;
}

function ShareCard({ share, state, featured, fresh, onCopy, onFeature, onRevoke, onForget }: CardProps) {
  const { index, canWrite, github } = useAtlas();
  const cover = shareCover(index, share);
  const sent = localToday(share.createdAt);
  const live = state === 'active';
  const scope = shareScope(index, share.items) || '里面的回忆已经删掉了';
  const url = shareUrl(share);
  const canRevoke = canWrite && !share.revokedAt;
  const copyRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (fresh) copyRef.current?.focus();
  }, [fresh]);

  const menu: MenuEntry[] = [];
  if (live) menu.push({ id: 'open', label: '打开看看', onSelect: () => window.open(url, '_blank', 'noopener') });
  if (canWrite && live && !featured) menu.push({ id: 'home', label: '放到公开首页', onSelect: () => onFeature(share, true) });
  if (canWrite && featured) menu.push({ id: 'unhome', label: '从公开首页撤下', onSelect: () => onFeature(share, false) });
  // 只有收回过的才能拿掉：过期的那份还留在仓库里，要先收回，把文件删掉。
  if (canWrite && state === 'revoked') menu.push({ id: 'forget', label: '从列表里拿掉', onSelect: () => onForget(share) });

  return (
    <Postcard
      as="li"
      id={share.id}
      className={m.card}
      aria-label={share.title || '一封时空情书'}
      tilt={live ? undefined : false}
      photo={
        cover ? (
          <PostcardImage photo={storyPhotoOf(cover)} width={cover.width} height={cover.height} alt="" />
        ) : undefined
      }
      postmark={
        <Postmark date={fuzzyDateFromParts(sent.year, sent.month, sent.day)} label="寄出" size={52} decorative dimmed={!live} />
      }
    >
      <div className={m.cardText} data-fresh={fresh || undefined}>
        <h3 className={m.cardTitle}>{share.title || '一封时空情书'}</h3>
        <p className={m.scope}>{scope}</p>
        <p className={m.privacy}>{privacySummary(share.options)}</p>
        {featured && <p className={m.tag}>在公开首页</p>}
        <p className={live ? m.status : m.statusPast}>{statusText(share, state, fresh, !!github)}</p>
        {(live || canRevoke || menu.length > 0) && (
          <div className={m.cardActions}>
            {live && (
              <Button ref={copyRef} iconStart={<Copy size={16} />} onClick={() => onCopy(url)}>
                复制链接
              </Button>
            )}
            {canRevoke && (
              <Button variant="ghost" onClick={() => onRevoke(share)}>
                收回
              </Button>
            )}
            {menu.length > 0 && <OverflowMenu items={menu} label={`「${share.title || '一封时空情书'}」的更多操作`} />}
          </div>
        )}
      </div>
    </Postcard>
  );
}

export function Shares() {
  const { index, me, mutate, canWrite, commitFiles, setFeatured, syncNow, github, publicConfig } = useAtlas();
  const toast = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const { copy, dialog } = useCopyLink();
  const [revoking, setRevoking] = useState<Share>();
  const [featuring, setFeaturing] = useState<Share>();
  const [busy, setBusy] = useState(false);
  const [fresh] = useState(() => (location.state as SentState | null)?.sent);

  // 刚寄出的那张只在这一次进来时标出来；返回、刷新都不再标。
  useEffect(() => {
    if (location.state) navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, navigate]);

  const now = nowIso();
  const featured = new Set((publicConfig?.featured ?? []).map((f) => f.id));
  const all = Object.values(index.shares).sort((a, b) => compareIso(b.createdAt, a.createdAt));
  const states = new Map(all.map((s) => [s.id, shareState(s, now)]));
  const live = all.filter((s) => states.get(s.id) === 'active' || states.get(s.id) === 'unbuilt');
  const past = all.filter((s) => !live.includes(s));

  async function revoke() {
    if (!revoking) return;
    const target = revoking;
    setBusy(true);
    try {
      const files = await listShareFiles(target.id);
      if (files.length) await commitFiles(files.map((path) => ({ area: 'shares', path, data: null })));
      if (target.audience === 'home' || featured.has(target.id)) await setFeatured(target.id);
      mutate((d) => revokeShare(d, target.id, me));
      await syncNow();
      setRevoking(undefined);
      toast.success(github ? '这封信收回了。网站重新发布以后链接就打不开了，一般要几分钟。' : '这封信收回了，链接打不开了。');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function feature(share: Share, on: boolean) {
    setBusy(true);
    try {
      if (on) await setFeatured(share.id, { id: share.id, key: share.key, title: share.title });
      else await setFeatured(share.id);
      // 等首页改完再取最新的记录：这期间同步进来的改动（比如另一个人收回了它）不能被盖掉。
      const latest = useAppStore.getState().index?.shares[share.id];
      if (latest && !latest.revokedAt) {
        mutate((d) => {
          upsertShare(d, { ...latest, audience: on ? 'home' : 'link' }, me);
        });
        await syncNow();
      }
      setFeaturing(undefined);
      // 陈列时钥匙就写在公开的首页配置里：看过首页的人都可能存下了链接，撤下只是不再摆出来。
      if (!on) {
        toast.show('从公开首页撤下了。看过首页或拿到链接的人还能打开，要让链接打不开，就收回它。', {
          action: {
            label: '收回它',
            onClick: () => setRevoking(useAppStore.getState().index?.shares[share.id] ?? share),
          },
        });
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function forget(share: Share) {
    mutate((d) => deleteShare(d, share.id, me));
  }

  const card = (share: Share) => (
    <ShareCard
      key={share.id}
      share={share}
      state={states.get(share.id)!}
      featured={featured.has(share.id)}
      fresh={share.id === fresh}
      onCopy={copy}
      onFeature={(s, on) => (on ? setFeaturing(s) : void feature(s, false))}
      onRevoke={setRevoking}
      onForget={forget}
    />
  );

  return (
    <div className={m.page}>
      <PageTitle>分享</PageTitle>
      {!all.length ? (
        <EmptyState
          size="page"
          illustration="postcards"
          title="还没有寄出过分享"
          action={
            canWrite ? (
              <Button variant="primary" href="#/shares/new">
                分享一段回忆
              </Button>
            ) : (
              <Button href="#/settings">去设置里连上仓库</Button>
            )
          }
        >
          挑几段回忆，做成一封只给朋友看的信。拿到链接的人不用口令就能打开。
        </EmptyState>
      ) : (
        <>
          <div className={m.intro}>
            <p>每一封都是单独加密的副本，只带你们挑的内容。链接最后那一段就是钥匙，只发给想给看的人。</p>
            {canWrite ? (
              <Button variant="primary" href="#/shares/new">
                分享一段回忆
              </Button>
            ) : (
              <p className={m.note}>
                要连上仓库，才能寄出或收回分享。<Link to="/settings">去设置里连上</Link>
              </p>
            )}
            {github && <p className={m.hint}>新的分享和收回，要等网站重新发布以后才生效，一般几分钟。</p>}
            {import.meta.env.DEV && (
              <p className={m.note}>
                {github ? '现在是开发预览，但连着 GitHub：寄出会写进远端仓库。请到正式网站上复制链接。' : '现在是开发预览：链接指向这台电脑，不会发到网上。'}
              </p>
            )}
          </div>
          {live.length > 0 && (
            <section className={m.section} aria-labelledby="shares-live">
              <h2 id="shares-live" className={m.heading}>
                还能打开的
              </h2>
              <ul className={m.cards}>{live.map(card)}</ul>
            </section>
          )}
          {past.length > 0 && (
            <section className={m.section} aria-labelledby="shares-past">
              <h2 id="shares-past" className={m.heading}>
                收回或过期的
              </h2>
              <ul className={m.cards}>{past.map(card)}</ul>
            </section>
          )}
        </>
      )}
      {dialog}
      <ConfirmDialog
        open={!!revoking}
        danger
        busy={busy}
        title="收回这封信？"
        confirmLabel="收回"
        cancelLabel="先不收回"
        description="收回以后，这条链接就打不开了，首页上也不再摆它。你们自己的回忆不受影响。已经被别人存下来的照片和文字收不回来。"
        onConfirm={revoke}
        onCancel={() => setRevoking(undefined)}
      />
      <ConfirmDialog
        open={!!featuring}
        busy={busy}
        title="放到公开首页？"
        confirmLabel="放到首页"
        cancelLabel="先不放"
        description="任何打开网站的人都能看到这封信，不用口令也不用链接。看过首页的人能把链接存下来，以后撤下了他们也还能打开；要让链接打不开，得收回它。"
        onConfirm={() => featuring && void feature(featuring, true)}
        onCancel={() => setFeaturing(undefined)}
      />
    </div>
  );
}
