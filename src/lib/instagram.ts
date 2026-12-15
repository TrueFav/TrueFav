import { mediaPost } from './social';

export interface InstagramInfo {
  author?: string;
  authorCleared?: true;
}

export function instagramItem(href: string) {
  const item = mediaPost(href);
  if (item?.network === 'instagram') return item;
}

// 埋め込み先は、確認済みの Instagram 投稿 URL から組み立てる。
// 外部の埋め込み HTML やスクリプトは使わず、余分なパラメーターも引き継がない。
export function instagramEmbed(href: string) {
  const item = instagramItem(href);
  if (!item) return;

  const video = item.mediaType === 'video';
  return { url: item.url, video, src: item.url.replace('/tv/', '/reel/') + 'embed/captioned/' };
}

function name(value: unknown) {
  if (typeof value !== 'string') return;
  const text = value.trim();
  if (text && text.length <= 300 && !/[\r\n\u0000-\u001f]|^Instagram$/i.test(text)) return text;
}

export function normalizeInstagram(url: string, raw: unknown): InstagramInfo | undefined {
  const item = instagramItem(url);
  if (!item) return;

  // 利用者が投稿者名を消した場合は、URL から自動で補い直さない。
  const info = raw as Partial<InstagramInfo> | undefined;
  const author =
    name(info?.author) || (item.account && !info?.authorCleared ? '@' + item.account : undefined);
  if (author) return { author };
  if (info?.authorCleared === true) return { authorCleared: true };
}
