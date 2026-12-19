import { useState } from 'react';
import { formatFuzzyDate, intervalOf, parseFuzzyDate } from '@/model/fuzzyDate';
import type { FuzzyDate, FuzzyTime } from '@/model/types';
import { Field } from './Field';
import { TextInput } from './TextInput';
import s from './FuzzyDateInput.module.css';

export function readDate(data: FormData, name: string, original?: FuzzyDate) {
  const text = String(data.get(name) || '').trim();
  if (!text) return undefined;
  if (original && text === formatFuzzyDate(original)) return original;
  const parsed = parseFuzzyDate(text);
  if (!parsed) throw new Error('时间没认出来，请检查年月日，或先留空。');
  return parsed;
}

export function readTime(data: FormData, name: string, original?: FuzzyTime): FuzzyTime {
  const start = readDate(data, name, original?.start);
  const end = readDate(data, name + '-end', original?.end);
  if (start && end && intervalOf(start)[0] > intervalOf(end)[1]) throw new Error('结束时间早于开始时间，请检查。');
  return { start, end };
}

export function FuzzyDateInput({ name, label, date }: { name: string; label: string; date?: FuzzyDate }) {
  const [text, setText] = useState(date ? formatFuzzyDate(date) : '');
  const parsed = parseFuzzyDate(text);
  return (
    <Field label={label} hint={parsed ? formatFuzzyDate(parsed) : undefined}>
      <TextInput name={name} value={text} autoComplete="off" onChange={e => setText(e.target.value)}
        placeholder="如 2021 年夏天、约 2021-05" />
    </Field>
  );
}

export function FuzzyTimeInput({ name, time, label = '发生时间' }: { name: string; time?: FuzzyTime; label?: string }) {
  const [range, setRange] = useState(!!time?.end);
  return (
    <div className={s.wrap}>
      <FuzzyDateInput name={name} label={label} date={time?.start}/>
      {range && <FuzzyDateInput name={name + '-end'} label="结束时间" date={time?.end}/>}
      <button type="button" onClick={() => setRange(!range)}>{range ? '去掉结束时间' : '添加结束时间'}</button>
    </div>
  );
}
