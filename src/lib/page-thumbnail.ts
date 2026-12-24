import { attachmentSummary } from './attachment-summary';
import { fileLink } from './file-links';
import { normalizePageImage } from './page-image';
import { isSocialBookmark } from './post-details';
import type { Favorite } from './types';
import { isVideoPage } from './video-thumbnail';

// 拡張・通信を許可していない端末でも保存済みの指定を解除できる。
export function canEditPageThumbnail(card: Favorite | undefined, allowLookup: boolean) {
  if (!card) return allowLookup;
  if (card.kind !== 'bookmark' || card.file || fileLink(card.url)) return false;
  if (isVideoPage(card.url)) return !!card.pageImage;
  return !isSocialBookmark(card) && (allowLookup || !!card.pageImage);
}

// 軽量な一覧と詳細の両方で添付を優先し、同期・復元したURLも表示直前に再検査する。
// 専用の連携を持つSNSでは汎用の画像を使わない。動画は作品IDに一致するURLだけを許可する。
export function savedPageThumbnail(card: Favorite) {
  if (card.kind !== 'bookmark' || !card.pageImage || card.file || attachmentSummary(card)) return;
  const src = normalizePageImage(card.url, card.pageImage);
  if (src && (isVideoPage(card.url) || !isSocialBookmark(card))) return src;
}
