import { mediaPost } from '../../lib/social';

// https://developers.tiktok.com/doc/embed-player
// 正規化済みの投稿番号だけをプレーヤーへ渡す。短縮 URL は外部に問い合わせずそのまま開けるよう残す。
export function tiktokPlayer(href: string) {
  const item = mediaPost(href);
  if (item?.network !== 'tiktok') return;
  const id = item.url.split('/').at(-1);
  return {
    url: item.url,
    video: item.mediaType === 'video',
    src: 'https://www.tiktok.com/player/v1/' + id + '?autoplay=0&description=1&music_info=1',
  };
}
