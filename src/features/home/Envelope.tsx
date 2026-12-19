import { useId } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { Wordmark } from '@/ui/Wordmark';
import { cx } from '@/ui/cx';
import s from './Envelope.module.css';

/** 右上角的插画邮票：卡纸白齿孔边，酒红与低饱和蓝两色。 */
export function IllustratedStamp({ className }: { className?: string }) {
  return (
    <svg className={cx(s.stamp, className)} viewBox="0 0 100 124" aria-hidden="true" focusable="false">
      <rect x="3" y="3" width="94" height="118" fill="var(--card)" stroke="var(--card)" strokeWidth="6" strokeDasharray="4 4" />
      <rect x="7" y="7" width="86" height="110" fill="var(--sea)" />
      <circle cx="50" cy="46" r="23" fill="var(--card)" />
      <path fill="var(--wine)" d="M50 57c-2-3-15-10-12-17q4-8 12 0 9-9 13 0c3 7-10 14-13 17Z" />
      <path fill="var(--blue-line)" d="M7 62l13-11 27 23 18-17 28 12v28H7Z" />
      <path fill="var(--blue)" d="M7 72l16-10 29 19 20-13 21 9v24H7Z" />
      <path fill="var(--card)" opacity=".85" d="M7 86l24-8 13 7 14-2 35 9v8H7Z" />
      <path fill="none" stroke="var(--wine)" strokeWidth="1.4" d="M12 12h76v100H12z" opacity=".5" />
    </svg>
  );
}

/**
 * 盖在邮票左下角的邮戳。首页载入后它会自己盖下来（全站唯一的自动动画），其他地方静止。
 * since 是公开的「在一起的日子」（YYYY-MM-DD），没有就印一只小信封。
 */
export function Imprint({ since, className }: { since?: string; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  return (
    <svg className={cx(s.imprint, className)} viewBox="0 0 176 120" aria-hidden="true" focusable="false">
      <g stroke="currentColor" fill="none">
        <path d="M3 41q17 11 35 2t35-1M1 51q17 11 35 2t35-1M0 61q17 11 35 2t35-1M2 71q17 11 35 2t35-1" strokeWidth="2.2" />
        <circle cx="122" cy="60" r="51" strokeWidth="3" strokeDasharray="44 1 105 2 135 1 25 2" />
        <circle cx="122" cy="60" r="46" strokeWidth="1.2" />
        <path id={`${id}-top`} d="M85 60a37 37 0 0 1 74 0" />
        <path id={`${id}-bottom`} d="M81 60a41 41 0 0 0 82 0" />
        <path d="M78 46h88M78 74h88" strokeWidth="1.6" />
      </g>
      <g fill="currentColor" textAnchor="middle" style={{ fontFamily: 'var(--font-hand)' }} fontWeight="700">
        <text fontSize="12" letterSpacing="2">
          <textPath href={`#${id}-top`} startOffset="50%">OurAtlas</textPath>
        </text>
        <text fontSize="13" letterSpacing="3">
          <textPath href={`#${id}-bottom`} startOffset="50%">时空情书</textPath>
        </text>
        {since ? (
          <text x="122" y="65" fontSize="14" style={{ fontFamily: 'var(--font-ui)' }} fontWeight="600">
            {since.replaceAll('-', '.')}
          </text>
        ) : (
          <path d="M108 53h28v16h-28zM108 53l14 9 14-9" fill="none" stroke="currentColor" strokeWidth="1.6" />
        )}
      </g>
    </svg>
  );
}

/** 信封下沿的海岸线：雾蓝细线，35% 透明。 */
export function Coast({ className }: { className?: string }) {
  return (
    <svg className={cx(s.coast, className)} viewBox="0 0 900 120" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeLinecap="round">
        <path d="M0 58c40-22 70-26 104-12s58 26 98 14 66-30 112-20 68 32 118 26 64-26 110-24 70 22 116 18 74-30 128-24 82 18 114 10" strokeWidth="2" />
        <path d="M0 80c28-6 52-4 74 2s50 8 80 0 60-10 90-2" strokeWidth="1.2" />
        <path d="M300 86c30-8 62-8 94 0s58 6 88-2" strokeWidth="1.2" />
        <path d="M560 84c34-8 70-6 104 2s64 6 96-4 80-8 140 2" strokeWidth="1.2" />
        <path d="M40 104h70m30 0h120m40 0h60m60 0h140m40 0h90m30 0h120" strokeWidth="1" strokeDasharray="1 0" />
      </g>
    </svg>
  );
}

export type EnvelopeStage = 'idle' | 'opening' | 'leaving';

export interface EnvelopeProps {
  /** 收件人那一行，例如「小 A 和 小 B」。 */
  addressee: string;
  tagline: string;
  since?: string;
  stage: EnvelopeStage;
  /** 点在信封纸面上（主按钮自己处理自己的点击）。拆信进行中的「点一下跳过」由页面在 window 上接住。 */
  onOpen: () => void;
  /** 信封里的主按钮（由页面给出：文字和是否 loading）。 */
  action: ReactNode;
}

/**
 * 航空信封：正面是寄件人、邮票、邮戳、收件人和主按钮；背面（拆信时才翻过来）是衬里、
 * 信纸和封舌。点信封任何地方都能拆，键盘用信封里的按钮（Enter/空格）。
 */
export function Envelope({ addressee, tagline, since, stage, onOpen, action }: EnvelopeProps) {
  const titleId = useId();
  const busy = stage !== 'idle';

  function click(event: MouseEvent) {
    if (!busy && !(event.target as HTMLElement).closest('a,button')) onOpen();
  }

  return (
    // 鼠标点纸面只是给主按钮放大的命中区，键盘和读屏走信封里的按钮。
    <div className={s.scene} data-stage={stage} onClick={click}>
      <div className={s.body}>
        <article className={s.front} aria-labelledby={titleId} inert={busy || undefined}>
          <div className={s.sender}>
            <Wordmark size={26} withTagline className={s.wordmark} />
          </div>
          <div className={s.corner}>
            <IllustratedStamp />
            <Imprint since={since} className={s.cancel} />
          </div>
          <div className={s.message}>
            <h1 id={titleId}>致{addressee}</h1>
            <p>{tagline}</p>
            {action}
          </div>
          <Coast />
        </article>
        <div className={s.back} aria-hidden="true">
          <div className={s.lining} />
          <div className={s.letter}>
            <span className={s.letterTo}>致{addressee}：</span>
            <span className={s.ruled} />
          </div>
          <div className={s.pocket} />
          <div className={s.flap}>
            <span className={s.flapOut} />
            <span className={s.flapIn} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** 已经拆开的信封：垫在口令信纸下面，只露出下半截和航空条纹。纯装饰。 */
export function OpenedEnvelope({ className }: { className?: string }) {
  return (
    <div className={cx(s.opened, className)} aria-hidden="true">
      <span className={s.openedLining} />
      <span className={s.openedPocket} />
    </div>
  );
}
