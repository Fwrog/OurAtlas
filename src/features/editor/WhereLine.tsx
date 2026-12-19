/**
 * 信纸上的「地址签」：在哪里。照片带定位时问附近已有的地方，没定位时看前后的照片猜「也许在…」，
 * 都没有就给最近去过的。每类最多三颗，点一下采纳、再点撤销；从不自动写进记录。
 * 也可以写个称呼（名字相近的已有地方，或者「新地方：…」），或者「就在这里」用设备定位。
 */
import { useMemo, useState } from 'react';
import { LocateFixed, PenLine, X } from 'lucide-react';
import { recentPlaces } from '@/model/stories';
import { guessPlaceFromNeighbors, suggestPlaces, type NeighborItem } from '@/model/suggest';
import { distanceM, isValidGeoPoint } from '@/model/geo';
import type { AtlasIndex, FuzzyDate, GeoPoint, Place } from '@/model/types';
import { Chip, ChipGroup, IconButton, PlaceChip, SuggestionChip, TextInput, cx } from '@/ui';
import type { PlaceChoice } from './draft';
import { readLocal, writeLocal } from './local';
import { formatDistance, locateHere, type HerePosition } from './place';
import s from './Letter.module.css';

const MAX_SUGGESTIONS = 3;
const IOS_HINT = 'hint:ios-location-off';

interface Option {
  place: Place;
  label: string;
  detail?: string;
}

export interface WhereLineProps {
  index: AtlasIndex;
  /** 现在的选择（none 或缺省 = 还没选）。 */
  choice?: PlaceChoice;
  onChoose: (choice: PlaceChoice) => void;
  /** 这组照片定位的中位点。 */
  point?: GeoPoint;
  /** 这组照片里一个精确到分钟的拍摄时间：没有定位时据此看前后的照片。 */
  neighborAt?: FuzzyDate;
  /** 同一批里其他照片（已选好地方的也算），给 guessPlaceFromNeighbors。 */
  batch?: readonly NeighborItem[];
  /** 照片读到了时间却没有定位，而且是 iPhone：轻声提示一句怎么带上位置。 */
  iosHint?: boolean;
  /** 给「就在这里」（默认给）。补以前的到访时用不上。 */
  allowHere?: boolean;
  /** 给读屏的组名。 */
  label?: string;
  compact?: boolean;
  disabled?: boolean;
}

function gapText(minutes: number): string {
  if (minutes < 60) return '前后不到一小时';
  if (minutes < 24 * 60) return `前后 ${Math.round(minutes / 60)} 小时`;
  return `前后 ${Math.round(minutes / 60 / 24)} 天`;
}

