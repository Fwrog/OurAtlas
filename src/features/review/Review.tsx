/**
 * /review/:year? 年度回顾：一叠寄给自己的明信片（全屏页）。
 * 没给年份时去最近一个有回忆的年份；还没亲手挑过时用推荐，并说明「这是自动挑的，可以换」。
 * 关闭：有上一页就退回去，否则去这一年的时间线。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useAtlas } from '@/app/atlas';
import { reviewOf } from '@/model/stories';
import { Button, EmptyState, IconButton, OverflowMenu, Spinner, type MenuEntry } from '@/ui';
import { ReviewDeck } from './ReviewDeck';
import { ReviewPicker } from './ReviewPicker';
import { ReviewPrint } from './ReviewPrint';
import { bookPicks, coverPhoto, firstPlaceStamps, latestReviewYear, neighbourYears, parseReviewYear, reviewCards, reviewYears } from './reviewBook';
import s from './Review.module.css';

export function Review() {
  const { index } = useAtlas();
  const { year: raw } = useParams();
  const latest = latestReviewYear(index);
  const year = parseReviewYear(raw);
  if (year === undefined) {
    if (latest !== undefined) return <Navigate to={`/review/${latest}`} replace />;
    return <NothingYet />;
  }
  return <YearBook key={year} year={year} />;
}

function useClose(fallback: string) {
  const navigate = useNavigate();
  const location = useLocation();
  return useCallback(() => {
    if (location.key !== 'default') navigate(-1);
    else navigate(fallback, { replace: true });
  }, [location.key, navigate, fallback]);
}

function NothingYet() {
  const close = useClose('/atlas');
  return (
    <div className={s.page}>
      <header className={s.top}>
        <IconButton icon={<X size={22} />} aria-label="合上小册" onClick={close} />
        <h1 className={s.topTitle}>年度回顾</h1>
        <span className={s.spacer} />
      </header>
      <div className={s.empty}>
        <EmptyState
          size="page"
          illustration="postcards"
          title="还没有可以回顾的一年"
          action={
            <Button variant="primary" href="#/new">
              写下第一段回忆
            </Button>
          }
        >
          写下第一段回忆，这里会慢慢攒成一叠寄给自己的明信片。
        </EmptyState>
      </div>
    </div>
  );
}

function YearBook({ year }: { year: number }) {
  const { index } = useAtlas();
  const navigate = useNavigate();
  const close = useClose(`/time/${year}`);
  const [mode, setMode] = useState<'read' | 'pick'>('read');
  // run 每次加一：再印一次时小册子重新挂上、重新等照片。
  const [print, setPrint] = useState<{ run: number; phase: 'preparing' | 'open' } | null>(null);

  const years = useMemo(() => reviewYears(index), [index]);
  const view = useMemo(() => reviewOf(index, year), [index, year]);
  const { picks, auto } = useMemo(() => bookPicks(index, view), [index, view]);
  const cards = useMemo(() => reviewCards(index, view, picks), [index, view, picks]);
  const cover = useMemo(() => coverPhoto(index, view, cards), [index, view, cards]);
  const stamps = useMemo(() => firstPlaceStamps(index, view), [index, view]);
  const { prev, next } = neighbourYears(years, year);
  const people = index.couple.people;
  const byline = `${people.a.name} 和 ${people.b.name} 的 ${year}`;
  const hasMemories = years.includes(year) || cards.length > 0 || view.voices.length > 0;

  const printing = !!print;
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrint(null);
    window.addEventListener('afterprint', done);
    return () => window.removeEventListener('afterprint', done);
  }, [printing]);

  const ready = useCallback(() => {
    setPrint((p) => p && { ...p, phase: 'open' });
    window.print();
  }, []);

  const goYear = (to: number) => navigate(`/review/${to}`, { replace: true });

  const menu: MenuEntry[] = [
    { id: 'pick', label: '挑选放进小册的瞬间', onSelect: () => setMode('pick') },
    {
      id: 'print',
      label: '打印成小册子',
      onSelect: () => setPrint((p) => ({ run: (p?.run ?? 0) + 1, phase: 'preparing' })),
      disabled: print?.phase === 'preparing',
    },
    { id: 'share', label: '分享这一年', onSelect: () => navigate(`/shares/new?review=${year}`) },
    { id: 'time', label: '在时间线里看这一年', onSelect: () => navigate(`/time/${year}`) },
  ];

  if (!hasMemories) {
    return (
      <div className={s.page}>
        <header className={s.top}>
          <IconButton icon={<X size={22} />} aria-label="合上小册" onClick={close} />
          <h1 className={s.topTitle}>{year} 年的小册</h1>
          <span className={s.spacer} />
        </header>
        <div className={s.empty}>
          <EmptyState
            size="page"
            illustration="postcards"
            title={`${year} 年还没有回忆`}
            action={
              lastYear(years) !== undefined ? (
                <Button variant="primary" onClick={() => goYear(lastYear(years)!)}>
                  翻开 {lastYear(years)} 年的小册
                </Button>
              ) : (
                <Button variant="primary" href="#/new">
                  写下第一段回忆
                </Button>
              )
            }
          >
            小册只收有回忆的年份。
          </EmptyState>
        </div>
      </div>
    );
  }

  if (mode === 'pick') {
    return (
      <div className={s.page}>
        <header className={s.top}>
          <IconButton icon={<X size={22} />} aria-label="不挑了，回到小册" onClick={() => setMode('read')} />
          <h1 className={s.topTitle}>挑选 {year} 年的瞬间</h1>
          <span className={s.spacer} />
        </header>
        <ReviewPicker year={year} view={view} initial={picks} auto={auto} onClose={() => setMode('read')} />
      </div>
    );
  }

  return (
    <div className={s.page}>
      <header className={s.top}>
        <IconButton icon={<X size={22} />} aria-label="合上小册" onClick={close} />
        <nav className={s.years} aria-label="换一年">
          {prev !== undefined ? (
            <IconButton icon={<ChevronLeft size={20} />} aria-label={`去 ${prev} 年的小册`} title={`${prev} 年`} onClick={() => goYear(prev)} />
          ) : (
            <span className={s.spacer} />
          )}
          <span className={s.yearNow} aria-current="page">
            {year}
          </span>
          {next !== undefined ? (
            <IconButton icon={<ChevronRight size={20} />} aria-label={`去 ${next} 年的小册`} title={`${next} 年`} onClick={() => goYear(next)} />
          ) : (
            <span className={s.spacer} />
          )}
        </nav>
        <OverflowMenu items={menu} label="这本小册的更多操作" />
      </header>
      <ReviewDeck
        year={year}
        view={view}
        cards={cards}
        cover={cover}
        auto={auto}
        stamps={stamps}
        onPick={() => setMode('pick')}
        notice={
          print?.phase === 'preparing' && (
            <div className={s.preparing} role="status">
              <Spinner size={16} label="" />
              正在把照片排进小册子，准备好就会打开打印。
              <Button variant="text" size="sm" onClick={() => setPrint(null)}>
                不印了
              </Button>
            </div>
          )
        }
      />
      {print && (
        <ReviewPrint
          key={print.run}
          year={year}
          byline={byline}
          cover={cover}
          cards={cards}
          stamps={stamps}
          voices={view.voices}
          people={people}
          onReady={ready}
        />
      )}
    </div>
  );
}

function lastYear(years: readonly number[]): number | undefined {
  return years.at(-1);
}
