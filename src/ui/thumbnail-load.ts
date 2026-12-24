import { savedPreview } from '../lib/reading-copy';
import { readingLabel } from '../lib/reading-labels';
import type { Favorite } from '../lib/types';
import { button, el } from './elements';

// 描き直しや詳細表示だけでは通信エラーを繰り返さない。URLは保存しない。
const failed = new Map<string, number>();
function rememberFailure(src: string) {
  if (failed.size >= 128) failed.delete(failed.keys().next().value!);
  failed.set(src, Date.now() + 60_000);
}

export const recentlyFailed = (src: string) => (failed.get(src) ?? 0) > Date.now();

export function thumbnailFailure(retry?: () => void) {
  // img の error ではステータスコードやリンク切れを判別できない。
  const notice = el('span', 'thumbnail-failure');
  notice.append(el('span', '', navigator.onLine ? readingLabel.missing() : readingLabel.offline()));
  if (retry) {
    const action = button(readingLabel.retryImage(), 'button secondary', retry);
    action.addEventListener('click', (event) => event.stopPropagation());
    notice.append(action);
  }
  return notice;
}

export function thumbnailLoader(
  card: Favorite,
  urls: readonly string[],
  image: HTMLImageElement,
  unavailable: (retry: () => void) => void,
  allowed: (src: string) => boolean = () => true,
) {
  let index = 0;
  function retry() {
    for (const url of urls) failed.delete(url);
    index = 0;
    void start();
  }

  function next() {
    if (!image.isConnected) return;
    while (index < urls.length) {
      const src = urls[index++];
      if (!allowed(src)) continue;
      const remote = !src.startsWith('data:');
      // オフライン表示でもブラウザ内に画像が残っていることがある。
      if (remote && recentlyFailed(src)) continue;
      image.onerror = () => {
        if (!image.isConnected) return;
        if (remote) rememberFailure(src);
        next();
      };
      image.src = src;
      return;
    }
    unavailable(retry);
  }

  async function start() {
    if (!image.isConnected) return;
    const local = urls[0]?.startsWith('data:') ? undefined : await savedPreview(card, urls);
    if (!image.isConnected) return;
    if (!local || !urls.some(allowed)) return next();
    image.onerror = next;
    image.src = local;
  }
  return start;
}
