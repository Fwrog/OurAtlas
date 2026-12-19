/**
 * 「地图与地名搜索」：解锁以后用纸面地图还是街道地图、街道地图从哪里来、按名字搜地方时问谁。
 * 都是这台设备上的偏好，不进库。公开页和分享页不看这里，永远用纸面地图。
 */
import { useId, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useAtlas } from '@/app/atlas';
import type { DetailBasemap, DeviceSettings } from '@/state/types';
import { Button, Field, LetterSheet, SegmentedControl, TextInput } from '@/ui';
import { checkTileUrl } from './settingsText';
import s from './Settings.module.css';

interface Choice<V extends string> {
  value: V;
  label: string;
  note?: string;
}

/** 一组单选：每一项一句说明，比下拉框好读。 */
function Choices<V extends string>({ legend, value, options, onChange }: { legend: ReactNode; value: V; options: readonly Choice<V>[]; onChange: (v: V) => void }) {
  const name = useId();
  return (
    <fieldset className={s.fieldset}>
      <legend className={s.small}>{legend}</legend>
      <div className={s.choices}>
        {options.map((option) => (
          <label key={option.value} className={s.choice}>
            <input type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} />
            <span>
              <span className={s.choiceLabel}>{option.label}</span>
              {option.note && <span className={s.small}>{option.note}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const PROVIDERS: readonly Choice<DetailBasemap['provider']>[] = [
  { value: 'openfreemap', label: 'OpenFreeMap', note: '不用注册的开放地图。' },
  { value: 'osm', label: 'OpenStreetMap', note: '开放地图社区自己的地图。' },
  { value: 'amap', label: '高德地图', note: '国内的地图，在国内打开更快，地名是中文。' },
  { value: 'custom', label: '自己填一个地址', note: '用你们自己找的地图服务。' },
];

const GEOCODERS: readonly Choice<DeviceSettings['geocoder']>[] = [
  { value: 'off', label: '不用', note: '搜索词不发给任何人，地方只能在地图上点出来。' },
  { value: 'photon', label: 'Photon', note: '按名字搜地方时，搜索词会发给 Photon。' },
  { value: 'nominatim', label: 'Nominatim', note: '按名字搜地方时，搜索词会发给 OpenStreetMap 的 Nominatim。' },
];

const COORDS: readonly Choice<'wgs84' | 'gcj02'>[] = [
  { value: 'wgs84', label: '不是', note: '国外的地图服务大多是这种。' },
  { value: 'gcj02', label: '是，高德、腾讯这类国内地图', note: '国内地图的坐标有偏移，选对了地点才不会错开几百米。' },
];

function CustomTiles() {
  const { device, setDevice } = useAtlas();
  const saved = device.detail.provider === 'custom' ? device.detail : undefined;
  const [url, setUrl] = useState(saved?.url ?? '');
  const [coord, setCoord] = useState<'wgs84' | 'gcj02'>(saved?.coord ?? 'wgs84');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const check = checkTileUrl(url);
    if (!check.ok) {
      setError(check.error);
      setNote('');
      return;
    }
    setError('');
    const detail: DetailBasemap = { provider: 'custom', url: check.url, coord };
    if (saved?.attribution) detail.attribution = saved.attribution;
    setDevice({ detail });
    setNote(check.warning ?? '换好了，地图下次展开时用这个地址。');
  }

  return (
    <form className={s.group} onSubmit={save} noValidate>
      <Field label="地图瓦片的地址" hint="以 https:// 开头，里面有 {z}、{x}、{y}。地址只存在这台设备上。" error={error}>
        <TextInput
          type="url"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={url}
          placeholder="https://…/{z}/{x}/{y}.png"
          onChange={(e) => setUrl(e.target.value)}
        />
      </Field>
      <Choices legend="这是国内的地图服务吗？" value={coord} options={COORDS} onChange={setCoord} />
      <div>
        <Button type="submit">用这个地址</Button>
      </div>
      <p className={s.small} role="status">
        {note}
      </p>
    </form>
  );
}

export function MapLetter() {
  const { device, setDevice } = useAtlas();
  const [provider, setProvider] = useState(device.detail.provider);

  return (
    <LetterSheet as="section" className={s.letter} aria-labelledby="settings-map">
      <h2 id="settings-map" className={s.title}>
        地图与地名搜索
      </h2>
      <p className={s.say}>
        纸面地图不联网，什么也不会发出去。街道地图会让地图服务看到你的网络地址和大致在看哪一片。公开首页和分享页永远用纸面地图。这些只是这台设备上的偏好。
      </p>
      <SegmentedControl
        aria-label="解锁以后的地图"
        block
        value={device.basemap}
        options={[
          { value: 'paper', label: '纸面地图' },
          { value: 'detail', label: '街道地图' },
        ]}
        onChange={(basemap) => setDevice({ basemap })}
      />
      {device.basemap === 'detail' && (
        <Choices
          legend="街道地图从哪里来"
          value={provider}
          options={PROVIDERS}
          onChange={(next) => {
            setProvider(next);
            if (next !== 'custom') setDevice({ detail: { provider: next } });
          }}
        />
      )}
      {device.basemap === 'detail' && provider === 'custom' && <CustomTiles />}
      <Choices legend="按名字搜地方时" value={device.geocoder} options={GEOCODERS} onChange={(geocoder) => setDevice({ geocoder })} />
    </LetterSheet>
  );
}
