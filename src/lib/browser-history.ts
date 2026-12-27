import { fold, searchTerms } from './query';
import { historyEnabled, searchIntent, type SearchLink } from './quick-search';

// 履歴を保持せず、そのときの検索窓に必要な候補だけを返す。認証用の戻り先は開き直さない。
function destination(raw: string | undefined) {
  if (!raw || raw.length > 8192 || !/^https?:\/\//i.test(raw)) return;
  if (/[?&#](?:code|access_token|id_token|refresh_token|token|oauth_token|oauth_verifier)=/i.test(raw))
    return;
  const intent = searchIntent(raw);
  return intent.kind === 'url' ? intent.url : undefined;
}

export async function historyLinks(
  api: typeof chrome,
  source: chrome.tabs.Tab,
  text: string,
): Promise<SearchLink[]> {
  if (!source.active || source.incognito || text.length > 512) return [];
  const terms = searchTerms(text);
  const query = terms
    .filter((word) => !word.negative)
    .map((word) => word.term)
    .join(' ');
  if (text && !query) return [];
  if (!(await historyEnabled(api))) return [];
  try {
    const rows = await api.history.search({ text: query, startTime: 0, maxResults: 32 });
    if (!(await historyEnabled(api))) return [];
    const links = new Map<string, SearchLink>();
    const current = destination(source.url);
    for (const row of rows.sort((a, b) => (b.lastVisitTime ?? 0) - (a.lastVisitTime ?? 0))) {
      const url = destination(row.url);
      if (!url || url === current || links.has(url)) continue;
      const title = row.title?.trim() || new URL(url).hostname;
      const contents = fold(title + ' ' + url);
      if (terms.some(({ term, negative }) => contents.includes(term) === negative)) continue;
      links.set(url, { url, title: title.slice(0, 180), history: true });
      if (links.size === (query ? 6 : 5)) break;
    }
    return [...links.values()];
  } catch {
    // 権限の取り消しや未対応の環境でも、カードとタブの検索はそのまま使える。
    return [];
  }
}
