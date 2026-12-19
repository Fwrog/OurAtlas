import { createStore } from 'idb-keyval';
import { b64decode, b64encode, decryptJson, encryptJson } from '../crypto';
import type { DeviceSettings, GitHubConnection } from './types';

export const defaults: DeviceSettings = {
  basemap: 'paper',
  detail: { provider: 'openfreemap' },
  geocoder: 'off',
  keepOriginal: true,
};

// 同一域名上的多个 Pages 子路径不应共享登录状态或暂存记录。
const scope = 'ouratlas:' + (typeof location === 'undefined' ? '/' : new URL('.', location.href).pathname);
const prefs = scope + ':settings';
const github = scope + ':github';

export const deviceDb = createStore(scope, 'vault');

export function loadSettings(): DeviceSettings {
  const value = localStorage.getItem(prefs);
  return value ? { ...defaults, ...JSON.parse(value) } : defaults;
}

export function saveSettings(settings: DeviceSettings) {
  localStorage.setItem(prefs, JSON.stringify(settings));
}

export async function saveConnection(key: CryptoKey, conn: GitHubConnection) {
  const cipher = await encryptJson(key, conn, 'device:github');
  localStorage.setItem(github, b64encode(cipher));
}

export async function loadConnection(key: CryptoKey) {
  const cipher = localStorage.getItem(github);
  if (!cipher) return null;
  return decryptJson<GitHubConnection>(key, b64decode(cipher), 'device:github');
}

export function clearConnection() {
  localStorage.removeItem(github);
}

/**
 * 忘掉这台设备时用：清掉本站点在 localStorage 里留下的全部东西，
 * 包括设备设置（自定义底图地址里可能带着密钥）、仓库钥匙、上次是谁和各种提示。
 * 同一域名下其他 Pages 子路径的不动。
 */
export function clearLocal() {
  const mine: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(scope + ':')) mine.push(key);
  }
  for (const key of mine) localStorage.removeItem(key);
}
