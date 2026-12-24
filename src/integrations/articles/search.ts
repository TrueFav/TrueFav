import { searchArticles } from '../../lib/article-search';
import { sourceSite, unorganized } from '../../lib/domain-tags';
import { canSearchArticleBody, onlyUntagged, type ArticleMatch } from '../../lib/query';
import { matchesAuthor } from '../../lib/author-filter';
import { journalMode } from '../../lib/journal-filter';
import type { Favorite, Query } from '../../lib/types';
import type { ArticleSearchContext } from './contract';

function isLimited(query: Query) {
  return !!query.sourceSite || onlyUntagged(query) || !!query.author || !!query.tags?.length;
}

// 本文検索を始める前に数万件のページを別の配列にコピーせず、条件に合う順に渡す。
function* pagesInScope(posts: readonly Favorite[], query: Query) {
  for (const page of posts) {
    if (page.kind !== 'bookmark') continue;
    if (query.sourceSite && sourceSite(page) !== query.sourceSite) continue;
    if (onlyUntagged(query) && !unorganized(page)) continue;
    if (query.author && !matchesAuthor(page, query.author)) continue;
    if (query.tags?.length && !query.tags.some((tag) => page.tags.includes(tag))) continue;
    yield page;
  }
}

export function createArticleSearch({ library, read, cache, renderGrid, onError }: ArticleSearchContext) {
  let controller: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let complete: { text: string; includeFiles: boolean; hits: Map<string, ArticleMatch> } | undefined;

  async function find(query: Query, text: string, scope: string, signal: AbortSignal, includeFiles: boolean) {
    try {
      const pages = pagesInScope(library.posts, query);
      const hits = await searchArticles(pages, library.indexes, text, read, signal, cache, includeFiles);
      if (signal.aborted) return;
      library.bodyHits = hits;
      if (!isLimited(query)) complete = { text, includeFiles, hits };
    } catch {
      if (signal.aborted) return;
      library.bodyHits.clear();
      onError();
    }

    // 再描画の前に検索済みの条件を記録する。同じ検索をここから繰り返さないため。
    library.searched = scope;
    renderGrid();
  }

  return function waitingForArticleSearch(query: Query, includeFiles = false): boolean {
    // 入力が続く間は本文検索を待ち、前の検索結果が遅れて届いても反映しない。
    clearTimeout(timer);
    controller?.abort();

    const text = query.text?.trim() ?? '';
    if (
      !text ||
      !library.indexes.size ||
      query.workTag ||
      journalMode(query) === 'only' ||
      !canSearchArticleBody(query.kind)
    ) {
      complete = undefined;
      library.bodyHits.clear();
      library.searched = '';
      return false;
    }

    // 並び順や表示件数だけが変わった場合は、前回の本文検索の結果を使える。
    const scope = JSON.stringify([
      text,
      query.tags,
      query.sourceSite,
      onlyUntagged(query),
      query.author?.key,
      includeFiles,
    ]);
    if (scope === library.searched) return false;

    // 全件を検索済みなら、同じ語でタグや保存元を選ぶたびに本文を展開する必要はない。
    // 一覧が更新されると searched は空に戻る。新しい記事やメモには以前の一致を使わない。
    if (!library.searched || complete?.text !== text || complete.includeFiles !== includeFiles)
      complete = undefined;
    if (complete) {
      if (isLimited(query)) {
        const subset = new Map<string, ArticleMatch>();
        for (const page of pagesInScope(library.posts, query)) {
          const hit = complete.hits.get(page.id);
          if (hit) subset.set(page.id, hit);
        }
        library.bodyHits = subset;
      } else {
        library.bodyHits = complete.hits;
      }
      library.searched = scope;
      return false;
    }

    controller = new AbortController();
    const { signal } = controller;
    timer = setTimeout(() => void find(query, text, scope, signal, includeFiles), 100);
    return true;
  };
}
