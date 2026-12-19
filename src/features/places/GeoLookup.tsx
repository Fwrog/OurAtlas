import { useState } from 'react';
import { MapPin, Search } from 'lucide-react';
import { GeocodeError, searchPlaces } from '@/map/geocode';
import type { GeoSearchResult } from '@/map/types';
import { useAppStore } from '@/state/store';
import { Button, ConfirmDialog, TextInput } from '@/ui';
import { RESULT_KIND } from './placeText';
import s from './PlaceEditor.module.css';

const SERVICE_NAME = { photon: 'Photon', nominatim: 'Nominatim' } as const;

/**
 * 按地名找位置。只在按下「找」时才把搜索框里的字发给地名服务，输入过程中不联想；
 * 这台设备还没开过地名搜索时，先问一次。
 */
export function GeoLookup({ onChoose, autoFocus }: { onChoose: (result: GeoSearchResult) => void; autoFocus?: boolean }) {
  const provider = useAppStore((st) => st.device.geocoder);
  const setDevice = useAppStore((st) => st.setDevice);
  const [asking, setAsking] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeoSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  const submit = () => {
    if (!query.trim() || loading) return;
    if (provider === 'off') setAsking(true);
    else void search();
  };

  async function search() {
    setLoading(true);
    setMessage('');
    setResults([]);
    try {
      const items = await searchPlaces(query);
      setResults(items);
      if (!items.length) setMessage('没找到这个地方。加上城市名再找一次，或者直接在地图上点一下。');
    } catch (err) {
      setMessage(err instanceof GeocodeError ? err.message : '地名服务现在连不上。可以直接在地图上点一下，或者过一会儿再找。');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={s.lookup}>
      <div className={s.lookupRow}>
        <TextInput
          type="search"
          className={s.grow}
          autoComplete="off"
          enterKeyHint="search"
          aria-label="按地名或地址找"
          placeholder="按地名或地址找"
          prefix={<Search size={17} aria-hidden="true" />}
          value={query}
          disabled={loading}
          data-autofocus={autoFocus ? '' : undefined}
          onChange={(e) => {
            setQuery(e.target.value);
            setResults([]);
            setMessage('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <Button loading={loading} loadingText="正在找" disabled={!query.trim()} onClick={submit}>
          找
        </Button>
      </div>
      <p className={s.hint}>
        {provider === 'off'
          ? '第一次找之前会先问你：要不要把搜索框里的字发给地名服务。'
          : `按下「找」时，搜索框里的字会发给 ${SERVICE_NAME[provider]}，称呼和备注不会。`}
      </p>
      {message && (
        <p className={s.hint} role="status">
          {message}
        </p>
      )}
      {results.length > 0 && (
        <>
          <ul className={s.results} aria-label="找到的地方">
            {results.map((result, i) => (
              <li key={`${result.point.lat},${result.point.lng},${i}`}>
                <button
                  type="button"
                  className={s.result}
                  onClick={() => {
                    onChoose(result);
                    setResults([]);
                    setQuery('');
                  }}
                >
                  <MapPin size={16} aria-hidden="true" className={s.resultIcon} />
                  <span className={s.resultLabel}>{result.label}</span>
                  <span className={s.resultKind}>{RESULT_KIND[result.precision]}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className={s.hint}>
            地名数据来自{' '}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
              OpenStreetMap 贡献者
            </a>
          </p>
        </>
      )}
      <ConfirmDialog
        open={asking}
        title="打开地名搜索？"
        description="这台设备会开始用 Photon 找地名。它会收到搜索框里的字和你的网络地址，不会收到称呼、备注或照片。随时可以在设置里关掉。"
        confirmLabel="打开并找"
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          setDevice({ geocoder: 'photon' });
          void search();
        }}
      />
    </div>
  );
}
