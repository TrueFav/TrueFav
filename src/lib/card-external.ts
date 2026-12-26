import { fileLink } from './file-links';
import { isNoteUrl } from './note-url';
import { postText } from './post-details';
import type { Favorite } from './types';
import { normalizeTextLinks, safeUrl } from './validation';
import { isBareLink } from './web-share';

// 外部のブラウザやクリップボードには、端末内のメモ・ファイルの識別子を渡さない。
export function externalCardUrl(value: string) {
  if (value.length > 8192 || !isBareLink(value) || /[<>"\p{Cc}\p{Bidi_Control}]/u.test(value)) return;
  const href = safeUrl(value);
  if (href && !/(?:^|\.)truefav\.invalid\.?$/.test(new URL(href).hostname)) return href;
}

// 抜粋や検索の一致箇所には頼らず、本文全体がリンク1件のときだけ直接開けるようにする。
export function singleBodyLink(post: Favorite) {
  const note = isNoteUrl(post.url);
  if (!note && post.kind === 'bookmark' && (post.file || fileLink(post.url))) return;
  const text = note ? (post.memo ?? '') : postText(post);
  if (!text || text.length > 8194) return;
  const value = text.trim();
  if (post.kind === 'post' && post.textLinks?.length) {
    const links = normalizeTextLinks(post.textLinks, text);
    if (links.length !== 1) return;
    const { start, end, url } = links[0];
    // Xの短縮表示は、本文を覆う範囲と保存済みの実際のリンク先がある場合に限る。
    if (text.slice(0, start).trim() || text.slice(end).trim()) return;
    return externalCardUrl(url);
  }
  if (!value || /(?:…|\.\.\.)$/.test(value)) return;
  return externalCardUrl(note && value.startsWith('<') && value.endsWith('>') ? value.slice(1, -1) : value);
}

// 投稿内のリンクと投稿そのものは別。メモ以外は必ず元のページをコピーする。
// ファイル専用の共有リンクや別端末用のURLはこの操作の対象外。
export function shareableCardLink(post: Favorite) {
  if (post.trashedAt || post.deletedAt || post.purged || (post.kind === 'bookmark' && post.file)) return;
  const url = isNoteUrl(post.url) ? singleBodyLink(post) : externalCardUrl(post.url);
  if (url && !fileLink(url)) return url;
}
