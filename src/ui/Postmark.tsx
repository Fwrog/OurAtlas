import { memo, useId } from 'react';
import type { ReactNode } from 'react';
import { formatFuzzyDate, isValidFuzzyDate } from '@/model/fuzzyDate';
import { MOMENT_LABEL_MAX } from '@/model/ops';
import type { FuzzyDate, Season } from '@/model/types';
import { cx } from './cx';
import styles from './Postmark.module.css';

export type PostmarkVariant = 'visit' | 'wish' | 'draft' | 'mentioned' | 'commemorative';

export interface PostmarkProps {
  /** 这枚戳的时间。缺省 = 时间待补（很淡的环，中央留空）。 */
  date?: FuzzyDate;
  /**
   * visit / draft：地点称呼。尺寸够大（≥ 84px）时沿环排字；小尺寸只进入读屏说明。
   * commemorative：纪念名称（如「在一起」），印在上弧。库里的名字最多 8 个字（MOMENT_LABEL_MAX），
   * 7–8 个字时缩小字号把整句印全，不截成半句。
   */
  label?: string;
  /** 直径（像素），默认 56。小于 28 只画环；28–43 只印年份；44 起印年份与日期；84 起可以沿环排字。 */
  size?: number;
  /**
   * visit = 一次到访（默认）；wish = 还没盖下去的戳位；draft = 正在放置的位置（虚线缓缓转动）；
   * mentioned = 讲到了但还没去过的地方（铅笔色的静止虚线，不转，免得和正在放置混在一起）；
   * commemorative = 纪念戳（重要时刻）：同一枚邮戳外加一圈波纹带，戳印完整度仍按时间精度。
   * 纪念戳的外圈占去一部分直径，建议用普通戳 1.25 倍的尺寸（卡片上 72，地图上 38）。
   */
  variant?: PostmarkVariant;
  /** 这个地方有几段回忆；大于 1 时画成叠在一起的几枚戳并标出数量。 */
  count?: number;
  /** 当前筛选之外：变淡。 */
  dimmed?: boolean;
  /** 选中：外面多一圈墨线，戳面垫上卡纸白。 */
  selected?: boolean;
  /** 纯装饰：旁边已经有文字说明（例如邮票按钮自己有 aria-label），读屏软件跳过它。 */
  decorative?: boolean;
  className?: string;
  /** 自定义说明：替换默认的读屏说明，并作为鼠标悬停提示。 */
  title?: string;
}

/** 戳印的完整程度：到日或更细 / 只到月 / 只到年 / 时间待补。 */
export type PostmarkPrecision = 'day' | 'month' | 'year' | 'unknown';
type Tier = 'micro' | 'tiny' | 'small' | 'full';

const VALUE_RE = /^(\d{4})(?:-(\d{2})(?:-(\d{2})(?:T(\d{2}):(\d{2}))?)?)?$/;
const SEASON_SHORT: Record<Season, string> = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' };

interface Parts {
  year: string;
  month?: number;
  day?: number;
  time?: string;
}

function partsOf(date: FuzzyDate | undefined): Parts | null {
  if (!date || !isValidFuzzyDate(date)) return null;
  const m = VALUE_RE.exec(date.value);
  if (!m || m[1] === undefined) return null;
  const parts: Parts = { year: m[1] };
  if (m[2] !== undefined) parts.month = Number(m[2]);
  if (m[3] !== undefined) parts.day = Number(m[3]);
  if (m[4] !== undefined && m[5] !== undefined) parts.time = `${m[4]}:${m[5]}`;
  return parts;
}

/** FNV-1a：把字符串变成一个稳定的 32 位数，用来决定歪斜角度与墨迹缺口的位置。 */
export function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * 「大约」的戳印歪多少度：由日期字符串决定，同一个日期永远是同一个角度。
 * 结果在 ±5° 到 ±10° 之间。
 */
export function postmarkTilt(value: string): number {
  const h = hashString(value);
  const magnitude = 5 + (h % 501) / 100;
  const sign = (h >>> 11) & 1 ? 1 : -1;
  return Math.round(sign * magnitude * 10) / 10;
}

/**
 * 邮戳压在照片角上时转多少度（±12° 以内，由 id 决定）。给 StoryCard、StampMarker 这类排版用，
 * 不影响戳面本身的「大约」歪斜。
 */
export function postmarkPlacementTilt(seed: string): number {
  const h = hashString(`pm:${seed}`);
  return Math.round(((h % 2401) / 100 - 12) * 10) / 10;
}

