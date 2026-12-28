import { mediaPost } from '../../lib/social';
import type { PlayerState } from '../embeds/contract';

type PlayerMessage = Pick<MessageEvent, 'origin' | 'source' | 'data'>;

// https://developers.tiktok.com/docs/en/embed-player
// 準備完了後に投稿の取得に失敗する場合がある。再生開始とは分けて扱う。
export function tiktokPlayerEvent(event: PlayerMessage, sender: Window | null): PlayerState | undefined {
  if (!sender || event.source !== sender || event.origin !== 'https://www.tiktok.com') return;
  const message = event.data;
  if (message?.['x-tiktok-player'] !== true) return;
  if (message.type === 'onPlayerReady') return 'ready';
  if (message.type === 'onStateChange') {
    if (message.value === 1) return 'playing';
    // 初期化・終了・一時停止・バッファリング。再開通知があれば解放予約を取り消す。
    if ([-1, 0, 2, 3].includes(message.value)) return 'inactive';
  }
  if (message.type !== 'onPlayerError') return;

  // 自動再生の失敗 (3002) だけなら、利用者が再生できるので枠を残す。
  // 2005 などの通知だけでは、アクセス制限かどうかを判別できない。
  const code = message.value?.errorCode;
  if (!Number.isInteger(code) || code < 1000 || code >= 4000 || code === 3002) return;
  if (code === 1001) return 'invalid';
  if (code >= 2000 && code < 3000) return 'network';
  if (code === 3001) return 'playback';
  return 'unknown';
}

export function tiktokPlayerFailed(event: PlayerMessage, sender: Window | null) {
  const state = tiktokPlayerEvent(event, sender);
  return state !== undefined && state !== 'ready' && state !== 'playing' && state !== 'inactive';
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
