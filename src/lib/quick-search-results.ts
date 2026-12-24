import { combineSuggestions, matchingTabs, preferOpenTabs } from './open-tabs';
import { detailVisit } from './library-visit';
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

function suggestion(item: Favorite, withDetails: boolean): SearchLink {
  return {
    url: item.url,
    title: (item.kind === 'post' ? item.author.name : item.title).slice(0, 180),
    ...(withDetails && { detail: detailVisit(item) }),
  };
}

export async function recentLinks(api: typeof chrome, source?: chrome.tabs.Tab) {
  const local = await api.storage.local.get(searchFilterKey);
  const settings = normalizeSidePanelSettings(local[searchFilterKey]);
  const items = await recentSearchChoices(panelLinkFilter(settings));
  const links = items.map((item) => suggestion(item, false));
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
    api.storage.local.get(searchFilterKey),
    searchRanking().catch(() => undefined),
    listCardPins().catch(() => []),
  ]);
  const result = sidePanelCandidates(posts, normalizeSidePanelSettings(local[searchFilterKey]), {
    query: text,
    suggestSimilar: true,
    links,
    ranking,
    limit,
  });
  // 本体の検索窓だけに識別情報を渡す。専用拡張やアドレスバーには従来の2項目だけを返す。
  return result.items.map((item) => suggestion(item, withDetails));
}