function tierOf(size: number): Tier {
  if (size < 28) return 'micro';
  if (size < 44) return 'tiny';
  if (size < 84) return 'small';
  return 'full';
}

/** 各档尺寸下环的半径与线宽（画布 100×100）。尺寸越小线越粗，缩小后才看得清。 */
const RING: Record<Tier, { outerR: number; outerW: number; innerR: number; innerW: number }> = {
  micro: { outerR: 45.5, outerW: 7, innerR: 33.5, innerW: 3.6 },
  tiny: { outerR: 46.5, outerW: 5.4, innerR: 37.5, innerW: 2.4 },
  small: { outerR: 47.6, outerW: 3.6, innerR: 41.2, innerW: 1.5 },
  full: { outerR: 48.2, outerW: 2.6, innerR: 43, innerW: 1.1 },
};
/** 沿环排字时，内环收到里面，让出一圈放字。 */
const BAND_INNER_R = 30.5;
const BAND_TOP_R = 34.6;
const BAND_BOTTOM_R = 43.4;
/** 断续的环（只到年）：长短不一，像墨没有吃满，而不是规则的虚线。 */
const BROKEN_DASH = '46 9 31 6 58 11 24 7 39 8 20 13';

/** 纪念戳的波纹带：半径 54、12 个波峰、振幅 2.5。画布向外扩 8，整枚戳仍然落在 size 之内。 */
const WAVE_PAD = 8;
const WAVE_VIEWBOX = `${-WAVE_PAD} ${-WAVE_PAD} ${100 + WAVE_PAD * 2} ${100 + WAVE_PAD * 2}`;
const WAVE_SCALE = 100 / (100 + WAVE_PAD * 2);
const WAVE_PATH = (() => {
  const steps = 144;
  let d = '';
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const r = 54 + 2.5 * Math.cos(12 * t);
    const x = Math.round((50 + r * Math.sin(t)) * 100) / 100;
    const y = Math.round((50 - r * Math.cos(t)) * 100) / 100;
    d += `${i === 0 ? 'M' : 'L'}${x} ${y}`;
  }
  return `${d}Z`;
})();
/** 波纹带的底：波纹外缘减去戳面，只填两者之间的一圈。 */
function waveBandPath(innerR: number): string {
  return `${WAVE_PATH}M${50 - innerR} 50a${innerR} ${innerR} 0 1 0 ${innerR * 2} 0a${innerR} ${innerR} 0 1 0 ${-innerR * 2} 0Z`;
}

interface TextSpec {
  part: 'year' | 'date' | 'time' | 'season';
  text: string;
  y: number;
  size: number;
  hand?: boolean;
  spacing?: number;
}

/** 中央的字。baseline 的位置按数字的字高（约 0.72em）手工居中，不依赖各浏览器的 dominant-baseline。 */
function centerTexts(
  tier: Tier,
  precision: PostmarkPrecision,
  p: Parts | null,
  season: Season | undefined,
  band: boolean,
  size: number,
): TextSpec[] {
  if (!p || precision === 'unknown' || tier === 'micro') return [];

  if (tier === 'tiny') {
    // 只放得下一行：印年份。34px 以上印四位，再小印后两位。
    return size >= 34
      ? [{ part: 'year', text: p.year, y: 59, size: 25, spacing: -0.4 }]
      : [{ part: 'year', text: p.year.slice(2), y: 63, size: 36 }];
  }

  if (precision === 'year') {
    if (band) {
      return season
        ? [
            { part: 'year', text: p.year, y: 54.5, size: 19 },
            { part: 'season', text: SEASON_SHORT[season], y: 68.5, size: 11.5, hand: true },
          ]
        : [{ part: 'year', text: p.year, y: 57.2, size: 20 }];
    }
    return season
      ? [
          { part: 'year', text: p.year, y: 55.5, size: 26 },
          { part: 'season', text: SEASON_SHORT[season], y: 75, size: 16, hand: true },
        ]
      : [{ part: 'year', text: p.year, y: 60, size: 28 }];
  }

  const main = precision === 'month' ? `${p.month}月` : `${p.month}.${p.day}`;
  const long = main.length >= 5;
  const showTime = tier === 'full' && p.time !== undefined;

  if (band) {
    // 年份在下弧，中央只有日期（和时刻）。
    const mainSize = long ? 18.5 : 22;
    return showTime && p.time
      ? [
          { part: 'date', text: main, y: 55, size: mainSize },
          { part: 'time', text: p.time, y: 68.5, size: 10.5, spacing: 0.4 },
        ]
      : [{ part: 'date', text: main, y: 50 + mainSize * 0.36, size: mainSize }];
  }

  if (showTime && p.time) {
    return [
      { part: 'year', text: p.year, y: 33.5, size: 13.5, spacing: 1 },
      { part: 'date', text: main, y: 57.5, size: long ? 22 : 25 },
      { part: 'time', text: p.time, y: 73.5, size: 13, spacing: 0.4 },
    ];
  }
  return [
    { part: 'year', text: p.year, y: 38, size: 15.5, spacing: 1 },
    { part: 'date', text: main, y: 64, size: long ? 23 : 27 },
  ];
}

