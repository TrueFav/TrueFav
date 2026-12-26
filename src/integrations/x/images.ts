import type { Post } from '../../lib/types';
import { safeUrl } from '../../lib/validation';

type Card = Pick<Post, 'kind' | 'media'> | { kind: 'bookmark' };

// 画像本体を添付した数とは別に扱う。動画のサムネイルや投稿者アイコンは含めない。
export function xImageLinks(card?: Card) {
  const links = new Set<string>();
  if (card?.kind === 'post') {
    for (const item of card.media) {
      if (item.type !== 'image') continue;
      const url = safeUrl(item.url, true) || safeUrl(item.previewUrl, true);
      if (url) links.add(url);
    }
  }
  return [...links];
}

export function xImageCount(card?: Card) {
  return xImageLinks(card).length;
}
