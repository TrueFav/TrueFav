import { supportsArticle } from './article-store';
import { pageImageTarget } from './page-image';
import type { Favorite } from './types';

// 本文の更新と、端末内だけのオフライン保存で同じ接続先の制限を使う。
export function canReadPage(card: Favorite) {
  return (
    supportsArticle(card) &&
    !card.file &&
    !card.social &&
    !card.deletedAt &&
    !card.trashedAt &&
    !card.purged &&
    !!pageImageTarget(card.url)
  );
}
