import { lazy, Suspense, useCallback, useId, useMemo, useReducer, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { LocateFixed, X } from 'lucide-react';
import type { GeoSearchResult, MapMarker } from '@/map/types';
import { charCount, createPlace, updatePlace } from '@/model/ops';
import type { GeoPoint, GeoPrecision, LocationDisclosure, Place } from '@/model/types';
import { useAppStore } from '@/state/store';
import { Button, Chip, ChipGroup, Dialog, Spinner, TextArea, TextInput, useMediaQuery } from '@/ui';
import { coordinateProblem, geoOf, geoReducer, initialGeoDraft, pointOf } from './editorState';
import type { GeoDraft } from './editorState';
import { GeoLookup } from './GeoLookup';
import {
  areaText,
  cleanArea,
  DEFAULT_SHARE_CAP,
  PRECISION_CHOICES,
  PRECISION_LABEL,
  SHARE_CAP_CHOICES,
  SHARE_CAP_LABEL,
} from './placeText';
import s from './PlaceEditor.module.css';

const MapCanvas = lazy(() => import('@/map/MapCanvas'));

/** 一个别名最多几个字：别名是「也叫」，不是备注。 */
const ALIAS_MAX = 24;

export interface PlaceEditorProps {
  /** 缺省 = 新建。 */
  place?: Place;
  /** 新建时预先填好的称呼（例如地方簿里没找到的那个词）。 */
  initialName?: string;
  /** 打开时直接把焦点放到「它在哪里」（地方页上的「放上地图」）。 */
  focusWhere?: boolean;
  onClose: () => void;
  /** 新建之后做什么；缺省是打开这个地方的页面。 */
  onCreated?: (place: Place) => void;
}

/** 图钉现在在哪：一句人话。 */
function pinNote(geo: GeoDraft, searched: string | undefined, accuracyM: number | undefined): string {
  if (!pointOf(geo)) return '还没放图钉。不记得在哪里也没关系，以后可以再补。';
  switch (geo.source) {
    case 'search':
      return searched ? `图钉在找到的「${searched}」。` : '图钉在之前找到的位置。';
    case 'map':
      return '图钉在地图上点的位置。';
    case 'device':
      return accuracyM !== undefined
        ? `图钉在这台设备现在的位置，误差大约 ${Math.ceil(accuracyM)} 米。看看对不对再保存。`
        : '图钉在当时用设备定位的位置。';
    case 'photo':
      return '图钉在照片里读到的位置。';
    case 'manual':
      return '图钉在手动输入的坐标上。';
  }
}

/**
 * 在嵌入的小地图上放图钉。手机上地图默认「锁着」：手指划过时滚动的是这张信纸，
 * 点一下才开始在地图上操作，放好了再锁回去，避免和页面滚动抢手势。
 */
function PinMap({ geo, onPick }: { geo: GeoDraft; onPick: (point: GeoPoint) => void }) {
  const coarse = useMediaQuery('(pointer: coarse)');
  const [active, setActive] = useState(false);
  const { lat, lng, precision } = geo;
  const markers = useMemo<MapMarker[]>(() => {
    const point = pointOf({ lat, lng });
    return point ? [{ id: 'draft', point, precision, kind: 'draft' }] : [];
  }, [lat, lng, precision]);
  const locked = coarse && !active;
  return (
    <div className={s.map} data-locked={locked ? '' : undefined}>
      <Suspense
        fallback={
          <div className={s.mapLoading}>
            <Spinner label="正在展开地图" />
          </div>
        }
      >
        <MapCanvas
          markers={markers}
          refitOnChange={geo.source === 'search' || geo.source === 'device'}
          onMapClick={onPick}
          // 触屏上由上面的「点一下」锁住，解锁后一根手指就能拖；鼠标用协作手势，滚轮不抢信纸的滚动。
          gestures={coarse ? 'full' : 'cooperative'}
        />
      </Suspense>
      {locked ? (
        <button type="button" className={s.mapLock} onClick={() => setActive(true)}>
          <span className={s.mapLockLabel}>点一下，在地图上放图钉</span>
        </button>
      ) : (
        coarse && (
          <Button size="sm" className={s.mapDone} onClick={() => setActive(false)}>
            放好了
          </Button>
        )
      )}
    </div>
  );
}

/** 别名：小标签，一个一个加。回车、逗号、顿号都算写完一个。 */
function AliasInput({ value, onChange, draft, onDraft }: {
  value: string[];
  onChange: (next: string[]) => void;
  draft: string;
  onDraft: (text: string) => void;
}) {
  const id = useId();
  const commit = (text: string) => {
    const parts = text.split(/[,，、]/).map((t) => t.trim()).filter(Boolean);
    const next = [...value];
    for (const part of parts) if (!next.includes(part) && charCount(part) <= ALIAS_MAX) next.push(part);
    onChange(next);
    onDraft('');
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (draft.trim()) commit(draft);
    } else if (e.key === 'Backspace' && !draft && value.length) {
      onChange(value.slice(0, -1));
    }
  };
  return (
    <div className={s.field}>
      <label className={s.label} htmlFor={id}>
        别的叫法
      </label>
      {value.length > 0 && (
        <ul className={s.tags} aria-label="已经写下的叫法">
          {value.map((alias) => (
            <li key={alias} className={s.tag}>
              <span>{alias}</span>
              <button
                type="button"
                className={s.tagRemove}
                aria-label={`去掉「${alias}」`}
                onClick={() => onChange(value.filter((a) => a !== alias))}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <TextInput
        id={id}
        variant="line"
        hand
        value={draft}
        placeholder={value.length ? '再加一个，按回车' : '比如：老地方、那家面馆，按回车'}
        enterKeyHint="done"
        maxLength={ALIAS_MAX * 2}
        onChange={(e) => {
          const text = e.target.value;
          if (/[,，、]/.test(text)) commit(text);
          else onDraft(text);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => draft.trim() && commit(draft)}
      />
    </div>
  );
}

/** 新建或修改一个地方：一张信纸大小的对话框，只有称呼是必填的。 */
export function PlaceEditor({ place, initialName, focusWhere, onClose, onCreated }: PlaceEditorProps) {
  const me = useAppStore((st) => st.me);
  const mutate = useAppStore((st) => st.mutate);
  const navigate = useNavigate();
  const formId = useId();
  const coarse = useMediaQuery('(pointer: coarse)');
  const locateRequest = useRef(0);

  const [name, setName] = useState(place?.name ?? initialName ?? '');
  const [officialName, setOfficialName] = useState(place?.officialName ?? '');
  const [aliases, setAliases] = useState<string[]>(place?.aliases ?? []);
  const [aliasDraft, setAliasDraft] = useState('');
  const [note, setNote] = useState(place?.note ?? '');
  const [cap, setCap] = useState<LocationDisclosure>(place?.shareCap ?? DEFAULT_SHARE_CAP);
  const [geo, dispatch] = useReducer(geoReducer, place, initialGeoDraft);
  const [searched, setSearched] = useState<string>();
  const [accuracy, setAccuracy] = useState<number>();
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState('');
  const [error, setError] = useState('');

  // 定位可能很晚才回来：之后人又动过图钉的话，就不要用它覆盖。
  const cancelLocate = () => {
    locateRequest.current++;
    setLocating(false);
    setLocateError('');
  };
  const pickOnMap = useCallback((point: GeoPoint) => {
    locateRequest.current++;
    setLocating(false);
    setLocateError('');
    dispatch({ type: 'map', point });
  }, []);
  const choose = (result: GeoSearchResult) => {
    cancelLocate();
    dispatch({ type: 'search', result });
    setSearched(result.label);
    if (!name.trim() && result.name) setName(result.name);
  };

  function locate() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocateError('这个浏览器拿不到现在的位置。可以按地名找，或者在地图上点一下。');
      return;
    }
    const request = ++locateRequest.current;
    setLocating(true);
    setLocateError('');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (request !== locateRequest.current) return;
        setLocating(false);
        setAccuracy(coords.accuracy);
        dispatch({ type: 'device', point: { lat: coords.latitude, lng: coords.longitude }, accuracyM: coords.accuracy });
      },
      (err) => {
        if (request !== locateRequest.current) return;
        setLocating(false);
        setLocateError(
          err.code === err.PERMISSION_DENIED
            ? '没有拿到定位的许可。可以在浏览器设置里允许，或者在地图上点一下。'
            : '这次没能拿到现在的位置。再试一次，或者在地图上点一下。',
        );
      },
      { timeout: 10_000, enableHighAccuracy: true, maximumAge: 60_000 },
    );
  }

  const point = pointOf(geo);
  const coordError = coordinateProblem(geo);
  const precisions: GeoPrecision[] = PRECISION_CHOICES.includes(geo.precision)
    ? [...PRECISION_CHOICES]
    : [...PRECISION_CHOICES, geo.precision];
  const caps: LocationDisclosure[] = SHARE_CAP_CHOICES.includes(cap) ? [...SHARE_CAP_CHOICES] : [...SHARE_CAP_CHOICES, cap];
  const fullArea = areaText(geo.area);

  function save() {
    if (!name.trim()) {
      setError('给这个地方起个称呼再保存，比如「第一次一起躲雨的小店」。');
      return;
    }
    if (coordError) {
      setError(coordError);
      return;
    }
    const allAliases = aliasDraft.trim() ? [...aliases, aliasDraft.trim()] : aliases;
    const data = {
      name,
      officialName: officialName.trim() || undefined,
      aliases: allAliases,
      note,
      geo: geoOf(geo),
      area: cleanArea(geo.area),
      // 没设过上限、也没改的，就不写进记录（缺省本来就是「最多到城市」）。
      shareCap: place?.shareCap === undefined && cap === DEFAULT_SHARE_CAP ? undefined : cap,
    };
    let created: Place | undefined;
    try {
      mutate((d) => {
        if (place) updatePlace(d, place.id, data, me);
        else created = createPlace(d, data, me);
      });
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    onClose();
    if (created) {
      if (onCreated) onCreated(created);
      else navigate(`/p/${created.id}`);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={place ? `修改「${place.name}」` : '记下一个地方'}
      closeOnBackdrop={false}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {place ? '先不改' : '先不记'}
          </Button>
          <Button variant="primary" type="submit" form={formId} disabled={!name.trim()}>
            保存这个地方
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className={s.form}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className={s.field}>
          <label className={s.label} htmlFor={`${formId}-name`}>
            你们怎么称呼这里
          </label>
          <TextInput
            id={`${formId}-name`}
            variant="line"
            hand
            size="lg"
            required
            value={name}
            placeholder="比如：第一次一起躲雨的小店"
            data-autofocus={!focusWhere && !coarse && !place ? '' : undefined}
            onChange={(e) => {
              setName(e.target.value);
              if (error) setError('');
            }}
          />
        </div>
        <div className={s.field}>
          <label className={s.label} htmlFor={`${formId}-official`}>
            它的正式名字<span className={s.optional}>可以不填</span>
          </label>
          <TextInput
            id={`${formId}-official`}
            variant="line"
            value={officialName}
            placeholder="店名或地图上的名字"
            onChange={(e) => setOfficialName(e.target.value)}
          />
        </div>

        <section className={s.where} aria-labelledby={`${formId}-where`}>
          <h3 id={`${formId}-where`} className={s.sectionTitle}>
            它在哪里
          </h3>
          <GeoLookup onChoose={choose} autoFocus={!!focusWhere && !coarse} />
          <PinMap geo={geo} onPick={pickOnMap} />
          <div className={s.pinRow}>
            <p className={s.pinNote} role="status">
              {pinNote(geo, searched, accuracy)}
            </p>
            {point && (
              <Button
                variant="text"
                size="sm"
                onClick={() => {
                  cancelLocate();
                  dispatch({ type: 'clear' });
                }}
              >
                拿掉图钉
              </Button>
            )}
          </div>
          <div className={s.locate}>
            <Button size="sm" iconStart={<LocateFixed size={16} />} loading={locating} loadingText="正在定位" onClick={locate}>
              就在这里
            </Button>
            <span className={s.hint}>用这台设备现在的位置</span>
          </div>
          {locateError && (
            <p className={s.hint} role="alert">
              {locateError}
            </p>
          )}
          <p className={s.hint}>纸面地图只画了海岸线。想找到具体的店，可以点地图右下角的「街道」。</p>
          {point && (
            <div className={s.field}>
              <span className={s.label} id={`${formId}-precision`}>
                记得有多准
              </span>
              <ChipGroup aria-labelledby={`${formId}-precision`}>
                {precisions.map((p) => (
                  <Chip key={p} selected={geo.precision === p} onChange={() => dispatch({ type: 'precision', precision: p })}>
                    {PRECISION_LABEL[p]}
                  </Chip>
                ))}
              </ChipGroup>
            </div>
          )}
          <div className={s.field}>
            <label className={s.label} htmlFor={`${formId}-city`}>
              在哪座城市<span className={s.optional}>地方簿按它分组</span>
            </label>
            <TextInput
              id={`${formId}-city`}
              variant="line"
              hand
              value={geo.area?.city ?? ''}
              placeholder="比如：杭州"
              onChange={(e) => dispatch({ type: 'city', city: e.target.value })}
            />
            {fullArea && fullArea !== geo.area?.city?.trim() && <p className={s.hint}>行政区：{fullArea}</p>}
          </div>
          <details className={s.manual} open={!!coordError || undefined}>
            <summary className={s.summary}>手动输入坐标</summary>
            <div className={s.pair}>
              <div className={s.field}>
                <label className={s.label} htmlFor={`${formId}-lat`}>
                  纬度
                </label>
                <TextInput
                  id={`${formId}-lat`}
                  inputMode="decimal"
                  autoComplete="off"
                  value={geo.lat}
                  placeholder="30.2593"
                  invalid={!!coordError}
                  onChange={(e) => {
                    cancelLocate();
                    dispatch({ type: 'manual', lat: e.target.value, lng: geo.lng });
                  }}
                />
              </div>
              <div className={s.field}>
                <label className={s.label} htmlFor={`${formId}-lng`}>
                  经度
                </label>
                <TextInput
                  id={`${formId}-lng`}
                  inputMode="decimal"
                  autoComplete="off"
                  value={geo.lng}
                  placeholder="120.1450"
                  invalid={!!coordError}
                  onChange={(e) => {
                    cancelLocate();
                    dispatch({ type: 'manual', lat: geo.lat, lng: e.target.value });
                  }}
                />
              </div>
            </div>
            {coordError && <p className={s.error}>{coordError}</p>}
          </details>
        </section>

        <div className={s.field}>
          <span className={s.label} id={`${formId}-cap`}>
            分享时最多公开到哪
          </span>
          <ChipGroup aria-labelledby={`${formId}-cap`}>
            {caps.map((c) => (
              <Chip key={c} font="ui" selected={cap === c} onChange={() => setCap(c)}>
                {SHARE_CAP_LABEL[c]}
              </Chip>
            ))}
          </ChipGroup>
          <p className={s.hint}>
            家、公司这样的地方，可以选「隐去位置」，分享时就不写这里在哪。在这里拍的照片和写下的话，还是会跟着回忆一起寄出。
          </p>
        </div>

        <AliasInput value={aliases} onChange={setAliases} draft={aliasDraft} onDraft={setAliasDraft} />

        <div className={s.field}>
          <label className={s.label} htmlFor={`${formId}-note`}>
            关于这里
          </label>
          <TextArea
            id={`${formId}-note`}
            variant="letter"
            minRows={2}
            value={note}
            placeholder="还记得的细节：门口的树、老板的口头禅……"
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
