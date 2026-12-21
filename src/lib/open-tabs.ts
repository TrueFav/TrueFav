import { fold, searchTerms } from './query';
import { openTabsEnabled, type OpenTabLink, type SearchLink } from './quick-search';

function address(tab: chrome.tabs.Tab) {
  if (
    tab.incognito ||
    tab.id == null ||
    tab.id < 0 ||
    !tab.url ||
    tab.url.length > 8192 ||
    (tab.pendingUrl && tab.pendingUrl !== tab.url)
  )
    return;
  try {
    const url = new URL(tab.url);
    if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password)
      return url.href;
  } catch {
    /* 読み込み途中の不正なURLは対象外。 */
  }
}

// 検索時点の候補だけを返す。閲覧中のページや他のタブの情報を保存領域に書き込まない。
export async function matchingTabs(
  api: typeof chrome,
  text: string,
  source?: chrome.tabs.Tab,
): Promise<OpenTabLink[]> {
  if (!text.trim() || text.length > 512 || source?.incognito || !(await openTabsEnabled(api))) return [];
  const terms = searchTerms(text);
  if (!terms.some((t) => !t.negative)) return [];
  try {
    const current = source ?? (await api.tabs.query({ active: true, lastFocusedWindow: true }))[0];
    if (!current?.active || current.incognito) return [];
    const tabs = await api.tabs.query({ windowType: 'normal' });
    const matches = [];
    for (const tab of tabs) {
      if (tab.id == null || tab.id === current.id) continue;
      const url = address(tab);
      if (!url) continue;
      const title = tab.title?.trim() || new URL(url).hostname;
      const haystack = fold(title + ' ' + url);
      if (terms.some(({ term, negative }) => haystack.includes(term) === negative)) continue;
      matches.push({
        title: title.slice(0, 180),
        url,
        tabId: tab.id,
        local: tab.windowId === current.windowId,
        last: tab.lastAccessed ?? 0,
      });
    }
    if (!matches.length || !(await openTabsEnabled(api))) return [];
    matches.sort((a, b) => Number(b.local) - Number(a.local) || b.last - a.last);
    const unique = new Map<string, OpenTabLink>();
    for (const { title, url, tabId } of matches) {
      if (!unique.has(url)) unique.set(url, { title, url, tabId });
      if (unique.size === 3) break;
    }
    return [...unique.values()];
  } catch {
    return [];
  }
}

export function combineSuggestions(tabs: OpenTabLink[], links: SearchLink[]): SearchLink[] {
  const unique = new Map<string, SearchLink>();
  for (const item of [...tabs, ...links]) {
    const key = URL.canParse(item.url) ? new URL(item.url).href : item.url;
    if (!unique.has(key)) unique.set(key, item);
    if (unique.size === 6) break;
  }
  return [...unique.values()];
}

// 選択後の再照合に失敗しても、古いURLを開いたり検索に切り替えたりしない。
export async function activateTab(api: typeof chrome, source: chrome.tabs.Tab, tabId: unknown, url: unknown) {
  if (
    !source.active ||
    source.incognito ||
    typeof tabId !== 'number' ||
    !Number.isSafeInteger(tabId) ||
    tabId < 0 ||
    tabId === source.id ||
    typeof url !== 'string' ||
    !url ||
    !(await openTabsEnabled(api))
  )
    return false;
  try {
    const tab = await api.tabs.get(tabId);
    if (tab.id !== tabId || address(tab) !== url) return false;
    const win = await api.windows.get(tab.windowId);
    if (win.type !== 'normal' || win.incognito || !(await openTabsEnabled(api))) return false;
    const selected = await api.tabs.update(tabId, { active: true });
    if (!selected || selected.windowId !== tab.windowId || selected.incognito) return false;
    await api.windows.update(tab.windowId, { focused: true });
    return true;
  } catch {
    return false;
  }
}
