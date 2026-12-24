import { isNoteUrl } from './note-url';
import { postAuthor, postText } from './post-details';
import { fold, searchTerms } from './query';
import type { Favorite } from './types';

export type MatchSource = 'title' | 'text' | 'memo' | 'tags' | 'author' | 'address' | 'article';

// 表示するカードだけを対象にする。内部URLや添付データには触れず、本文は検索時の一致を使う。
export function searchReasons(
  card: Favorite,
  query: string,
  options: { article?: boolean; includeTags?: boolean; selectedTags?: readonly string[] } = {},
) {
  const words = searchTerms(query).filter((word) => !word.negative);
  const result: MatchSource[] = [];
  if (!words.length) return result;
  function matches(value?: string) {
    if (!value) return false;
    const normalized = fold(value);
    return words.some(({ term }) => normalized.includes(term));
  }
  const bookmark = card.kind === 'bookmark' ? card : undefined;
  if (matches(bookmark?.title) || matches(bookmark?.pixiv?.title)) result.push('title');
  if (matches(card.memo)) result.push('memo');
  if (matches(postText(card))) result.push('text');
  if (options.article) result.push('article');
  const tags = options.includeTags ? card.tags : options.selectedTags;
  const work = bookmark?.pixiv?.tags ?? bookmark?.nicoTags;
  if (tags?.some(matches) || work?.some((tag) => matches('#' + tag))) result.push('tags');
  const handle = card.kind === 'post' ? card.author.handle : card.social?.author?.handle;
  if (matches(postAuthor(card)) || matches(handle)) result.push('author');
  if (
    (bookmark && !bookmark.file && !isNoteUrl(card.url) && matches(card.url)) ||
    (card.kind === 'post' && (card.links.some(matches) || (options.includeTags && matches(card.url))))
  )
    result.push('address');
  return result;
}
