import { fileLink } from './file-links';
import { attachmentSummary } from './attachment-summary';
import { savedSocialThumbnail } from './card-thumbnails';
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

// タイトルや自動取得した投稿者・日時だけでは投稿内容が分からないので、埋め込みで補う。
// メモとマイタグは別に残す。手動で投稿情報を直した場合は、空欄にした意図も尊重する。
export function canSupplementWithEmbed(post: Favorite) {
  if (!post.url || isNoteUrl(post.url) || post.trashedAt || post.deletedAt || post.purged) return false;
  if (
    post.textEdited ||
    post.authorOverride !== undefined ||
    post.avatarOverride !== undefined ||
    attachmentSummary(post)
  )
    return false;

  if (post.kind === 'post') {
    // 投稿へのリンクと検証済みの動画サムネイルだけなら、動画自体はまだ見られない。
    // 写真や実動画のURLが混じる場合は、先頭の画像だけで判断せず保存内容を優先する。
    const previewsOnly = post.media.every(
      (item) =>
        item.type === 'video' && item.url === post.url && !!savedSocialThumbnail({ ...post, media: [item] }),
    );
    if (!previewsOnly) return false;
  } else {
    // 自動取得した作品タグやサムネイルは動画の補足情報。空文字で解除した表紙は尊重する。
    if (
      post.file ||
      (post.pageImage !== undefined && !savedSocialThumbnail(post)) ||
      post.instagram?.authorCleared ||
      post.youtubeChannel !== undefined ||
      post.postedAtCleared
    )
      return false;
  }
  return !postText(post).trim() || !!singleBodyLink(post);
}

// 本文に投稿とは別のURLが書かれている場合は、埋め込み中もそのリンクを残す。
export function isRepeatedLink(post: Favorite): boolean {
  if (!post.text || !post.url || isNoteUrl(post.url)) return false;
  const link = singleBodyLink(post);
  return (
    !!link && (link === safeUrl(post.url) || (post.kind === 'bookmark' && link === post.originalShortUrl))
  );
}

// 投稿内のリンクと投稿そのものは別。メモ以外は必ず元のページをコピーする。
// ファイル専用の共有リンクや別端末用のURLはこの操作の対象外。
export function shareableCardLink(post: Favorite) {
  if (post.trashedAt || post.deletedAt || post.purged || (post.kind === 'bookmark' && post.file)) return;
  const url = isNoteUrl(post.url) ? singleBodyLink(post) : externalCardUrl(post.url);
  if (url && !fileLink(url)) return url;
}
