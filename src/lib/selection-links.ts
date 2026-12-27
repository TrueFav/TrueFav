import { shareableCardLink } from './card-external';
import { isNoteUrl } from './note-url';
import { bookmarkCardTitle } from './pixiv';
import type { Favorite } from './types';

export type LinkFormat = 'url' | 'title' | 'markdown';
export type SelectionLink = { url: string; title: string };

// Androidの共有先選択には短いテキストだけを渡す。超過時もコピーは省略しない。
export const androidShareLimit = 32000;

// 選んだ順を保つ。検索結果の抜粋・メモの見出し・投稿本文を外部向けのタイトルに使わない。
export function selectionLinks(posts: readonly Favorite[], ids: ReadonlySet<string>): SelectionLink[] {
  const byId = new Map<string, Favorite>();
  for (const post of posts) if (ids.has(post.id)) byId.set(post.id, post);
  const links: SelectionLink[] = [];
  for (const id of ids) {
    const post = byId.get(id);
    if (!post) continue;
    const url = shareableCardLink(post);
    if (!url) continue;
    const title = post.kind === 'bookmark' && !isNoteUrl(post.url) ? bookmarkCardTitle(post) : '';
    const line = title.replace(/[\s\p{Cc}\p{Bidi_Control}]+/gu, ' ').trim();
    links.push({ url, title: line && line !== url ? line : new URL(url).hostname });
  }
  return links;
}

export function formatSelectionLinks(links: readonly SelectionLink[], format: LinkFormat) {
  return links
    .map(({ title, url }) => {
      if (format === 'url') return url;
      if (format === 'title') return title + '\n' + url;
      // 第三者が付けたタイトルをそのまま Markdown の構文として扱わない。
      const label = title.replace(/[\\[\]*_\x60<>~|&]/g, '\\$&');
      const target = url.replaceAll('(', '%28').replaceAll(')', '%29');
      return '- [' + label + '](' + target + ')';
    })
    .join(format === 'title' ? '\n\n' : '\n');
}
