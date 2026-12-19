/**
 * 「盖个纪念戳」：把这段回忆标成重要时刻，可以给戳起个最多 8 个字的名字。
 * 输入法拼字的时候不截断，拼完再按字数收；字数和库里的算法一致（charCount）。
 */
import { useRef } from 'react';
import { MOMENT_LABEL_MAX, charCount } from '@/model/ops';
import type { FuzzyDate } from '@/model/types';
import { Postmark, Switch, TextInput } from '@/ui';
import s from './Letter.module.css';

const graphemes =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('zh', { granularity: 'grapheme' }) : null;

/** 截到前 max 个字（一个表情算一个字）。 */
export function clampChars(text: string, max: number): string {
  if (charCount(text) <= max) return text;
  const parts = graphemes ? Array.from(graphemes.segment(text), (x) => x.segment) : [...text];
  return parts.slice(0, max).join('');
}

export interface MomentFieldProps {
  value?: { label: string };
  onChange: (next: { label: string } | undefined) => void;
  /** 戳上印的时间。 */
  date?: FuzzyDate;
  disabled?: boolean;
}

export function MomentField({ value, onChange, date, disabled }: MomentFieldProps) {
  const composing = useRef(false);
  const count = value ? charCount(value.label) : 0;
  return (
    <div className={s.moment}>
      <Switch
        checked={!!value}
        disabled={disabled}
        label="盖个纪念戳"
        description={value ? '这是我们的重要时刻，会收进纪念戳那一页。' : '把这一天记成我们的重要时刻。'}
        onChange={(on) => onChange(on ? { label: '' } : undefined)}
      />
      {value && (
        <div className={s.momentRow}>
          <Postmark variant="commemorative" label={value.label.trim() || undefined} date={date} size={72} decorative />
          <div className={s.momentName}>
            <TextInput
              variant="line"
              hand
              value={value.label}
              disabled={disabled}
              placeholder="给它起个名字，比如「在一起」"
              aria-label={`纪念戳上的名字，最多 ${MOMENT_LABEL_MAX} 个字，可以不写`}
              onCompositionStart={() => {
                composing.current = true;
              }}
              onCompositionEnd={(e) => {
                composing.current = false;
                onChange({ label: clampChars(e.currentTarget.value, MOMENT_LABEL_MAX) });
              }}
              onChange={(e) =>
                onChange({ label: composing.current ? e.target.value : clampChars(e.target.value, MOMENT_LABEL_MAX) })
              }
            />
            <span className={s.count} aria-hidden="true">
              {count}/{MOMENT_LABEL_MAX}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
