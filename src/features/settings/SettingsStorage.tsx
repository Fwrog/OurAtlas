/**
 * 「保存到哪里」「这台设备」「取回全部」三张信纸：同步状态和仓库、本机记住了谁、整本导出。
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAtlas } from '@/app/atlas';
import { Repository } from '@/features/access/Access';
import { localToday } from '@/model/stories';
import { syncLabel } from '@/state/types';
import { Button, ConfirmDialog, LetterSheet, Switch, useToast } from '@/ui';
import { archiveFileName, formatSize, usageNote } from './settingsText';
import s from './Settings.module.css';

/** 「今天 14:03」「12 月 3 日 09:10」「2025 年 12 月 3 日 09:10」。只用来说「上次收好是什么时候」。 */
export function formatSyncedAt(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const today = localToday();
  const clock = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  const [y, m, d] = [at.getFullYear(), at.getMonth() + 1, at.getDate()];
  if (y === today.year && m === today.month && d === today.day) return `今天 ${clock}`;
  return y === today.year ? `${m} 月 ${d} 日 ${clock}` : `${y} 年 ${m} 月 ${d} 日 ${clock}`;
}

function syncDetail(sync: ReturnType<typeof useAtlas>['sync']): string {
  switch (sync.status) {
    case 'error':
      return sync.error ? `${sync.error} 稍后会自动再试，也可以现在重试。` : '稍后会自动再试，也可以现在重试。';
    case 'dirty':
      return sync.pending > 0 ? `还有 ${sync.pending} 个文件只在这台设备上，等着寄往仓库。` : '改动还在这台设备上，等着寄往仓库。';
    case 'syncing':
      return '正在把改动寄往仓库，先别关掉页面。';
    case 'readonly':
      return '这台设备没连上可以写入的仓库：能看，改动先留在这台设备上，连上仓库以后一起寄出去。';
    default:
      return sync.lastSyncedAt ? `都收进仓库了，上次是${formatSyncedAt(sync.lastSyncedAt)}。` : '都收进仓库了。';
  }
}

type Usage = { state: 'idle' } | { state: 'loading' } | { state: 'done'; bytes: number; files: number } | { state: 'none' } | { state: 'error'; message: string };

export function StorageLetter() {
  const { sync, syncNow, canWrite, storageUsage } = useAtlas();
  const toast = useToast();
  const [usage, setUsage] = useState<Usage>({ state: 'idle' });

  async function measure() {
    setUsage({ state: 'loading' });
    try {
      const result = await storageUsage();
      setUsage(result ? { state: 'done', ...result } : { state: 'none' });
    } catch (e) {
      setUsage({ state: 'error', message: (e as Error).message });
    }
  }

  return (
    <LetterSheet as="section" className={s.letter} aria-labelledby="settings-storage">
      <h2 id="settings-storage" className={s.title}>
        保存到哪里
      </h2>
      <div role="status" className={s.group}>
        <p className={s.status} data-tone={sync.status === 'error' ? 'error' : undefined}>
          {syncLabel(sync.status)}
        </p>
        <p className={s.say}>{syncDetail(sync)}</p>
      </div>
      {canWrite && sync.status !== 'readonly' && (
        <div>
          <Button
            loading={sync.status === 'syncing'}
            loadingText="正在同步"
            onClick={() => {
              syncNow().catch((e: Error) => toast.error(`没能同步：${e.message}`));
            }}
          >
            现在同步
          </Button>
        </div>
      )}
      <Repository />
      <div className={s.group}>
        {usage.state === 'done' && (
          <p className={s.say}>
            仓库里的回忆册{formatSize(usage.bytes)}（{usage.files} 个加密文件）。{usageNote(usage.bytes)}
          </p>
        )}
        {usage.state === 'none' && <p className={s.say}>现在连着的地方算不出占用。连上 GitHub 仓库以后再看。</p>}
        {usage.state === 'error' && (
          <p className={s.error} role="alert">
            没能算出占用：{usage.message}
          </p>
        )}
        <div>
          <Button variant="text" size="sm" loading={usage.state === 'loading'} loadingText="正在算" onClick={measure}>
            {usage.state === 'done' ? '再算一次' : '算算占了多少地方'}
          </Button>
        </div>
      </div>
    </LetterSheet>
  );
}

