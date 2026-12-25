import { combineSuggestions, matchingTabs, preferOpenTabs } from './open-tabs';
import { quickCardSearch } from './quick-card-search';
import { listLibraryPosts, searchRanking, subscribe } from './repository';
import { listCardPins } from './pins';
import { normalizeSidePanelSettings, panelLinkFilter, sidePanelCandidates } from './side-panel';
import { recentSearchChoices } from './card-local';
import type { Favorite } from './types';
import { searchFilterKey, type SearchLink } from './quick-search';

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

export async function recentLinks(api: typeof chrome, source?: chrome.tabs.Tab) {
  const local = await api.storage.local.get(searchFilterKey);
  const settings = normalizeSidePanelSettings(local[searchFilterKey]);
  const items = await recentSearchChoices(panelLinkFilter(settings));
  const links = items.map(suggestion);
  return source ? preferOpenTabs(api, source, links) : links;
}

export async function searchSuggestions(
  api: typeof chrome,
  text: string,
  source?: chrome.tabs.Tab,
  withDetails = false,
) {
  const [tabs, saved] = await Promise.all([
    matchingTabs(api, text, source),
    quickLinks(api, text, 6, withDetails),
  ]);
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
  const [posts, local, ranking, links] = await Promise.all([
    quickLibrary(),
    withDetails ? undefined : api.storage.local.get(searchFilterKey),
    searchRanking().catch(() => undefined),
    listCardPins().catch(() => []),
  ]);
  if (withDetails) return quickCardSearch(posts, text, links, ranking, limit).links;
  // 新しいタブやアドレスバーには、従来の絞り込みに合うリンクだけを渡す。
  const result = sidePanelCandidates(posts, normalizeSidePanelSettings(local?.[searchFilterKey]), {
    query: text,
    suggestSimilar: true,
    links,
    ranking,
    limit,
  });
  return result.items.map(suggestion);
}
