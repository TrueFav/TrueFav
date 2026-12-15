import type { ArticleText } from '../../lib/article';
import type { ArticleBody, ArticleIndex } from '../../lib/article-search';
import type { ArticleMatch, SearchCache } from '../../lib/query';
import type { Favorite, Query } from '../../lib/types';

// 保存時は、同じURLを開き直した場合も区別できるよう、文書のIDを本文に添える。
export interface ArticleFrame {
  documentId?: string;
  result: ArticleText & { url: string };
}

export interface ArticleCapture {
  read(tabId: number): Promise<ArticleFrame | undefined>;
  revisit(tabId: number, url: string, signal: AbortSignal): Promise<void>;
}

// 一覧を読み直すと posts と indexes が入れ替わる。検索のたびに最新の値を参照する。
export interface ArticleSearchContext {
  library: {
    readonly posts: readonly Favorite[];
    readonly indexes: Map<string, ArticleIndex>;
    bodyHits: Map<string, ArticleMatch>;
    searched: string;
  };
  cache: SearchCache;
  read(ids: string[]): Promise<(ArticleBody | undefined)[]>;
  renderGrid(): void;
  onError(): void;
}

export interface ArticleModules {
  capture?: ArticleCapture;
  // 返した関数が true の間、一覧は検索結果の到着を待つ。
  search?(context: ArticleSearchContext): (query: Query, includeFiles?: boolean) => boolean;
}
