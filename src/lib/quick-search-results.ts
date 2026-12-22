import { combineSuggestions, matchingTabs } from './open-tabs';
import { listLibraryPosts, searchRanking, subscribe } from './repository';
import { linkPins, linkPinsKey, normalizeSidePanelSettings, sidePanelCandidates } from './side-panel';
import { searchFilterKey, type SearchLink } from './quick-search';

let cached: ReturnType<typeof listLibraryPosts> | undefined;
let expiry: ReturnType<typeof setTimeout> | undefined;
subscribe(() => {
  cached = undefined;
});

export async function searchSuggestions(api: typeof chrome, text: string, source?: chrome.tabs.Tab) {
  const [tabs, saved] = await Promise.all([matchingTabs(api, text, source), quickLinks(api, text)]);
  return combineSuggestions(tabs, saved);
}

// 入力ごとに全件を読み直さず、更新時または最後の操作から30秒で破棄する。
export async function quickLinks(api: typeof chrome, text: string, limit = 6): Promise<SearchLink[]> {
  if (!text.trim() || text.length > 512) return [];
  clearTimeout(expiry);
  expiry = setTimeout(() => {
    cached = undefined;
  }, 30000);
  const [posts, local, ranking] = await Promise.all([
    (cached ??= listLibraryPosts().catch((error) => {
      cached = undefined;
      throw error;
    })),
    api.storage.local.get([searchFilterKey, linkPinsKey]),
    searchRanking().catch(() => undefined),
  ]);
  const result = sidePanelCandidates(posts, normalizeSidePanelSettings(local[searchFilterKey]), {
    query: text,
    suggestSimilar: true,
    links: linkPins(local[linkPinsKey]),
    ranking,
    limit,
  });
  // 専用拡張とアドレスバーには記事本文・投稿本文・メモ・内部ID・タグを含めない。
  return result.items.map((item) => ({
    url: item.url,
    title: (item.kind === 'post' ? item.author.name : item.title).slice(0, 180),
  }));
}