export function WhereLine({
  index,
  choice,
  onChoose,
  point,
  neighborAt,
  batch,
  iosHint = false,
  allowHere = true,
  label = '在哪里',
  compact = false,
  disabled = false,
}: WhereLineProps) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [here, setHere] = useState<HerePosition>();
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState('');
  const [hintOff, setHintOff] = useState(() => readLocal(IOS_HINT, false));
  const hasPoint = isValidGeoPoint(point);
  const anchor = here?.geo.point ?? (hasPoint ? point : undefined);

  const options = useMemo((): Option[] => {
    if (anchor) {
      const near = suggestPlaces(index, { point: anchor, limit: MAX_SUGGESTIONS }).filter((x) => x.reason === 'nearby');
      return near.map((x) => ({
        place: x.place,
        label: x.place.name,
        detail: here ? `离现在的位置 ${formatDistance(x.distanceM ?? 0)}` : `照片定位附近 ${formatDistance(x.distanceM ?? 0)}`,
      }));
    }
    if (neighborAt) {
      const guesses = guessPlaceFromNeighbors(index, neighborAt, batch);
      if (guesses.length) {
        return guesses.slice(0, MAX_SUGGESTIONS).map((g) => ({
          place: g.place,
          label: `${g.confidence === 'likely' ? '很可能在' : '也许在'}${g.place.name}`,
          detail: `${gapText(g.gapMinutes)}的照片在这里`,
        }));
      }
    }
    return recentPlaces(index, MAX_SUGGESTIONS).map((r) => ({ place: r.place, label: r.place.name, detail: '最近去过' }));
  }, [index, anchor, here, neighborAt, batch]);

  const matches = useMemo(
    () => (name.trim() ? suggestPlaces(index, { text: name, limit: MAX_SUGGESTIONS }).filter((x) => x.reason === 'name') : []),
    [index, name],
  );

  const reset = () => {
    setNaming(false);
    setName('');
  };

  // 已经选好：一颗采纳了的签，再点一下撤销。
  if (choice && choice.kind !== 'none') {
    const place = choice.kind === 'place' ? index.places[choice.placeId] : undefined;
    const labelText = choice.kind === 'place' ? (place?.name ?? '这个地方已经不在了') : `新地方：${choice.name}`;
    let detail: string | undefined;
    if (choice.kind === 'new') {
      detail = choice.geo ? '用现在的位置放上地图' : hasPoint ? '用照片里的位置放上地图' : '先不放上地图，以后再补';
    } else if (place?.geo && isValidGeoPoint(point)) {
      detail = `照片定位附近 ${formatDistance(distanceM(point, place.geo.point))}`;
    }
    return (
      <div className={cx(s.where, compact && s.compact)} role="group" aria-label={label}>
        <ChipGroup aria-label="选好的地方">
          <SuggestionChip
            label={labelText}
            detail={detail}
            accepted
            disabled={disabled}
            title="再点一下撤销"
            onToggle={() => {
              reset();
              onChoose({ kind: 'none' });
            }}
          />
        </ChipGroup>
      </div>
    );
  }

  const choose = (c: PlaceChoice) => {
    reset();
    onChoose(c);
  };
  // 照片有定位、附近又没有认识的地方：多半是新地方，直接请人起个名字。
  const showNaming = naming || (!!anchor && !options.length);

  const locate = () => {
    setLocating(true);
    setLocateError('');
    locateHere().then(
      (pos) => {
        setHere(pos);
        setNaming(true);
        setLocating(false);
      },
      (error: Error) => {
        setLocateError(error.message);
        setLocating(false);
      },
    );
  };

  return (
    <div className={cx(s.where, compact && s.compact)} role="group" aria-label={label}>
      <ChipGroup aria-label="可能的地方">
        <PlaceChip place={null} href={false} size="sm" />
        {options.map((o) => (
          <SuggestionChip
            key={o.place.id}
            label={o.label}
            detail={o.detail}
            accepted={false}
            disabled={disabled}
            onToggle={() => choose({ kind: 'place', placeId: o.place.id })}
          />
        ))}
        {allowHere && !hasPoint && !here && (
          <Chip selected={false} font="ui" icon={<LocateFixed size={15} />} disabled={disabled || locating} onChange={locate}>
            {locating ? '正在定位' : '就在这里'}
          </Chip>
        )}
        {!showNaming && (
          <Chip selected={false} font="ui" icon={<PenLine size={15} />} disabled={disabled} onChange={() => setNaming(true)}>
            写个称呼
          </Chip>
        )}
      </ChipGroup>
      {locateError && (
        <p className={s.quiet} role="status">
          {locateError}
        </p>
      )}
      {here && (
        <p className={s.quiet}>
          定位误差约 {formatDistance(here.accuracy)}。{options.length ? '是附近这几个地方之一吗？' : '附近没有去过的地方，给这里起个名字吧。'}
        </p>
      )}
      {showNaming && (
        <div className={s.naming}>
          <TextInput
            variant="line"
            hand
            value={name}
            disabled={disabled}
            enterKeyHint="done"
            aria-label="这个地方的称呼"
            placeholder={anchor ? '给这里起个名字，比如「巷口的面馆」' : '写下地方的称呼'}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              // 回车采纳「新地方」：信纸是一张表单，不能让回车把整页收好。
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              e.preventDefault();
              if (name.trim()) choose({ kind: 'new', name: name.trim(), ...(here ? { geo: here.geo } : {}) });
            }}
          />
          {!!name.trim() && (
            <ChipGroup aria-label="这个称呼对应的地方">
              {matches.map((m) => (
                <SuggestionChip
                  key={m.place.id}
                  label={m.place.name}
                  detail="去过的地方"
                  accepted={false}
                  disabled={disabled}
                  onToggle={() => choose({ kind: 'place', placeId: m.place.id })}
                />
              ))}
              <SuggestionChip
                label={`新地方：${name.trim()}`}
                detail={here ? '用现在的位置放上地图' : hasPoint ? '用照片里的位置放上地图' : '先不放上地图，以后再补'}
                accepted={false}
                disabled={disabled}
                onToggle={() => choose({ kind: 'new', name: name.trim(), ...(here ? { geo: here.geo } : {}) })}
              />
            </ChipGroup>
          )}
        </div>
      )}
      {iosHint && !hasPoint && !hintOff && (
        <p className={cx(s.quiet, s.hint)}>
          <span>iPhone 选照片时点左上角「选项」打开「位置」，下次就能认出地点。</span>
          <IconButton
            size="sm"
            icon={<X size={15} />}
            aria-label="知道了，不再提示"
            onClick={() => {
              writeLocal(IOS_HINT, true);
              setHintOff(true);
            }}
          />
        </p>
      )}
    </div>
  );
}