const graphemes =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('zh', { granularity: 'grapheme' }) : null;

/** 按人眼看到的字切分（与 model/ops 的 charCount 一致），表情不会被切成两半。 */
function charsOf(text: string): string[] {
  return graphemes ? Array.from(graphemes.segment(text), (s) => s.segment) : Array.from(text);
}

function clipLabel(label: string, max: number): string {
  const chars = charsOf(label.trim());
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : chars.join('');
}

/** 纪念名称的字号：6 个字以内用 12；更长时缩小，整句占的弧长与 7 个字相当，不压到中间的日期。 */
function momentLabelSize(label: string): number {
  const n = charsOf(label).length;
  return n > 6 ? Math.round((90 / n - 1.2) * 10) / 10 : 12;
}

/** 墨迹上的几处小缺口：位置由日期决定，不随机。只在看得清的尺寸上出现。 */
function inkGaps(seed: number, outerR: number): { cx: number; cy: number; r: number }[] {
  const gaps: { cx: number; cy: number; r: number }[] = [];
  let s = seed || 1;
  const next = () => {
    // xorshift32
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 0xffffffff;
  };
  for (let i = 0; i < 4; i++) {
    const angle = next() * Math.PI * 2;
    const radius = outerR + (next() - 0.5) * 3;
    gaps.push({
      cx: 50 + Math.cos(angle) * radius,
      cy: 50 + Math.sin(angle) * radius,
      r: 1.1 + next() * 1.5,
    });
  }
  for (let i = 0; i < 2; i++) {
    const angle = next() * Math.PI * 2;
    const radius = 8 + next() * 16;
    gaps.push({ cx: 50 + Math.cos(angle) * radius, cy: 50 + Math.sin(angle) * radius, r: 0.7 + next() * 0.7 });
  }
  return gaps.map((g) => ({
    cx: Math.round(g.cx * 10) / 10,
    cy: Math.round(g.cy * 10) / 10,
    r: Math.round(g.r * 10) / 10,
  }));
}

function describe(variant: PostmarkVariant, date: FuzzyDate | undefined, label: string | undefined, count: number): string {
  const name = label?.trim();
  if (variant === 'draft') return name ? `正在放置：${name}` : '正在放置的位置';
  if (variant === 'mentioned') return name ? `讲到的地方：${name}` : '讲到的地方';
  if (variant === 'wish') return name ? `心愿：${name}` : '心愿';
  if (variant === 'commemorative') {
    return name ? `重要时刻：${name}，${formatFuzzyDate(date)}` : `重要时刻，${formatFuzzyDate(date)}`;
  }
  const pieces: string[] = [];
  if (name) pieces.push(name);
  pieces.push(formatFuzzyDate(date));
  if (count > 1) pieces.push(`${count} 段回忆`);
  return pieces.join('，');
}

/**
 * 邮戳：全站唯一被强调的视觉元素。一次到访是一枚戳，记得越清楚，戳印越完整 ——
 * 到日：完整的双环；只到月：单环；只到年：断续的环；时间待补：很淡的环、中央留空。
 * 「大约」的戳略微歪斜、换成浅一号的墨；心愿是空心虚线圆；多次到访是叠在一起的几枚戳；
 * 重要时刻是纪念戳（外加一圈波纹带，上弧印名称）。
 *
 * 可以用 CSS 变量调整：--postmark-ink（墨色）、--postmark-approx-ink（「大约」的墨色）、
 * --postmark-fill（戳面底色，默认透明；压在街道底图上时可以设成卡纸白）。
 */
