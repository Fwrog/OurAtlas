/**
 * /shares/new：寄出一份分享。
 * 先选分享什么（可以带着 ?e= ?p= ?album= ?review= ?m= 进来），再用白话选信里写多少、能看多久；
 * 下面实时列出「这份分享没有带出…」，它是拿生成出来的分享包和库里的记录对比出来的。
 * 最后看一眼访客收到的样子，确认以后才加密寄出。
 */
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, Eye } from 'lucide-react';
import { PageTitle, useMapFocus } from '@/app/chrome';
import { useAtlas } from '@/app/atlas';
import { generateShareKey, randomId } from '@/crypto';
import { nowIso } from '@/model/clock';
import { formatFuzzyTime } from '@/model/fuzzyDate';
import { upsertShare } from '@/model/ops';
import type { DateDisclosure, LocationDisclosure, Share } from '@/model/types';
import { buildShareFiles } from '@/share/bundle';
import { planShare, type SharePlan } from '@/share/redact';
import { Button, Chip, ChipGroup, Dialog, EmptyState, Field, TextArea, TextInput, useToast } from '@/ui';
import { formatExpiry } from './Letter';
import { sharedPlaceText } from './manifest';
import { SharePicker } from './Picker';
import {
  buildShare, DATE_TEXT, defaultLocation, EXPIRY, finishPlan, isEmptyItems, LOCATION_TEXT, parsePreselect, placesOfItems,
  selectionText, shareReport, type ExpiryChoice, type Preselection, type ShareChoices,
} from './shareRules';
import type { SentState } from './Shares';
import { SharePreview } from './Viewer';
import m from './Manage.module.css';

const DATES: DateDisclosure[] = ['hidden', 'year', 'month', 'day', 'full'];

/** 地点这一档能选什么：不写、省份、城市、街区、精确；有地方限制到国家时，多一个「只写国家」。 */
function locationChoices(fallback: LocationDisclosure): LocationDisclosure[] {
  const list: LocationDisclosure[] = ['hidden', 'region', 'city', 'district', 'exact'];
  return fallback === 'country' ? ['hidden', 'country', ...list.slice(1)] : list;
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className={m.step} aria-labelledby={id}>
      <h2 id={id} className={m.heading}>
        {title}
      </h2>
      {children}
    </section>
  );
}

