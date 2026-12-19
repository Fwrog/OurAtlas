import type { CSSProperties, ReactNode, Ref } from 'react';
import type { ISODateTime, Person, Voice } from '@/model/types';
import { isReadableInk } from './color';
import { cx } from './cx';
import { TextArea } from './TextArea';
import styles from './Voice.module.css';

/**
 * 一个人的墨色：库里设了 Person.color 且在卡纸白上读得清时用它，否则用默认的两支墨水
 * （--person-a 蓝黑、--person-b 乌贼墨）。两支墨水亮度接近，界面必须同时用署名与段首笔画区分。
 */
export function personInk(person: Pick<Person, 'id' | 'color'>): string {
  return person.color && isReadableInk(person.color) ? person.color : `var(--person-${person.id})`;
}

/** 「写于 2026 年 12 月 18 日」里的日期：记录写下的时间（本地日期），不是事情发生的时间。 */
export function formatWrittenAt(iso: ISODateTime | undefined): string | undefined {
  if (!iso) return undefined;
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return undefined;
  return `${t.getFullYear()} 年 ${t.getMonth() + 1} 月 ${t.getDate()} 日`;
}

function inkStyle(person: Pick<Person, 'id' | 'color'>, style?: CSSProperties): CSSProperties {
  return { ...style, ['--ink-author' as string]: personInk(person) };
}

export interface SignatureProps {
  person: Person;
  /** 写下的时间（Voice.createdAt）。缺省只署名。 */
  writtenAt?: ISODateTime;
  className?: string;
}

/** 段末右对齐的署名：作者墨色的名字，下一行淡墨小字「写于 …」。 */
export function Signature({ person, writtenAt, className }: SignatureProps) {
  const when = formatWrittenAt(writtenAt);
  return (
    <p className={cx(styles.signature, className)} style={inkStyle(person)}>
      <span className={styles.name}>{person.name}</span>
      {when && (
        <time className={styles.when} dateTime={writtenAt}>
          写于 {when}
        </time>
      )}
    </p>
  );
}

export interface PersonBadgeProps {
  person: Person;
  className?: string;
}

/** 一个人的称呼，用这个人的墨色。 */
export function PersonBadge({ person, className }: PersonBadgeProps) {
  return (
    <span className={cx(styles.badge, className)} style={{ color: personInk(person) }}>
      {person.name}
    </span>
  );
}

export interface VoiceBlockProps {
  voice: Voice;
  person: Person;
  /** 是否在段末署名（默认 true）。 */
  signature?: boolean;
  className?: string;
}

/** 一个人写下的一段话：作者的墨色，段首一道 2×16 的竖笔画，段末署名与「写于 …」。 */
export function VoiceBlock({ voice, person, signature = true, className }: VoiceBlockProps) {
  return (
    <blockquote className={cx(styles.voice, className)} style={inkStyle(person)}>
      <p className={styles.text}>{voice.text}</p>
      {signature && <Signature person={person} writtenAt={voice.createdAt} />}
    </blockquote>
  );
}

export interface VoiceEditorProps {
  /** 正在写的人（决定墨色与署名）。 */
  person: Person;
  value: string;
  onChange: (text: string) => void;
  /** 默认「在这里写几句」。 */
  placeholder?: string;
  /** 已经保存过的话传 Voice.createdAt，署名下会写「写于 …」。 */
  writtenAt?: ISODateTime;
  /** 是否在下面署名（默认 true）。 */
  signature?: boolean;
  /** 最少几行（默认 3）。 */
  minRows?: number;
  /** 画信纸横线（默认 true）。 */
  ruled?: boolean;
  autoFocus?: boolean;
  disabled?: boolean;
  onBlur?: () => void;
  /** 默认「{名字}写的话」。 */
  'aria-label'?: string;
  id?: string;
  className?: string;
  ref?: Ref<HTMLTextAreaElement>;
}

/**
 * 在信纸上直接写「我的话」：作者墨色的字与插入光标，信纸横线表示「这里可以写」，随内容长高。
 */
export function VoiceEditor({
  person,
  value,
  onChange,
  placeholder = '在这里写几句',
  writtenAt,
  signature = true,
  minRows = 3,
  ruled = true,
  autoFocus,
  disabled,
  onBlur,
  id,
  className,
  ref,
  ...rest
}: VoiceEditorProps) {
  return (
    <div className={cx(styles.voice, styles.editing, className)} style={inkStyle(person)}>
      <TextArea
        ref={ref}
        id={id}
        variant="letter"
        ruled={ruled}
        value={value}
        minRows={minRows}
        maxRows={40}
        placeholder={placeholder}
        autoFocus={autoFocus}
        disabled={disabled}
        aria-label={rest['aria-label'] ?? `${person.name}写的话`}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
      />
      {signature && <Signature person={person} writtenAt={writtenAt} />}
    </div>
  );
}

export interface VoiceAwaitingProps {
  /** 还没写的那个人。 */
  person: Person;
  /** 自定义一句话；默认「等{名字}来写」。 */
  children?: ReactNode;
  className?: string;
}

/** 对方还没写：两道淡横线和一句「等小 B 来写」。不是警示，只是留着位置。 */
export function VoiceAwaiting({ person, children, className }: VoiceAwaitingProps) {
  return (
    <div className={cx(styles.awaiting, className)} style={inkStyle(person)}>
      <span className={styles.awaitingLines} aria-hidden="true" />
      <p className={styles.awaitingText}>{children ?? `等${person.name}来写`}</p>
    </div>
  );
}
