// Xは画像の読み込みや横幅の変化に応じて高さを再通知する。
// 投稿自体や他のイベントは扱わず、そのカードの表示領域だけを調整する。
export function xEmbedHeight(event: Pick<MessageEvent, 'origin' | 'source' | 'data'>, sender: Window | null) {
  if (!sender || event.source !== sender || event.origin !== 'https://platform.twitter.com') return;
  const message = event.data?.['twttr.embed'];
  if (message?.method !== 'twttr.private.resize' || !Array.isArray(message.params)) return;
  const height = message.params[0]?.height;
  if (typeof height !== 'number' || !Number.isFinite(height) || height < 50 || height > 12000) return;
  return Math.ceil(height);
}
