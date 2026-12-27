import { combineSuggestions, matchingTabs, preferOpenTabs } from './open-tabs';
import { quickCardSearch } from './quick-card-search';
import { listLibraryPosts, subscribe } from './repository';
import { listCardPins } from './pins';
import { normalizeSidePanelSettings, sidePanelCandidates } from './side-panel';
import { historyLinks } from './browser-history';
import type { Favorite } from './types';
import { historyEnabled, searchFilterKey, type SearchLink } from './quick-search';

let cached: ReturnType<typeof listLibraryPosts> | undefined;
let expiry: ReturnType<typeof setTimeout> | undefined;
subscribe(() => {
  clearTimeout(expiry);
  cached = undefined;
});

function suggestion(item: Favorite): SearchLink {
  return {
    url: item.url,
    title: (item.kind === 'post' ? item.author.name : item.title).slice(0, 180),
  };
}

// 履歴に対応した検索窓で共有する。新しいタブにはリンクのみを渡し、メモやカードの識別子は含めない。
export async function quickSuggestions(
  api: typeof chrome,
  source: chrome.tabs.Tab,
  text: string,
  target: 'quick-search' | 'new-tab' = 'quick-search',
) {
  const [saved, history] = await Promise.all([
    quickLinks(api, text, 6, target === 'quick-search'),
    historyLinks(api, source, text),
  ]);
  const rows = await preferOpenTabs(api, source, { history, text, cards: saved });
  // カードやタブの照合中に許可が取り消されたときは、履歴を除外して選び直す。
  if (history.length && !(await historyEnabled(api)))
    return preferOpenTabs(api, source, { history: [], text, cards: saved });
  return rows;
}

export async function searchSuggestions(api: typeof chrome, text: string, source?: chrome.tabs.Tab) {
  const [tabs, saved] = await Promise.all([matchingTabs(api, text, source), quickLinks(api, text)]);
  return combineSuggestions(tabs, saved);
}

// 検索と新しいタブのホームで同じ一覧を使い、更新時または最後の操作から30秒で破棄する。
export function quickLibrary() {
  clearTimeout(expiry);
  expiry = setTimeout(() => {
    cached = undefined;
  }, 30000);
  return (cached ??= listLibraryPosts().catch((error) => {
    cached = undefined;
    throw error;
  }));
}

export async function quickLinks(
  api: typeof chrome,
  text: string,
  limit = 6,
  withDetails = false,
): Promise<SearchLink[]> {
  if (!text.trim() || text.length > 512) return [];
  const [posts, local, links] = await Promise.all([
    quickLibrary(),
    withDetails ? undefined : api.storage.local.get(searchFilterKey),
    listCardPins().catch(() => []),
  ]);
  if (withDetails) return quickCardSearch(posts, text, links, limit).links;
  // 新しいタブやアドレスバーには、従来の絞り込みに合うリンクだけを渡す。
  const result = sidePanelCandidates(posts, normalizeSidePanelSettings(local?.[searchFilterKey]), {
    query: text,
    suggestSimilar: true,
    links,
    limit,
  });
  return result.items.map(suggestion);
}
