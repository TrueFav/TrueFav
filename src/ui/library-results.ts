import type { ArticleModules, ArticleSearchContext } from '../integrations/articles/contract';
import type { ArticleIndex } from '../lib/article-search';
import { journalMode } from '../lib/journal-filter';
import { canSearchArticleBody, createLibraryQuery, type FileMatches, type SearchCache } from '../lib/query';
import type { Favorite, Query } from '../lib/types';

type Options = Pick<ArticleSearchContext, 'read' | 'renderGrid' | 'onError'> & {
  library: ArticleSearchContext['library'] & { posts: Favorite[]; indexes: Map<string, ArticleIndex> };
  articles?: ArticleModules['search'];
  cache?: SearchCache;
  loadIndexes?(): Promise<Map<string, ArticleIndex>>;
};

// 一覧と索引を一緒に読む画面と、本文が必要なときだけ索引を読む画面で共用する。
// 保存先と記事検索の実装は呼び出し元が選ぶ。検索部品を含めないビルドでも利用できる。
export function createLibraryResults(options: Options) {
  const { library, articles, read, renderGrid, onError, cache = new WeakMap(), loadIndexes } = options;
  const search = createLibraryQuery(cache);
  const searchBodies = articles?.({ library, cache, read, renderGrid, onError });
  let ready = !loadIndexes;
  let reading: Promise<Map<string, ArticleIndex>> | undefined;
  let awaitingIndex: string | undefined;
  let failedQuery: string | undefined;

  async function load(request: Promise<Map<string, ArticleIndex>>) {
    reading = request;
    try {
      const indexes = await request;
      if (reading !== request) return;
      library.indexes = indexes;
      ready = true;
    } catch {
      if (reading !== request) return;
      // エラー表示の再描画では再試行せず、別の検索を始めたら再び読み込む。
      failedQuery = awaitingIndex;
      if (awaitingIndex) onError();
    }
    reading = undefined;
    if (awaitingIndex) renderGrid();
  }

  // 編集・同期前の本文検索と、遅れて届いた索引の両方を無効にする。
  function replace(posts: Favorite[], indexes?: Map<string, ArticleIndex>) {
    searchBodies?.({});
    library.posts = posts;
    library.indexes = indexes ?? new Map();
    reading = undefined;
    awaitingIndex = failedQuery = undefined;
    ready = !!indexes || !loadIndexes;
  }

  function run(query: Query, { includeFiles = false, skipArticles = false } = {}) {
    const needsIndex =
      !ready &&
      !skipArticles &&
      journalMode(query) !== 'only' &&
      (query.kind === 'articles' ||
        (!!searchBodies && !!query.text?.trim() && !query.workTag && canSearchArticleBody(query.kind)));
    const key = needsIndex ? JSON.stringify(query) : undefined;
    if (failedQuery !== key) failedQuery = undefined;
    awaitingIndex = failedQuery ? undefined : key;
    if (awaitingIndex && loadIndexes && !reading) void load(loadIndexes());
    const waiting = !!awaitingIndex || !!searchBodies?.(skipArticles ? {} : query, includeFiles);

    // 本文を待つ間にもカードだけの結果を描ける。前の検索の抜粋や一致語は使わない。
    function matches(files?: FileMatches) {
      return search(library.posts, query, waiting ? undefined : library.bodyHits, library.indexes, files);
    }
    return { waiting, matches };
  }

  return { replace, run };
}
