/**
 * 地方相关的白话：精度、行政区、分享上限。界面上不出现「精度」「披露级别」这些词，
 * 也不出现坐标系的名字。
 */
import type { AreaLabel, GeoPrecision, LocationDisclosure, Place } from '@/model/types';

/** 地方页那一行：「就是这里」「大概在这条街」「只记得在杭州」。没有坐标时 undefined。 */
export function precisionPhrase(place: Pick<Place, 'geo' | 'area'>): string | undefined {
  const geo = place.geo;
  if (!geo) return undefined;
  const area = place.area ?? {};
  switch (geo.precision) {
    case 'exact':
      return '就是这里';
    case 'street':
      return '大概在这条街';
    case 'district':
      return area.district ? `大概在${area.district}这一片` : '大概在这一片';
    case 'city':
      return `只记得在${area.city ?? '这座城市'}`;
    case 'region':
      return `只记得在${area.region ?? '这个地区'}`;
    case 'country':
      return `只记得在${area.country ?? '这个国家'}`;
  }
}

/** 修改地方时，精度芯片上的说法。region / country 只在搜索结果给出时才出现。 */
export const PRECISION_LABEL: Record<GeoPrecision, string> = {
  exact: '就是这里',
  street: '这条街附近',
  district: '这一片',
  city: '这座城市',
  region: '这个省或地区',
  country: '这个国家',
};

export const PRECISION_CHOICES: readonly GeoPrecision[] = ['exact', 'street', 'district', 'city'];

/** 搜索结果是什么样的地方（结果列表里的小字）。 */
export const RESULT_KIND: Record<GeoPrecision, string> = {
  exact: '一个具体的点',
  street: '一条街',
  district: '一片街区',
  city: '一座城市',
  region: '一个省或地区',
  country: '一个国家',
};

/** 分享时这个地方最多公开到哪。缺省（没设过）按「最多到城市」。 */
export const DEFAULT_SHARE_CAP: LocationDisclosure = 'city';

export const SHARE_CAP_LABEL: Record<LocationDisclosure, string> = {
  exact: '可以精确分享',
  district: '最多到街区',
  city: '最多到城市',
  region: '最多到省',
  country: '最多到国家',
  // 只是不写这里在哪：在这里拍的照片、写的话还会跟着回忆一起分享出去（见 share/redact）。
  hidden: '隐去位置',
};

export const SHARE_CAP_CHOICES: readonly LocationDisclosure[] = ['exact', 'district', 'city', 'hidden'];

/** 行政区写成一行：「浙江 杭州 西湖区」；直辖市这类重复的只写一次。 */
export function areaText(area: AreaLabel | undefined): string | undefined {
  if (!area) return undefined;
  const parts: string[] = [];
  for (const value of [area.region, area.city, area.district]) {
    const text = value?.trim();
    if (text && !parts.includes(text)) parts.push(text);
  }
  if (!parts.length && area.country?.trim()) parts.push(area.country.trim());
  return parts.length ? parts.join(' ') : undefined;
}

/** 去掉空白项；一项都不剩时返回 undefined（保存时不留空对象）。 */
export function cleanArea(area: AreaLabel | undefined): AreaLabel | undefined {
  if (!area) return undefined;
  const out: AreaLabel = {};
  for (const key of ['country', 'region', 'city', 'district'] as const) {
    const text = area[key]?.trim();
    if (text) out[key] = text;
  }
  return Object.keys(out).length ? out : undefined;
}

/** 本页过滤用：全半角、大小写不影响。 */
export function normalizeQuery(text: string): string {
  return text.normalize('NFKC').toLowerCase().trim();
}

/** 按空格分词，每个词都要出现在某一项里。 */
export function matchesQuery(fields: readonly (string | undefined)[], query: string): boolean {
  const words = normalizeQuery(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fields.filter((f): f is string => !!f).map(normalizeQuery);
  return words.every((w) => hay.some((h) => h.includes(w)));
}

/** 一个地方可以被搜到的文字：称呼、正式名、别名、行政区、备注。 */
export function placeSearchFields(place: Place): (string | undefined)[] {
  const area = place.area ?? {};
  return [place.name, place.officialName, ...(place.aliases ?? []), area.country, area.region, area.city, area.district, place.note];
}
