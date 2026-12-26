import { attachmentSummary } from './attachment-summary';
import { directImageLink, isSocialThumbnailPage } from './page-image';
import { savedPageThumbnail } from './page-thumbnail';
import { phixivAvailable, phixivImagePath, phixivLink } from './phixiv';
import { pixivMasterPath, pixivPreviewUrls } from './pixiv';
import { pixivArtworkId } from './pixiv-url';
import type { Favorite, Post } from './types';
import { nicoThumbnails } from '../integrations/niconico/thumbnail';

export type ThumbnailAccess = { web: boolean; x: boolean; linked: boolean; phixiv: boolean };

// 取り込んだ投稿にも同じ制限を適用する。動画本体や投稿そのもののURLは画像にしない。
function xImageUrl(value?: string) {
  if (!value || value.length > 512 || /[\s\\#]/.test(value)) return;
  const match =
    /^https:\/\/pbs\.twimg\.com\/(?:media|tweet_video_thumb|(?:ext_tw_video_thumb|amplify_video_thumb)\/\d+\/(?:pu\/)?img)\/[\w-]+(\.(?:jpe?g|png|webp|gif))?(?:\?([^?]+))?$/.exec(
      value,
    );
  if (!match) return;
  const args = match[2]?.split('&') ?? [];
  if (args.length > 2 || new Set(args.map((arg) => arg.split('=')[0])).size !== args.length) return;
  if (!args.every((arg) => /^(?:format=(?:jpe?g|png|webp|gif)|name=(?:[\w-]{1,24}))$/.test(arg))) return;
  if (match[1] || args.some((arg) => arg.startsWith('format='))) return value;
}

function xThumbnail(post: Post, videoOnly = false) {
  const id = /^https:\/\/x\.com\/\w+\/status\/(\d+)$/.exec(post.url)?.[1];
  if (!id || id !== post.id) return;
  for (const item of post.media) {
    if (videoOnly && item.type !== 'video') continue;
    const src = xImageUrl(item.previewUrl) ?? (item.type === 'image' ? xImageUrl(item.url) : undefined);
    if (src) return src;
  }
}

// 保存画面と詳細では、実際に記録されたプレビューだけを使う。
// Xの写真は投稿内容として別に数える。URLからの推測や外部への補完依頼は行わない。
export function savedSocialThumbnail(card: Favorite): string | undefined {
  if (card.trashedAt || card.deletedAt || card.purged || attachmentSummary(card)) return;
  if (card.kind === 'post') return xThumbnail(card, true);
  if (card.file || card.pageImage === '' || card.pixiv?.coverCleared) return;
  if (isSocialThumbnailPage(card.url)) return savedPageThumbnail(card);

  const artwork = pixivArtworkId(card.url);
  const preview = card.pixiv?.previewUrl;
  if (artwork && preview && pixivPreviewUrls(artwork, preview).includes(preview)) return preview;
}

// 表紙を外したカードや添付を優先するカードは、作品番号の照会にも使わない。
export function phixivDisplayId(card: Favorite) {
  if (
    !phixivAvailable ||
    card.kind !== 'bookmark' ||
    card.file ||
    card.pixiv?.coverCleared ||
    card.pageImage === '' ||
    card.trashedAt ||
    card.deletedAt ||
    card.purged ||
    attachmentSummary(card)
  )
    return;
  return pixivArtworkId(card.url);
}

// URLからの照会は保存済みの画像とは別の許可。表示を解除した作品も除外する。
export function missingNicoThumbnail(
  card: Favorite,
  allowed: boolean,
  plugin: typeof nicoThumbnails | null = nicoThumbnails,
) {
  if (
    !allowed ||
    card.kind !== 'bookmark' ||
    card.pageImage !== undefined ||
    card.file ||
    card.pixiv ||
    card.deletedAt ||
    card.trashedAt ||
    card.purged ||
    attachmentSummary(card)
  )
    return;
  return plugin?.target(card.url);
}

// 一覧・詳細は同じ保存情報から候補を選ぶ。ここでは接続やカードの書き換えを行わない。
export function remoteCardThumbnails(card: Favorite, access: ThumbnailAccess): string[] {
  if (card.trashedAt || card.deletedAt || card.purged || attachmentSummary(card)) return [];
  if (card.kind === 'post') {
    const image = access.x && xThumbnail(card);
    return image ? [image] : [];
  }
  if (card.file || card.pageImage === '' || card.pixiv?.coverCleared) return [];

  // phixivには保存済みの1枚目だけを指定する。作品番号しかないときは照会しない。
  // 公式プレビューを予備に使うかどうかも、端末での表示設定だけで決める。
  const artwork = pixivArtworkId(card.url);
  if (artwork) {
    const urls = access.linked ? pixivPreviewUrls(artwork, card.pixiv?.previewUrl) : [];
    // 旧カードでは表紙の画像情報がpageImageだけにある。AI共有の判定には使わない。
    const path =
      access.phixiv === true &&
      phixivDisplayId(card) &&
      (phixivImagePath(card) ?? pixivMasterPath(artwork, card.pageImage));
    const src = path && phixivLink(card.url, true, true, path).phixivImageUrl;
    return src ? [src, ...urls] : urls;
  }

  const page = access.web && savedPageThumbnail(card);
  if (page) return [page];
  if (!access.linked) return [];

  const direct = !card.social && !card.pixiv && directImageLink(card.url);
  return direct ? [direct] : [];
}
