/**
 * 信纸上的「时间邮戳」：照片里读到的时间直接盖成邮戳，点它展开邮编格修改；
 * 读不到时是淡环，旁边几颗建议签（今天、昨天、文件名里的日期），点了才算数。
 */
import { useState } from 'react';
import { formatFuzzyDate, formatFuzzyTime, fuzzyDateFromParts, hasKnownTime } from '@/model/fuzzyDate';
import { localToday } from '@/model/stories';
import type { FuzzyDate, FuzzyTime, TakenAtSource } from '@/model/types';
import { Button, Chip, ChipGroup, FuzzyTimeField, FuzzyTimeText, Postmark, SuggestionChip, cx } from '@/ui';
import type { TimeChoice } from './draft';
import s from './Letter.module.css';

/** 今天、昨天：本机日历上的日子，只到日。 */
export function dayOffset(offset: number): FuzzyDate {
  const t = localToday();
  const d = new Date(Date.UTC(t.year, t.month - 1, t.day + offset));
  return fuzzyDateFromParts(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export interface WhenLineProps {
  /** 由照片的拍摄时间推出的时间。 */
  derived?: FuzzyTime;
  /** 推出的时间从哪里来：全部来自相机记录（exif），还是有的来自文件信息。 */
  derivedSource?: TakenAtSource;
  choice?: TimeChoice;
  onChoose: (choice: TimeChoice) => void;
  /** 文件名里读到的保存日期（弱建议）。 */
  hints?: readonly FuzzyDate[];
  /** 给「今天」「昨天」（没有照片时）。 */
  quickDays?: boolean;
  /** 给「想不起来了」（新写的时候）。 */
  allowUnknown?: boolean;
  /** 给读屏的组名，例如「这组照片的时间」。 */
  label?: string;
  /** 小一号（分组的明信片里）。 */
  compact?: boolean;
  disabled?: boolean;
}

function sourceText(choice: TimeChoice | undefined, derived: FuzzyTime | undefined, derivedSource: TakenAtSource | undefined): string {
  if (choice?.kind === 'set') {
    if (choice.from === 'hint') return '文件名里的日期，可能是保存日期';
    if (choice.from === 'preset') return '从这一年进来的，可以改';
    return '我们填的';
  }
  if (choice?.kind === 'unknown') return '想不起来也没关系，以后再补';
  if (derived) return derivedSource === 'exif' ? '照片里读到的' : '来自文件信息，可能不准';
  return '';
}

export function WhenLine({
  derived,
  derivedSource,
  choice,
  onChoose,
  hints = [],
  quickDays = false,
  allowUnknown = true,
  label = '什么时候',
  compact = false,
  disabled = false,
}: WhenLineProps) {
  const [open, setOpen] = useState(false);
  const chosen = choice?.kind === 'set' ? choice.time : undefined;
  const effective = choice?.kind === 'unknown' ? undefined : (chosen ?? derived);
  const stampDate = effective?.start ?? effective?.end;
  const text = effective ? null : '时间待补';
  const source = sourceText(choice, derived, derivedSource);
  const from = choice?.kind === 'set' ? choice.from : undefined;
  const today = quickDays ? dayOffset(0) : undefined;
  const yesterday = quickDays ? dayOffset(-1) : undefined;
  const pick = (date: FuzzyDate, how: 'today' | 'yesterday' | 'hint', on: boolean) =>
    onChoose(on ? { kind: 'set', time: { start: date }, from: how } : { kind: 'none' });
  // 照片里有时间就不用这些签了；人点过的签保留着，方便再点一下撤销。
  const showChips = !open && !derived && (!effective || from === 'today' || from === 'yesterday' || from === 'hint');

  return (
    <div className={cx(s.when, compact && s.compact)} role="group" aria-label={label}>
      <button
        type="button"
        className={s.stampButton}
        aria-expanded={open}
        aria-label={`时间：${formatFuzzyTime(effective)}。${open ? '收起' : '点一下修改'}`}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        {/* 换了时间就重新盖一次 */}
        <span key={stampDate?.value ?? 'none'} className={cx(stampDate && s.stampIn)}>
          <Postmark date={stampDate} size={compact ? 52 : 64} decorative />
        </span>
      </button>
      <div className={s.whenBody}>
        <p className={s.whenText}>
          {text ?? <FuzzyTimeText time={effective} />}
          {source && <span className={s.source}>{source}</span>}
        </p>
        {showChips && (
          <ChipGroup aria-label="可能的时间" layout="wrap">
            {today && (
              <SuggestionChip label="今天" accepted={from === 'today'} disabled={disabled} onToggle={(on) => pick(today, 'today', on)} />
            )}
            {yesterday && (
              <SuggestionChip
                label="昨天"
                accepted={from === 'yesterday'}
                disabled={disabled}
                onToggle={(on) => pick(yesterday, 'yesterday', on)}
              />
            )}
            {/* 日期放在签上（窄屏只有一行），来历放在下面一行，放不下就换行 */}
            {hints.slice(0, 2).map((hint) => (
              <SuggestionChip
                key={hint.value}
                label={`${formatFuzzyDate({ value: hint.value })}左右`}
                detail="文件名里的日期，可能是保存日期"
                accepted={from === 'hint' && chosen?.start?.value === hint.value}
                disabled={disabled}
                onToggle={(on) => pick(hint, 'hint', on)}
              />
            ))}
            <Chip selected={false} font="ui" disabled={disabled} onChange={() => setOpen(true)}>
              选个日子
            </Chip>
            {allowUnknown && (
              <Chip
                selected={choice?.kind === 'unknown'}
                font="ui"
                disabled={disabled}
                onChange={(on) => onChoose(on ? { kind: 'unknown' } : { kind: 'none' })}
              >
                想不起来了
              </Chip>
            )}
          </ChipGroup>
        )}
        {open && (
          <div className={s.whenEditor}>
            <FuzzyTimeField
              value={effective ?? {}}
              source={chosen ? 'manual' : derived ? derivedSource : undefined}
              label="什么时候"
              disabled={disabled}
              onChange={(next) => {
                if (hasKnownTime(next)) onChoose({ kind: 'set', time: next, from: 'manual' });
                else onChoose(derived || !allowUnknown ? { kind: 'none' } : { kind: 'unknown' });
              }}
            />
            <div className={s.row}>
              {derived && chosen && (
                <Button variant="text" size="sm" onClick={() => onChoose({ kind: 'none' })}>
                  用回照片里的时间
                </Button>
              )}
              <Button variant="text" size="sm" onClick={() => setOpen(false)}>
                收起
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

