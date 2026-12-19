/**
 * /settings 设置：几张白话信纸，从「我们」写起，技术信息收在最后的「高级」里。
 * 只读设备（没连上可以写入的仓库）上，改不了的几项写明原因。
 */
import { PageTitle } from '@/app/chrome';
import { useAtlas } from '@/app/atlas';
import { LetterSheet } from '@/ui';
import { MapLetter } from './SettingsMap';
import { PassphraseLetter } from './SettingsPassphrase';
import { DeviceLetter, ExportLetter, StorageLetter, formatSyncedAt } from './SettingsStorage';
import { PublicLetter, UsLetter } from './SettingsUs';
import s from './Settings.module.css';

function AdvancedLetter() {
  const { index, github, canWrite } = useAtlas();
  return (
    <LetterSheet as="section" className={s.letter} aria-label="高级">
      <details className={s.advanced}>
        <summary>高级</summary>
        <div className={s.group}>
          <dl className={s.facts}>
            <dt>数据格式</dt>
            <dd>schema {index.schema}</dd>
            <dt>修订号</dt>
            <dd>rev {index.rev}（每同步成功一次加一）</dd>
            <dt>最近一次修改</dt>
            <dd>{formatSyncedAt(index.updatedAt) || index.updatedAt}</dd>
            <dt>仓库</dt>
            <dd>{github ? `${github.owner}/${github.repo}（${github.branch} 分支）` : canWrite ? '开发用的本地库' : '没有连上'}</dd>
            <dt>坐标</dt>
            <dd>库里一律存 WGS-84；用国内地图（GCJ-02）时只在显示的那一刻换算。</dd>
          </dl>
          <p className={s.small}>
            加密：每个人的口令各自包着同一把主密钥（PBKDF2-SHA-256 派生，AES-256-GCM 加密）。换口令只是重新包一次主密钥，主密钥和已经加密的文件都不变。
          </p>
          <p className={s.small}>
            分享包放在仓库的 shares 分支。每次发布或撤销都用一个没有历史的新提交整个换掉这个分支，撤销的分享不会留在历史里；过期的分享由每天运行的发布工作流自动删掉。已经打开过链接的人可能存下了内容，这一点没法收回。
          </p>
          <p className={s.small}>底图、地名搜索、保留原件这些偏好只存在这台设备的浏览器里，不进仓库。</p>
        </div>
      </details>
    </LetterSheet>
  );
}

export function Settings() {
  return (
    <div className={s.page}>
      <PageTitle>设置</PageTitle>
      <UsLetter />
      <PublicLetter />
      <StorageLetter />
      <DeviceLetter />
      <MapLetter />
      <PassphraseLetter />
      <ExportLetter />
      <AdvancedLetter />
    </div>
  );
}
