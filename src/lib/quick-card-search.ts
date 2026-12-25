import { noteLabel } from './card-heading';
import { detailVisit } from './library-visit';
import { isNoteUrl } from './note-url';
import { isSocialBookmark, postAuthor, postText } from './post-details';
import type { SearchLink } from './quick-search';
import { matchedExcerpt } from './search-context';
import { quickCardCandidates } from './side-panel';
import type { Favorite } from './types';

// 本体のクイック検索窓だけで使う。メモの内部URLは渡さず、選択時は詳細を開く。
// 同じ投稿者の候補を区別できるよう、本文に一致したときだけ該当箇所を添える。
function cardSuggestion(item: Favorite, text: string): SearchLink {
  const detail = detailVisit(item);
  if (item.kind === 'bookmark' && isNoteUrl(item.url))
    return { url: '', title: noteLabel(item).slice(0, 180), detail };

  const title = item.kind === 'post' ? postAuthor(item) || '@' + item.author.handle : item.title;
  const excerpt =
    item.kind === 'post' || isSocialBookmark(item) ? matchedExcerpt(postText(item), text) : undefined;
  const label =
    excerpt && !title.includes(excerpt) ? [title.slice(0, 60), excerpt].filter(Boolean).join(' · ') : title;
  return { url: item.url, title: label.slice(0, 180), detail };
}

export function quickCardSearch(
  posts: readonly Favorite[],
  text: string,
  links: readonly string[],
  ranking?: readonly string[],
  limit = 6,
) {
  if (!text.trim() || text.length > 512) return { links: [], total: 0 };
  const { items, total } = quickCardCandidates(posts, { query: text, links, ranking, limit });
  return { links: items.map((item) => cardSuggestion(item, text)), total };
}
