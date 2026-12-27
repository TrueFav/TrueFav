import { mediaPost } from '../../lib/social';

// 公式プレーヤーは準備完了後でも、投稿を取得できないとアプリへの案内に切り替わる。
// 自動再生の失敗 (3002) だけなら、利用者が再生できるので枠を残す。
export function tiktokPlayerFailed(
  event: Pick<MessageEvent, 'origin' | 'source' | 'data'>,
  sender: Window | null,
) {
  if (!sender || event.source !== sender || event.origin !== 'https://www.tiktok.com') return false;
  const message = event.data;
  if (message?.['x-tiktok-player'] !== true || message.type !== 'onPlayerError') return false;
  const code = message.value?.errorCode;
  return Number.isInteger(code) && code >= 1000 && code < 4000 && code !== 3002;
}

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
