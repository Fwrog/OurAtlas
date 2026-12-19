import { afterEach, expect, it, vi } from 'vitest';
import { useAppStore } from '@/state/store';
import { reverseArea, searchPlaces } from './geocode';

const initial = useAppStore.getState();
const point = { lat: 22.124567, lng: 113.65789 };

afterEach(() => {
  useAppStore.setState(initial);
  vi.unstubAllGlobals();
});

it('锁定或关闭地名服务时不会外发关键词与坐标', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  useAppStore.setState({ phase: 'locked', device: { ...initial.device, geocoder: 'photon' } });
  expect(await searchPlaces('私密称呼')).toEqual([]);
  expect(await reverseArea(point)).toBeNull();
  useAppStore.setState({ phase: 'unlocked', device: { ...initial.device, geocoder: 'off' } });
  await searchPlaces('私密称呼');
  await reverseArea(point);
  expect(fetch).not.toHaveBeenCalled();
});

it('Photon 搜索只发送输入的地名，返回短名、行政区和 WGS-84 坐标', async () => {
  useAppStore.setState({ phase: 'unlocked', device: { ...initial.device, geocoder: 'photon' } });
  const fetch = vi.fn(async (_: string, _init: RequestInit) => Response.json({ features: [{
    properties: { name: '会展中心', city: '测试市', type: 'poi' },
    geometry: { coordinates: [point.lng, point.lat] },
  }] }));
  vi.stubGlobal('fetch', fetch);
  expect(await searchPlaces('  ')).toEqual([]);
  expect(await searchPlaces(' 会展中心 ')).toMatchObject([{
    name: '会展中心', label: '会展中心，测试市', point, precision: 'exact', area: { city: '测试市' },
  }]);
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, init] = fetch.mock.calls[0];
  expect(Object.fromEntries(new URL(url).searchParams)).toEqual({ q: '会展中心', limit: '5' });
  expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
});

it('Nominatim 反查只发出取整至 0.01 度的坐标，与地名搜索共用请求间隔', async () => {
  useAppStore.setState({ phase: 'unlocked', device: { ...initial.device, geocoder: 'nominatim' } });
  const now = vi.fn().mockReturnValue(1000);
  vi.stubGlobal('performance', { now });
  const fetch = vi.fn(async (_: string, _init: RequestInit) => Response.json({ address: { city: '城市' } }));
  vi.stubGlobal('fetch', fetch);
  expect((await reverseArea(point))?.city).toBe('城市');
  const params = new URL(fetch.mock.calls[0][0]).searchParams;
  expect(params.get('lat')).toBe('22.12');
  expect(params.get('lon')).toBe('113.66');
  expect(fetch.mock.calls[0][1].referrerPolicy).toBe('origin');
  await expect(searchPlaces('会展中心')).rejects.toThrow('请间隔一秒再搜索');
  expect(fetch).toHaveBeenCalledTimes(1);
  now.mockReturnValue(2000);
  fetch.mockResolvedValueOnce(Response.json([{
    name: '会展中心', display_name: '会展中心, 测试市', addresstype: 'building',
    lat: String(point.lat), lon: String(point.lng), address: { city: '测试市' },
  }]));
  expect(await searchPlaces('会展中心')).toMatchObject([{ name: '会展中心', point, precision: 'exact' }]);
});
