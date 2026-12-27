import { uiText } from './i18n';
import type { DetailVisit } from './library-visit';
export const openTabsKey = 'truefav:quick-search:tabs';
export const historyKey = 'truefav:quick-search:history';
export const webSearchKey = 'truefav:quick-search:web';
export const newTabSuggestionsKey = 'truefav:new-tab:suggestions';
export const searchFilterKey = 'truefav:side-panel:filters';
export type SearchAction = 'url' | 'web' | 'lookup';
export type SearchLink = { url: string; title: string; tabId?: number; detail?: DetailVisit; history?: true };
export type OpenTabLink = SearchLink & { tabId: number };
export const openTabLabel = () => uiText('タブに切り替え', 'Switch to tab');
export const missingTabLabel = () =>
  uiText('タブが閉じられたか、ページが変わりました。', 'The tab was closed or the page changed.');

export async function requestOpenTabs(text: string): Promise<OpenTabLink[]> {
  if (!text.trim()) return [];
  try {
    const links = await chrome.runtime.sendMessage({ type: 'truefav:quick-search:tabs', text });
    return Array.isArray(links) ? links : [];
  } catch {
    return [];
  }
}
export async function switchOpenTab({ tabId, url }: OpenTabLink): Promise<boolean> {
  try {
    return (await chrome.runtime.sendMessage({ type: 'truefav:quick-search:switch', tabId, url })) === true;
  } catch {
    return false;
  }
}
type Intent =
  | { kind: 'web'; text: string }
  | { kind: 'url'; url: string }
  | { kind: 'invalid' }
  | { kind: 'empty' };

export const webSearchEnabled = (api: typeof chrome) => enabled(api, webSearchKey, 'search');
export const openTabsEnabled = (api: typeof chrome) => enabled(api, openTabsKey, 'tabs');
export const historyEnabled = (api: typeof chrome) => enabled(api, historyKey, 'history');

async function enabled(api: typeof chrome, key: string, permission: 'search' | 'tabs' | 'history') {
  try {
    return (
      (await api.storage.local.get(key))[key] === true &&
      (await api.permissions.contains({ permissions: [permission] })) === true
    );
  } catch {
    return false;
  }
}

// URLらしい入力が不正でも、認証情報やリンクの一部を検索語として外へ送らない。
export function searchIntent(input: string): Intent {
  const text = input.trim();
  if (!text) return { kind: 'empty' };
  const invalid = { kind: 'invalid' } as const;
  if (text.length > 8192 || /[\x00-\x1f\x7f\\]/.test(text) || /^https?\/\//i.test(text)) return invalid;
  const explicit = /^https?:\/\//i.test(text);
  // ホスト名の末尾のドットも認める。ポートの妥当性は URL に任せ、不正な値も検索語にしない。
  const address =
    /^(?:localhost\.?|\[[0-9a-f:.]+\]|(?:[\p{L}\p{N}_-]+\.)+(?:[\p{L}]{2,}|xn--[\w-]+|\d+)\.?)(?:[:/?#]|$)/iu.test(
      text,
    );
  if (!explicit && !address) {
    if (/^(?:[a-z][a-z\d+.-]*:|\/|~\/|\S+@)/i.test(text) && !/^(?:site|filetype|intitle|inurl):/i.test(text))
      return invalid;
    return { kind: 'web', text };
  }
  if (/\s/.test(text) || /^(?:https?:\/\/)?[^/?#]*@/i.test(text) || /^https?:\/\/\//i.test(text))
    return invalid;
  try {
    const url = new URL(explicit ? text : 'https://' + text);
    if (
      url.username ||
      url.password ||
      !url.hostname ||
      /(^|\.)(truefav|deleted)\.invalid\.?$/i.test(url.hostname)
    )
      return invalid;
    return { kind: 'url', url: url.href };
  } catch {
    return invalid;
  }
}

export async function requestSearch(text: string, action: SearchAction): Promise<boolean> {
  try {
    return (await chrome.runtime.sendMessage({ type: 'truefav:quick-search:run', text, action })) === true;
  } catch {
    return false;
  }
}
