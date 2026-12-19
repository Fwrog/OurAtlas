import { MapPinOff } from 'lucide-react';
import { formatFuzzyTime } from '@/model/fuzzyDate';
import { StampMarker, StockbookSlot } from '@/ui';
import type { PlaceBookEntry } from './placeBook';
import s from './PlaceStamp.module.css';

/** 邮票下面那一行：最近一次的时间，或者还没写过回忆；没坐标的再加一个小标记。 */
function StampNote({ entry }: { entry: PlaceBookEntry }) {
  const when = entry.lastTime ? formatFuzzyTime(entry.lastTime, { short: true }) : entry.stories ? '时间待补' : '还没写过回忆';
  return (
    <>
      <span className={s.noteLine}>{when}</span>
      {!entry.place.geo && (
        <span className={s.unmapped}>
          <MapPinOff size={12} aria-hidden="true" />
          还没放上地图
        </span>
      )}
    </>
  );
}

function stampLabel(entry: PlaceBookEntry): string {
  const parts = [entry.place.name];
  parts.push(entry.lastTime ? `最近一次 ${formatFuzzyTime(entry.lastTime)}` : entry.stories ? '时间待补' : '还没写过回忆');
  if (entry.stories > 1) parts.push(`${entry.stories} 段回忆`);
  if (!entry.place.geo) parts.push('还没放上地图');
  return parts.join('，');
}

export function PlaceStamp({ entry }: { entry: PlaceBookEntry }) {
  const { place, cover, behind, lastTime, stories } = entry;
  return (
    <StockbookSlot
      stamp={
        <StampMarker
          size="card"
          label={place.name}
          photo={cover?.variants.thumb}
          behind={behind.map((m) => m.variants.thumb)}
          count={stories}
          date={lastTime?.end ?? lastTime?.start}
          postmark={stories > 0}
          href={`#/p/${place.id}`}
          aria-label={stampLabel(entry)}
        />
      }
      caption={place.name}
      date={<StampNote entry={entry} />}
    />
  );
}
