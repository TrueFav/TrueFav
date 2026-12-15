import { articleCapture } from './capture';
import type { ArticleModules } from './contract';
import { createArticleSearch } from './search';

// 本文の取得と一覧での検索は個別に外せる。保存済みの本文と索引は本体で管理する。
export const articles: ArticleModules = {
  capture: articleCapture,
  search: createArticleSearch,
};
