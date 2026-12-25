import { fold, searchTerms } from './query';
import { recordSearchChoice } from './card-local';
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

// 同じURLでは、現在のウィンドウ、最後に使った時刻の順で1件を選ぶ。
// 照会時にはブラウザのタブ情報を記録しない。
async function findTabs(
  api: typeof chrome,
  source: chrome.tabs.Tab | undefined,
  matchesLink: (url: string, title: string) => boolean,
  limit: number,
): Promise<OpenTabLink[]> {
  if (source?.incognito || !(await openTabsEnabled(api))) return [];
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
      if (!matchesLink(url, title)) continue;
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
      if (unique.size === limit) break;
    }
    return [...unique.values()];
  } catch {
    return [];
  }
}

export async function matchingTabs(
  api: typeof chrome,
  text: string,
  source?: chrome.tabs.Tab,
): Promise<OpenTabLink[]> {
  if (!text.trim() || text.length > 512) return [];
  const terms = searchTerms(text);
  if (!terms.some((t) => !t.negative)) return [];
  return findTabs(
    api,
    source,
    (url, title) => {
      const haystack = fold(title + ' ' + url);
      return terms.every(({ term, negative }) => haystack.includes(term) !== negative);
    },
    3,
  );
}

// 入力前は、保存済み候補の順番・タイトルを変えず、完全一致の移動先だけを添える。
export async function preferOpenTabs(api: typeof chrome, source: chrome.tabs.Tab, links: SearchLink[]) {
  if (!links.length) return links;
  const urls = new Set(links.map((link) => link.url));
  const tabs = await findTabs(api, source, (url) => urls.has(url), urls.size);
  const ids = new Map(tabs.map((tab) => [tab.url, tab.tabId]));
  return links.map((link) => {
    const tabId = ids.get(link.url);
    return tabId == null ? link : { ...link, tabId };
  });
}

export function combineSuggestions(tabs: OpenTabLink[], links: SearchLink[]): SearchLink[] {
  const unique = new Map<string, SearchLink>();
  for (const item of [...tabs, ...links]) {
    // メモはURLを持たない。別のメモを同じリンクとしてまとめない。
    const key =
      !item.url && item.detail
        ? 'note:' + item.detail.id
        : URL.canParse(item.url)
          ? new URL(item.url).href
          : item.url;
    const previous = unique.get(key);
    if (!previous && unique.size < 6) unique.set(key, item);
    // 同じURLのタブが先に出ているときも、保存済みカードの詳細へ移れるようにする。
    if (previous?.tabId != null && !previous.detail && item.detail)
      unique.set(key, { ...previous, detail: item.detail });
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
    if (
      !selected?.active ||
      selected.windowId !== tab.windowId ||
      selected.id !== tabId ||
      address(selected) !== url
    )
      return false;
    const focused = await api.windows.update(tab.windowId, { focused: true });
    if (focused?.focused === false) return false;
    // TrueFavからの移動が成功したときだけ、記録設定と保存済みURLを取引内で再確認する。
    await recordSearchChoice(url).catch(() => {});
    return true;
  } catch {
    return false;
  }
}