export const Postmark = memo(function Postmark({
  date,
  label,
  size = 56,
  variant = 'visit',
  count = 1,
  dimmed = false,
  selected = false,
  decorative = false,
  className,
  title,
}: PostmarkProps) {
  const rawId = useId();
  const uid = `pm${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const commemorative = variant === 'commemorative';
  // 只标出位置的草稿戳：正在放置的、讲到但还没去过的。
  const sketch = variant === 'draft' || variant === 'mentioned';
  const stamped = variant === 'visit' || commemorative;
  // 纪念戳的画布更大，中间那枚戳实际只占 size 的 86%，按实际大小决定印什么。
  const faceSize = commemorative ? size * WAVE_SCALE : size;
  const tier = tierOf(faceSize);
  const parts = stamped ? partsOf(date) : null;
  const precision: PostmarkPrecision = !parts
    ? 'unknown'
    : parts.day !== undefined
      ? 'day'
      : parts.month !== undefined
        ? 'month'
        : 'year';
  const approx = stamped && !!parts && !!date?.approx;
  const season = precision === 'year' ? date?.season : undefined;
  const stacked = !commemorative && Number.isFinite(count) && count > 1;
  const total = stacked ? Math.floor(count) : 1;

  const ring = RING[tier];
  const trimmed = label?.trim();
  const arcLabel = commemorative
    ? faceSize >= 56 && trimmed
      ? clipLabel(trimmed, MOMENT_LABEL_MAX)
      : undefined
    : tier === 'full' && !sketch && trimmed
      ? clipLabel(trimmed, 8)
      : undefined;
  const band = arcLabel !== undefined;
  const seed = hashString(`${date?.value ?? ''}|${label ?? ''}`);
  const tilt = approx && date ? postmarkTilt(date.value) : 0;
  const texts = centerTexts(tier, precision, parts, season, band, faceSize);
  const textured = stamped && precision !== 'unknown' && faceSize >= 56;
  const gaps = textured ? inkGaps(seed, ring.outerR) : [];
  const labelSize = commemorative && arcLabel ? momentLabelSize(arcLabel) : 10.5;
  const yearArcSize = commemorative ? 11 : 10;

  const ariaLabel = title ?? describe(variant, date, label, total);

  let body: ReactNode;
  if (sketch) {
    body = (
      <>
        <circle
          data-ring="outer"
          className={cx(styles.ring, variant === 'draft' && styles.draftRing)}
          cx="50"
          cy="50"
          r={ring.outerR - 1}
          strokeWidth={Math.max(ring.outerW, 3.2)}
          strokeDasharray={`${ring.outerW * 2.2} ${ring.outerW * 2}`}
        />
        <circle className={styles.solid} cx="50" cy="50" r={tier === 'micro' ? 9 : 5.5} />
      </>
    );
  } else if (variant === 'wish') {
    body = (
      <circle
        data-ring="outer"
        className={styles.ring}
        cx="50"
        cy="50"
        r={ring.outerR - 0.5}
        strokeWidth={ring.outerW}
        strokeDasharray={`${Math.round(ring.outerW * 18) / 10} ${Math.round(ring.outerW * 17) / 10}`}
        strokeLinecap="round"
      />
    );
  } else {
    body = (
      <>
        <circle
          data-ring="outer"
          className={styles.ring}
          cx="50"
          cy="50"
          r={ring.outerR}
          strokeWidth={precision === 'unknown' ? Math.max(ring.outerW * 0.7, 1.8) : ring.outerW}
          strokeDasharray={precision === 'year' ? BROKEN_DASH : undefined}
          strokeDashoffset={precision === 'year' ? seed % 97 : undefined}
        />
        {precision === 'day' && (
          <circle
            data-ring="inner"
            className={styles.ring}
            cx="50"
            cy="50"
            r={band ? BAND_INNER_R : ring.innerR}
            strokeWidth={ring.innerW}
          />
        )}
      </>
    );
  }

  return (
    <svg
      className={cx(
        styles.postmark,
        styles[variant],
        precision === 'unknown' && stamped && styles.unknown,
        dimmed && styles.dimmed,
        selected && styles.selected,
        className,
      )}
      width={size}
      height={size}
      viewBox={commemorative ? WAVE_VIEWBOX : '0 0 100 100'}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : ariaLabel}
      aria-hidden={decorative ? true : undefined}
      data-variant={variant}
      data-precision={stamped ? precision : undefined}
      data-approx={approx ? 'true' : undefined}
      data-tier={tier}
      data-count={stacked ? total : undefined}
      data-selected={selected ? 'true' : undefined}
      data-dimmed={dimmed ? 'true' : undefined}
      focusable="false"
    >
      {title !== undefined && !decorative && <title>{title}</title>}
      {(band || stacked || textured) && (
        <defs>
          {band && (
            <>
              <path id={`${uid}-top`} d={`M ${50 - BAND_TOP_R} 50 A ${BAND_TOP_R} ${BAND_TOP_R} 0 0 1 ${50 + BAND_TOP_R} 50`} />
              <path
                id={`${uid}-bottom`}
                d={`M ${50 - BAND_BOTTOM_R} 50 A ${BAND_BOTTOM_R} ${BAND_BOTTOM_R} 0 0 0 ${50 + BAND_BOTTOM_R} 50`}
              />
            </>
          )}
          {stacked && (
            // 后面几枚戳只露出没被最上面这枚盖住的部分。
            <mask id={`${uid}-behind`} maskUnits="userSpaceOnUse" x="-20" y="-20" width="140" height="140">
              <rect x="-20" y="-20" width="140" height="140" fill="#fff" />
              <circle cx="50" cy="50" r={ring.outerR + ring.outerW / 2 + 2} fill="#000" />
            </mask>
          )}
          {textured && (
            <mask id={`${uid}-ink`} maskUnits="userSpaceOnUse" x="-10" y="-10" width="120" height="120">
              <rect x="-10" y="-10" width="120" height="120" fill="#fff" />
              {gaps.map((g, i) => (
                <circle key={i} cx={g.cx} cy={g.cy} r={g.r} fill="#000" />
              ))}
            </mask>
          )}
        </defs>
      )}

      {selected && <circle className={styles.halo} cx="50" cy="50" r={commemorative ? 59.5 : 55.5} />}
      {commemorative && (
        <g className={cx(styles.wave, approx && styles.approx)} data-part="wave">
          <path className={styles.waveBand} d={waveBandPath(ring.outerR)} fillRule="evenodd" />
          <path className={styles.waveLine} d={WAVE_PATH} />
        </g>
      )}
      <circle className={styles.face} cx="50" cy="50" r={ring.outerR} />

      {stacked && (
        <g className={styles.behind} mask={`url(#${uid}-behind)`} data-stack={Math.min(total - 1, 2)}>
          {total > 2 && (
            <circle className={styles.ring} cx="42.5" cy="56" r={ring.outerR} strokeWidth={ring.outerW * 0.85} opacity="0.55" />
          )}
          <circle className={styles.ring} cx="57.5" cy="44.5" r={ring.outerR} strokeWidth={ring.outerW * 0.85} />
        </g>
      )}

      <g
        className={cx(styles.ink, approx && styles.approx)}
        transform={tilt !== 0 ? `rotate(${tilt} 50 50)` : undefined}
        data-tilt={tilt !== 0 ? tilt : undefined}
        mask={textured ? `url(#${uid}-ink)` : undefined}
      >
        {body}
        {band && arcLabel !== undefined && (
          <text className={cx(styles.text, styles.hand)} data-part="label" fontSize={labelSize} letterSpacing="1.2">
            <textPath href={`#${uid}-top`} startOffset="50%" textAnchor="middle">
              {arcLabel}
            </textPath>
          </text>
        )}
        {band && parts && (precision === 'day' || precision === 'month') && (
          <text className={styles.text} data-part="year" fontSize={yearArcSize} letterSpacing="2.6">
            <textPath href={`#${uid}-bottom`} startOffset="50%" textAnchor="middle">
              {parts.year}
            </textPath>
          </text>
        )}
        {texts.map((t) => (
          <text
            key={t.part}
            className={cx(styles.text, t.hand && styles.hand)}
            data-part={t.part}
            x="50"
            y={t.y}
            fontSize={t.size}
            letterSpacing={t.spacing}
            textAnchor="middle"
          >
            {t.text}
          </text>
        ))}
      </g>

      {stacked && tier !== 'micro' && (
        <g className={styles.badge} data-part="count">
          <circle cx="85" cy="15" r={tier === 'tiny' ? 17 : tier === 'small' ? 14 : 11} />
          <text
            x="85"
            y={15 + (tier === 'tiny' ? 7.4 : tier === 'small' ? 5.8 : 4.4)}
            fontSize={(tier === 'tiny' ? 21 : tier === 'small' ? 16.5 : 12.5) * (total > 99 ? 0.72 : total > 9 ? 0.86 : 1)}
            textAnchor="middle"
          >
            {total > 99 ? '99+' : total}
          </text>
        </g>
      )}
    </svg>
  );
});