export function NewShare() {
  const { index, me, getBlobBytes, commitFiles, canWrite, syncNow, mutate, setFeatured, publicConfig } = useAtlas();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();

  const [selection, setSelection] = useState<Preselection>(() => parsePreselect(params, index));
  const [picking, setPicking] = useState(() => isEmptyItems(selection.items));
  const [location, setLocation] = useState<LocationDisclosure | null>(null);
  const [date, setDate] = useState<DateDisclosure>('day');
  const [includeText, setText] = useState(false);
  const [includeCaptions, setCaptions] = useState(false);
  const [placeNames, setPlaceNames] = useState(false);
  const signature = (publicConfig?.names ?? [index.couple.people.a.name, index.couple.people.b.name]).join(' 和 ');
  // 公开首页已经写了称呼的，默认署名；没写过的，默认不署，让两个人自己决定。
  const [sign, setSign] = useState(() => !!publicConfig?.names);
  const [smallPhotos, setSmallPhotos] = useState(false);
  const [expiry, setExpiry] = useState<ExpiryChoice>('week');
  const [home, setHome] = useState(false);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [ids] = useState(() => ({ id: randomId(), key: generateShareKey() }));
  const [preview, setPreview] = useState<{ share: Share; plan: SharePlan }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const { items, origin } = selection;
  const level = location ?? defaultLocation(index, items);
  const from = sign ? signature : undefined;
  const choices: ShareChoices = { items, location: level, date, includeText, includeCaptions, placeNames, expiry, home };

  // 跟着选项实时生成一份计划（不含信封上的字），只用来写下面的清单和例子；寄出时重新生成。
  const draft = useMemo(() => {
    if (isEmptyItems(items)) return undefined;
    try {
      const share = buildShare({ items, location: level, date, includeText, includeCaptions, placeNames, expiry, home }, ids, nowIso());
      const plan = finishPlan(planShare(index, share), { smallPhotos, from });
      return { share, plan, report: shareReport(index, share, plan) };
    } catch {
      return undefined;
    }
  }, [index, items, level, date, includeText, includeCaptions, placeNames, expiry, home, smallPhotos, from, ids]);

  useMapFocus({ placeIds: placesOfItems(index, items) });

  if (!canWrite) {
    return (
      <>
        <PageTitle>寄出一份分享</PageTitle>
        <EmptyState
          size="page"
          illustration="envelope"
          title="要先连上仓库，才能寄出分享"
          action={<Button href="#/settings">去设置里连上仓库</Button>}
        >
          分享会单独加密，放进你们的仓库。网站发布以后，链接才能打开。
        </EmptyState>
      </>
    );
  }
  if (!Object.keys(index.experiences).length && !Object.keys(index.media).length) {
    return (
      <>
        <PageTitle>寄出一份分享</PageTitle>
        <EmptyState
          size="page"
          illustration="postcards"
          title="还没有可以分享的回忆"
          action={
            <Button variant="primary" href="#/new">
              写一段
            </Button>
          }
        >
          先写下一段回忆，再把它寄给想给看的人。
        </EmptyState>
      </>
    );
  }

  const empty = isEmptyItems(items);
  const manifest = draft?.plan.manifest;
  const firstPlace = manifest && [...manifest.experiences.flatMap((e) => e.visits.map((v) => v.place)), ...manifest.loose.map((l) => l.place)]
    .find((p) => p && p.level !== 'hidden');
  const firstTime = manifest?.experiences.find((e) => e.time)?.time;
  const hasVideo = !!manifest && [...manifest.experiences.flatMap((e) => e.visits.flatMap((v) => v.media)), ...manifest.loose.map((l) => l.media)]
    .some((x) => x.kind === 'video');
  const days = EXPIRY.find((x) => x.value === expiry)?.days ?? 0;

  function placeSample(): string {
    if (level === 'hidden') return '访客看不到任何地点，也没有地图。';
    if (!manifest) return '';
    const text = sharedPlaceText(firstPlace);
    return text ? `访客看到的地点像这样：${text}` : '这几段回忆里的地方都不会带出。';
  }

  function timeSample(): string {
    if (date === 'hidden') return '访客看不到时间。';
    return firstTime ? `访客看到的时间像这样：${formatFuzzyTime(firstTime)}` : '';
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (empty) return setError('先挑一段回忆、一个相册或一张照片。');
    let share: Share;
    let plan: SharePlan;
    try {
      share = buildShare({ ...choices, title, message }, ids, nowIso());
      plan = finishPlan(planShare(index, share), { smallPhotos, from, title, message });
    } catch (e) {
      return setError((e as Error).message);
    }
    if (!plan.manifest.loose.length && !plan.manifest.experiences.length) {
      return setError('挑的回忆好像已经删掉了。重新挑一段再试。');
    }
    if (!plan.blobs.length && !includeText && date === 'hidden' && level === 'hidden') {
      return setError('这样寄出去是一张白纸。照片、你们写的话、时间、地点，至少带上一样。');
    }
    setPreview({ share, plan });
  }

  async function publish() {
    if (!preview) return;
    const { share, plan } = preview;
    setBusy(true);
    let written = false;
    try {
      const files = await buildShareFiles(plan, share, getBlobBytes);
      // 先存下能用来收回的记录；寄出的是预览时的同一份清单，不临时加进刚同步来的内容。
      mutate((d) => {
        upsertShare(d, share, me);
      });
      await syncNow();
      await commitFiles(files);
      written = true;
      if (share.audience === 'home') {
        await setFeatured(share.id, { id: share.id, key: share.key, title: share.title });
      }
      mutate((d) => {
        upsertShare(d, { ...share, builtAt: nowIso() }, me);
      });
      await syncNow();
      navigate('/shares', { replace: true, state: { sent: share.id } satisfies SentState });
    } catch (e) {
      if (written) {
        toast.error('分享已经放进仓库，但记录没有更新完。看看同步状态；不想寄了，就在分享列表里收回它。');
        navigate('/shares', { replace: true });
      } else toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageTitle>寄出一份分享</PageTitle>
      <form className={m.page} onSubmit={review} noValidate>
        <p className={m.lead}>
          分享出去的是单独加密的一份副本，只带你们在这里挑的东西。拿到链接的人不用口令就能打开，所以只发给想给看的人。
        </p>

        <Section id="share-what" title="分享什么">
          <p className={m.picked} aria-live="polite">
            {empty ? '还没挑。' : `挑好了：${selectionText(index, items, origin)}`}
          </p>
          {picking ? (
            <SharePicker value={selection} onChange={setSelection} />
          ) : (
            <Button variant="text" onClick={() => setPicking(true)}>
              换一换
            </Button>
          )}
        </Section>

        <Section id="share-how-much" title="信里写多少">
          <fieldset className={m.choice}>
            <legend className={m.legend}>地点</legend>
            <ChipGroup>
              {locationChoices(defaultLocation(index, items)).map((v) => (
                <Chip key={v} font="ui" selected={level === v} onChange={() => setLocation(v)}>
                  {LOCATION_TEXT[v]}
                </Chip>
              ))}
            </ChipGroup>
            {placeSample() && <p className={m.sample}>{placeSample()}</p>}
          </fieldset>

          <fieldset className={m.choice}>
            <legend className={m.legend}>时间</legend>
            <ChipGroup>
              {DATES.map((v) => (
                <Chip key={v} font="ui" selected={date === v} onChange={() => setDate(v)}>
                  {DATE_TEXT[v]}
                </Chip>
              ))}
            </ChipGroup>
            {timeSample() && <p className={m.sample}>{timeSample()}</p>}
          </fieldset>

          <fieldset className={m.choice}>
            <legend className={m.legend}>还带上</legend>
            <ChipGroup>
              <Chip font="ui" selected={includeText} onChange={setText}>
                我们写的话
              </Chip>
              <Chip font="ui" selected={includeCaptions} onChange={setCaptions}>
                照片说明
              </Chip>
              <Chip font="ui" selected={placeNames && level !== 'hidden'} disabled={level === 'hidden'} onChange={setPlaceNames}>
                我们给地方起的名字
              </Chip>
              <Chip font="ui" selected={sign} onChange={setSign}>
                署名「{signature}」
              </Chip>
            </ChipGroup>
            <p className={m.sample}>「我们写的话」包括标题、两个人写的话和到访时的备注。</p>
          </fieldset>

          <fieldset className={m.choice}>
            <legend className={m.legend}>照片</legend>
            <ChipGroup>
              <Chip font="ui" selected={!smallPhotos} onChange={() => setSmallPhotos(false)}>
                清晰大图
              </Chip>
              <Chip font="ui" selected={smallPhotos} onChange={() => setSmallPhotos(true)}>
                只带小图
              </Chip>
            </ChipGroup>
            <p className={m.sample}>
              原始照片文件从来不会带出去，每张照片都会重新压一遍再加密。
              {hasVideo && '视频不会重新压，只清掉里面的定位和拍摄时间。'}
            </p>
          </fieldset>
        </Section>

        <Section id="share-how-long" title="能看多久">
          <ChipGroup aria-label="能看多久">
            {EXPIRY.map((x) => (
              <Chip key={x.value} font="ui" selected={expiry === x.value} onChange={() => setExpiry(x.value)}>
                {x.label}
              </Chip>
            ))}
          </ChipGroup>
          <p className={m.sample}>
            {days
              ? `${days} 天后自动收回：${formatExpiry(new Date(Date.parse(nowIso()) + days * 86_400_000).toISOString())} 以后就打不开了。`
              : '一直能打开，直到你们收回。'}
          </p>
          <ChipGroup aria-label="公开首页">
            <Chip font="ui" selected={home} onChange={setHome}>
              也放在公开首页
            </Chip>
          </ChipGroup>
          {home && <p className={m.caution}>任何打开网站的人都能看到这封信，不用口令也不用链接。</p>}
        </Section>

        <Section id="share-envelope" title="信封上写什么">
          <Field label="标题" aside="可以不写">
            <TextInput variant="line" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="一封时空情书" maxLength={60} />
          </Field>
          <Field label="想对看信的人说的话" aside="可以不写">
            <TextArea variant="letter" value={message} onChange={(e) => setMessage(e.target.value)} minRows={2} maxLength={500} />
          </Field>
        </Section>

        <Section id="share-left-out" title="这份分享没有带出">
          {draft ? (
            <>
              <ul className={m.report}>
                {draft.report.leftOut.map((line) => (
                  <li key={line}>
                    <Check size={16} aria-hidden="true" className={m.reportIcon} />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
              {draft.report.cautions.length > 0 && (
                <ul className={m.cautions} aria-label="要多看一眼的">
                  {draft.report.cautions.map((line) => (
                    <li key={line}>
                      <Eye size={16} aria-hidden="true" className={m.reportIcon} />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p className={m.sample}>挑好要分享的回忆，这里会列出哪些东西不会带出去。</p>
          )}
        </Section>

        {error && (
          <p role="alert" className={m.error}>
            {error}
          </p>
        )}
        <div className={m.submit}>
          <Button type="submit" variant="primary">
            看看访客收到什么样
          </Button>
        </div>
      </form>

      <Dialog
        open={!!preview}
        onClose={() => {
          if (!busy) setPreview(undefined);
        }}
        title="访客会收到这样一封信"
        description="看一眼照片和文字里有没有住址、行程。收回和过期，都拿不回别人已经存下来的副本。"
        size="lg"
        footer={
          <>
            <Button disabled={busy} onClick={() => setPreview(undefined)}>
              回去改改
            </Button>
            <Button variant="primary" onClick={publish} loading={busy} loadingText="正在加密寄出">
              {preview?.share.audience === 'home' ? '寄出，并放到首页' : '生成分享链接'}
            </Button>
          </>
        }
      >
        {preview && <SharePreview plan={preview.plan} />}
      </Dialog>
    </>
  );
}