export function DeviceLetter() {
  const { index, me, remembered, lock, forgetDevice, device, setDevice, sync } = useAtlas();
  const navigate = useNavigate();
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const name = index.couple.people[me].name;
  const unsent = sync.status === 'dirty' || sync.status === 'error' || sync.status === 'readonly' ? sync.pending : 0;

  async function forget() {
    setBusy(true);
    try {
      await forgetDevice();
      navigate('/', { replace: true });
    } catch (e) {
      toast.error(`没能清干净：${(e as Error).message} 关掉页面再打开，重新试一次。`);
      setBusy(false);
      setAsking(false);
    }
  }

  return (
    <LetterSheet as="section" className={s.letter} aria-labelledby="settings-device">
      <h2 id="settings-device" className={s.title}>
        这台设备
      </h2>
      <p className={s.say}>
        {remembered ? (
          <>
            这台设备记住了<strong>{name}</strong>，打开网站会直接解开，不用输口令。主动锁上以后要重新输。
          </>
        ) : (
          <>
            这台设备没有记住谁，每次打开都要输口令。现在解开它的是<strong>{name}</strong>。
          </>
        )}
      </p>
      <Switch
        label="导入照片时保留原件"
        description="原件和浏览用的版本一起加密存进仓库，取回时拿到的是原件。关掉能省地方，只影响这台设备之后导入的照片。"
        checked={device.keepOriginal}
        onChange={(keepOriginal) => setDevice({ keepOriginal })}
      />
      <div className={s.row}>
        <Button
          onClick={() => {
            lock();
            navigate('/', { replace: true });
          }}
        >
          锁上回忆册
        </Button>
        <Button variant="text" onClick={() => setAsking(true)}>
          忘掉这台设备
        </Button>
      </div>
      <ConfirmDialog
        open={asking}
        danger
        busy={busy}
        title="忘掉这台设备？"
        description={
          '会清掉这台设备上记住的口令、仓库钥匙、草稿、照片缓存和地图、地名搜索的设置，然后锁上。仓库里已经收好的回忆不受影响，下次输口令就能打开。' +
          (unsent > 0 ? `还有 ${unsent} 个改动只在这台设备上，忘掉以后就找不回来了，先回去点「现在同步」。` : '')
        }
        confirmLabel="忘掉这台设备"
        onCancel={() => setAsking(false)}
        onConfirm={() => void forget()}
      />
    </LetterSheet>
  );
}

export function ExportLetter() {
  const { index, getBlobBytes } = useAtlas();
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    try {
      const { exportArchive } = await import('@/vault/export');
      const archive = await exportArchive(index, getBlobBytes);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(archive);
      link.download = archiveFileName(localToday());
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      setAsking(false);
    } catch (e) {
      toast.error(`没能打包：${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <LetterSheet as="section" className={s.letter} aria-labelledby="settings-export">
      <h2 id="settings-export" className={s.title}>
        取回全部
      </h2>
      <p className={s.say}>
        把整本回忆册打包成一个 ZIP：每张照片和视频（留了原件的是原件），一份按时间排好的「回忆录」，两个人写的话都在里面，还有一份完整的数据文件，地点、时间和坐标都在。不用任何软件也能打开。
      </p>
      <div>
        <Button onClick={() => setAsking(true)}>下载整本回忆册</Button>
      </div>
      <ConfirmDialog
        open={asking}
        busy={busy}
        title="下载没有加密的回忆册？"
        description="ZIP 里有照片、视频、文字、照片里的原始位置和分享密钥，拿到文件的人都能看。存在自己的设备上，别发进群里或公开的网盘链接。照片多的话要等一会儿。"
        confirmLabel="下载 ZIP"
        onCancel={() => setAsking(false)}
        onConfirm={() => void download()}
      />
    </LetterSheet>
  );
}
