/**
 * 随手记和修改共用的全屏信纸：顶上一条窄栏（左「收起」、中间标题、右边唯一的酒红按钮），
 * 下面一张信纸。整页都可以把照片拖进来、粘贴进来。收好时右上角盖下一枚大邮戳。
 */
import { useState } from 'react';
import type { ClipboardEvent, DragEvent, ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { FuzzyDate } from '@/model/types';
import { Button, Postmark, VisuallyHidden, cx } from '@/ui';
import { mediaFiles } from './useIngest';
import s from './Letter.module.css';

/** 盖戳 480ms，再停一小会儿让人看见，然后翻到这段故事。 */
export const SEAL_MS = 720;

export interface LetterFrameProps {
  title: string;
  titleId: string;
  onClose: () => void;
  /** 右上角唯一的酒红按钮。 */
  action: ReactNode;
  /** 窄栏下面的一句提醒（例如这台设备连不上仓库）。 */
  notice?: ReactNode;
  /** 拖进来、粘贴进来的照片。 */
  onFiles?: (files: File[]) => void;
  children: ReactNode;
}

function hasFiles(e: DragEvent): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes('Files');
}

export function LetterFrame({ title, titleId, onClose, action, notice, onFiles, children }: LetterFrameProps) {
  const [dragging, setDragging] = useState(false);
  return (
    <div
      className={cx(s.page, dragging && s.dragging)}
      onDragOver={(e) => {
        if (!onFiles || !hasFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        if (!onFiles || !hasFiles(e)) return;
        e.preventDefault();
        setDragging(false);
        const files = mediaFiles(e.dataTransfer.files);
        if (files.length) onFiles(files);
      }}
      onPaste={(e: ClipboardEvent) => {
        if (!onFiles) return;
        const files = mediaFiles(e.clipboardData?.files);
        if (!files.length) return;
        e.preventDefault();
        onFiles(files);
      }}
    >
      <header className={s.bar}>
        <Button variant="text" onClick={onClose}>
          收起
        </Button>
        <h1 id={titleId} className={s.heading}>
          {title}
        </h1>
        <div className={s.barAction}>{action}</div>
      </header>
      {notice && <p className={s.notice}>{notice}</p>}
      {/* 外壳的全屏页已经包了一层 <main>，这里不再嵌套第二个。 */}
      <div className={s.main}>{children}</div>
    </div>
  );
}

/** 收好时盖在信纸右上角的大邮戳。 */
export function SealStamp({ date, moment }: { date?: FuzzyDate; moment?: { label: string } }) {
  return (
    <>
      <span className={s.seal} aria-hidden="true">
        <Postmark
          size={96}
          date={date}
          variant={moment ? 'commemorative' : 'visit'}
          label={moment?.label.trim() || undefined}
          decorative
        />
      </span>
      <VisuallyHidden>
        <span role="status">收好了</span>
      </VisuallyHidden>
    </>
  );
}

/** 关掉全屏页：从站内来的就退回去，直接打开的去合理的上一级。 */
export function useLeave(fallback: string): () => void {
  const navigate = useNavigate();
  const location = useLocation();
  return () => {
    if (location.key !== 'default') navigate(-1);
    else navigate(fallback, { replace: true });
  };
}

export interface ResumeNoteProps {
  summary: string;
  onContinue: () => void;
  onRestart: () => void;
}

/** 信纸顶上：上次没写完的还在。 */
export function ResumeNote({ summary, onContinue, onRestart }: ResumeNoteProps) {
  return (
    <div className={s.resume} role="region" aria-label="上次没写完的草稿">
      <p className={s.resumeText}>
        上次没写完的还在<span className={s.resumeSummary}>{summary}</span>
      </p>
      <div className={s.row}>
        <Button variant="secondary" size="sm" onClick={onContinue} data-autofocus>
          接着写
        </Button>
        <Button variant="text" size="sm" onClick={onRestart}>
          重新开始
        </Button>
      </div>
    </div>
  );
}

/** 草稿的一句摘要：开头几个字、几张照片。只在解锁后的这台设备上显示，所以可以带上正文的开头。 */
export function draftSummary(text: string, photos: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const head = flat.length > 18 ? `${[...flat].slice(0, 18).join('')}…` : flat;
  const parts = [head && `「${head}」`, photos ? `${photos} 张照片` : ''].filter(Boolean);
  return parts.length ? `：${parts.join('，')}` : '';
}
