/**
 * 挑选：从这一年的回忆和地方里挑几张放进小册，排好先后，可以各写一句为什么。
 * 上面是插票条（已经贴进去的，按小册里的顺序），下面是可以挑的。点「收进小册」才写进库。
 */
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Check, X } from 'lucide-react';
import { useAtlas } from '@/app/atlas';
import { setYearReview, type ReviewPick } from '@/model/ops';
import type { ReviewView } from '@/model/stories';
import { BlobImage, Button, Chip, ChipGroup, FuzzyTimeText, IconButton, TextInput, cx, useToast } from '@/ui';
import { autoPicks, candidateOf, compareCardTime, reviewCards, samePick, stillOf } from './reviewBook';
import s from './Review.module.css';

/** 候选的回忆一次先摆这么多，免得一年记了几百段时一下子解密几百张小图。 */
const CANDIDATE_PAGE = 40;
/** 每张挑选写的那句话最多几个字。 */
const NOTE_MAX = 60;

export interface ReviewPickerProps {
  year: number;
  view: ReviewView;
  /** 打开时已经在小册里的（亲手挑过的，或推荐）。 */
  initial: readonly ReviewPick[];
  /** initial 是不是推荐。 */
  auto: boolean;
  onClose: () => void;
}

export function ReviewPicker({ year, view, initial, auto, onClose }: ReviewPickerProps) {
  const { index, me, mutate } = useAtlas();
  const toast = useToast();
  const [picks, setPicks] = useState<ReviewPick[]>(() => initial.map((p) => ({ ...p })));
  const [shown, setShown] = useState(CANDIDATE_PAGE);
  const firstTime = useMemo(() => new Set(view.candidates.firstTimePlaces.map((p) => p.id)), [view]);
  const cards = useMemo(() => reviewCards(index, view, picks), [index, view, picks]);
  const experiences = view.candidates.experiences;

  const has = (pick: Pick<ReviewPick, 'kind' | 'id'>) => picks.some((p) => samePick(p, pick));
  const toggle = (pick: Pick<ReviewPick, 'kind' | 'id'>) =>
    setPicks((list) => (list.some((p) => samePick(p, pick)) ? list.filter((p) => !samePick(p, pick)) : [...list, { kind: pick.kind, id: pick.id }]));
  const move = (from: number, to: number) =>
    setPicks((list) => {
      if (to < 0 || to >= list.length) return list;
      const next = [...list];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item!);
      return next;
    });
  const setNote = (at: number, note: string) =>
    setPicks((list) => list.map((p, i) => (i === at ? (note ? { ...p, note } : { kind: p.kind, id: p.id }) : p)));

  const sortByTime = () => {
    const order = new Map(cards.map((c, i) => [c.key, i]));
    const timeOf = new Map(cards.map((c) => [c.key, c]));
    setPicks((list) =>
      [...list].sort((a, b) => {
        const ca = timeOf.get(`${a.kind}:${a.id}`);
        const cb = timeOf.get(`${b.kind}:${b.id}`);
        return (ca && cb ? compareCardTime(ca, cb) : 0) || (order.get(`${a.kind}:${a.id}`) ?? 0) - (order.get(`${b.kind}:${b.id}`) ?? 0);
      }),
    );
  };

  const save = () => {
    try {
      mutate((d) => {
        setYearReview(d, year, picks, me);
      });
      onClose();
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  return (
    <>
      <div className={s.picker}>
        <div className={s.pickerBody}>
          <div className={s.pickerIntro}>
            <p>{auto ? '下面是自动挑的，可以换。' : '点一下放进小册，再点一下拿出来。'}挑 5 到 12 个就好，上面的顺序就是翻小册的顺序。</p>
          </div>

          <section className={s.section} aria-labelledby="pick-strip">
            <h2 id="pick-strip" className={s.sectionTitle}>
              已经放进小册的
            </h2>
            {picks.length > 1 && (
              <div className={s.sectionTools}>
                <Button variant="text" size="sm" onClick={sortByTime}>
                  按时间先后排
                </Button>
                <Button variant="text" size="sm" onClick={() => setPicks(autoPicks(index, view))}>
                  换回自动挑的
                </Button>
              </div>
            )}
            <ol className={s.strip}>
              {!picks.length && <li className={s.stripEmpty}>还空着。从下面挑几段放进来。</li>}
              {picks.map((pick, i) => {
                const card = cards.find((c) => c.key === `${pick.kind}:${pick.id}`);
                if (!card) return null;
                const name = card.title.trim() || '没有名字的回忆';
                return (
                  <li key={card.key} className={s.stripItem}>
                    <span className={cx(s.thumb, s.stripThumb)} aria-hidden="true">
                      {card.photo ? <BlobImage blob={stillOf(card.photo, false)} alt="" /> : name.slice(0, 1)}
                    </span>
                    <span className={s.stripText}>
                      <span className={s.stripName}>{name}</span>
                      <span className={s.candidateMeta}>
                        {card.kind === 'place' ? '地方　' : ''}
                        <FuzzyTimeText time={card.time} short />
                      </span>
                    </span>
                    <span className={s.stripTools}>
                      <IconButton icon={<ArrowUp size={18} />} aria-label={`把「${name}」往前挪`} disabled={i === 0} onClick={() => move(i, i - 1)} />
                      <IconButton
                        icon={<ArrowDown size={18} />}
                        aria-label={`把「${name}」往后挪`}
                        disabled={i === picks.length - 1}
                        onClick={() => move(i, i + 1)}
                      />
                      <IconButton icon={<X size={18} />} aria-label={`把「${name}」拿出来`} onClick={() => toggle(pick)} />
                    </span>
                    <TextInput
                      className={s.stripNote}
                      variant="line"
                      hand
                      maxLength={NOTE_MAX}
                      value={pick.note ?? ''}
                      placeholder="为什么挑它（可以不写）"
                      aria-label={`为什么挑「${name}」`}
                      onChange={(e) => setNote(i, e.target.value)}
                    />
                  </li>
                );
              })}
            </ol>
          </section>

          <section className={s.section} aria-labelledby="pick-experiences">
            <h2 id="pick-experiences" className={s.sectionTitle}>
              {year} 年的回忆
            </h2>
            <ul className={s.candidates}>
              {experiences.slice(0, shown).map((experience) => {
                const info = candidateOf(index, experience.id);
                const on = has({ kind: 'experience', id: experience.id });
                const name = experience.title.trim() || '没有名字的回忆';
                return (
                  <li key={experience.id}>
                    <button type="button" className={s.candidate} aria-pressed={on} onClick={() => toggle({ kind: 'experience', id: experience.id })}>
                      <span className={s.candidatePhoto} aria-hidden="true">
                        {info?.photo && <BlobImage blob={stillOf(info.photo, false)} alt="" />}
                      </span>
                      <span className={s.candidateTitle}>{name}</span>
                      <span className={s.candidateMeta}>
                        <FuzzyTimeText time={info?.time} short />
                        {experience.moment && '　重要时刻'}
                      </span>
                      {on && (
                        <span className={s.picked}>
                          <Check size={14} aria-hidden="true" />
                          已放进小册
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
            {experiences.length > shown && (
              <Button variant="text" onClick={() => setShown((n) => n + CANDIDATE_PAGE)}>
                再摆出 {Math.min(CANDIDATE_PAGE, experiences.length - shown)} 段
              </Button>
            )}
          </section>

          {view.candidates.places.length > 0 && (
            <section className={s.section} aria-labelledby="pick-places">
              <h2 id="pick-places" className={s.sectionTitle}>
                {year} 年去过的地方
              </h2>
              <ChipGroup aria-labelledby="pick-places">
                {view.candidates.places.map(({ place }) => (
                  <Chip key={place.id} selected={has({ kind: 'place', id: place.id })} onChange={() => toggle({ kind: 'place', id: place.id })}>
                    {place.name}
                    {firstTime.has(place.id) && '（第一次去）'}
                  </Chip>
                ))}
              </ChipGroup>
            </section>
          )}
        </div>
      </div>
      <div className={s.pickerFoot}>
        <p className={s.pickerHint} aria-live="polite">
          {picks.length ? `已经放进 ${picks.length} 张` : '还没有放进任何一张'}
        </p>
        <Button variant="ghost" onClick={onClose}>
          先不改了
        </Button>
        <Button variant="primary" onClick={save}>
          收进小册
        </Button>
      </div>
    </>
  );
}
