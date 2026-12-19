import { coarsenForLookup, isValidGeoPoint } from '@/model/geo';
import type { AreaLabel, GeoPoint, GeoPrecision } from '@/model/types';
import { useAppStore } from '@/state/store';
import type { GeoSearchResult } from './types';

type Address = Record<string, string>;
type Photon = { features: { geometry: { coordinates: number[] }; properties: Address }[] };
type Nominatim = { name?: string; display_name: string; lat: string; lon: string; addresstype: string; address: Address };

function service() {
  const state = useAppStore.getState();
  return state.phase === 'unlocked' ? state.device.geocoder : 'off';
}

function area(address: Address): AreaLabel {
  return {
    country: address.country, region: address.state || address.province,
    city: address.city || address.town || address.village,
    district: address.city_district || address.district || address.county || address.suburb,
  };
}

function precision(type: string): GeoPrecision {
  switch (type) {
    case 'country': return 'country';
    case 'province': case 'state': case 'region': return 'region';
    case 'town': case 'village': case 'city': return 'city';
    case 'road': case 'street': return 'street';
    case 'house': case 'building': case 'poi': return 'exact';
    default: return 'district';
  }
}

let nextNominatimRequest = 0;
export class GeocodeError extends Error {}

async function request<T>(url: string, params: Record<string, string>): Promise<T> {
  const nominatim = url.startsWith('https://nominatim.openstreetmap.org/');
  if (nominatim) {
    const now = performance.now();
    if (now < nextNominatimRequest) throw new GeocodeError('请间隔一秒再搜索。');
    nextNominatimRequest = now + 1000;
  }
  const response = await fetch(url + '?' + new URLSearchParams(params), {
    credentials: 'omit', referrerPolicy: nominatim ? 'origin' : 'no-referrer', cache: 'no-store',
  });
  if (!response.ok) throw new GeocodeError('地名服务暂时不可用，请稍后再试，或直接在地图上选点。');
  return response.json();
}

/** 只在按下搜索按钮时调用，不在输入过程中联想。 */
export async function searchPlaces(query: string): Promise<GeoSearchResult[]> {
  const provider = service();
  if (provider === 'off' || !query.trim()) return [];
  const params = { q: query.trim(), limit: '5' };
  if (provider === 'photon') {
    const data = await request<Photon>('https://photon.komoot.io/api/', params);
    return data.features.map(({ geometry, properties: p }) => {
      const [lng, lat] = geometry.coordinates;
      const label = [...new Set([p.name, p.street, p.district, p.city, p.state, p.country].filter(Boolean))].join('，');
      return { name: p.name, label, point: { lat, lng }, precision: precision(p.type), area: area(p) };
    }).filter(r => r.label && isValidGeoPoint(r.point));
  }
  const data = await request<Nominatim[]>('https://nominatim.openstreetmap.org/search', {
    ...params, format: 'jsonv2', addressdetails: '1',
  });
  return data.map(r => ({
    name: r.name, label: r.display_name, point: { lat: Number(r.lat), lng: Number(r.lon) },
    precision: precision(r.addresstype), area: area(r.address),
  })).filter(r => r.label && isValidGeoPoint(r.point));
}

export async function reverseArea(point: GeoPoint): Promise<AreaLabel | null> {
  const provider = service();
  if (provider === 'off') return null;
  const { lat, lng } = coarsenForLookup(point);
  const params = { lat: String(lat), lon: String(lng) };
  if (provider === 'photon') {
    const data = await request<Photon>('https://photon.komoot.io/reverse', params);
    return data.features[0] ? area(data.features[0].properties) : null;
  }
  const data = await request<Nominatim>('https://nominatim.openstreetmap.org/reverse', {
    ...params, format: 'jsonv2', zoom: '10',
  });
  return data.address ? area(data.address) : null;
}
