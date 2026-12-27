import type { EmbedTarget } from '../integrations/embeds/contract';
import { tiktokPlayerFailed } from '../integrations/tiktok/player';
import { el } from './elements';
import { embedLabel } from './embed-text';

// iframe の load では、プレーヤー内の投稿取得や再生の成否は分からない。
export function watchPlayerFailure(
  network: EmbedTarget['network'],
  frame: HTMLIFrameElement,
  signal: AbortSignal,
  fail: () => void,
) {
  const host = frame.ownerDocument.defaultView;
  if (!host || network !== 'tiktok') return;
  const receive = (event: MessageEvent) => {
    if (!tiktokPlayerFailed(event, frame.contentWindow)) return;
    host.removeEventListener('message', receive);
    fail();
  };
  host.addEventListener('message', receive, { signal });
}

export function officialFrame(target: EmbedTarget, surface: 'web' | 'extension' | 'android') {
  const frame = el('iframe', 'embed-frame');
  frame.title = embedLabel(target);
  frame.referrerPolicy = target.network === 'youtube' ? 'strict-origin-when-cross-origin' : 'no-referrer';
  frame.allowFullscreen = !!target.video;
  frame.classList.toggle('embed-video', !!target.video);
  frame.setAttribute('allow', "autoplay 'none'; camera 'none'; microphone 'none'; geolocation 'none'");
  // 自前HTMLには同一生成元の権限を与えない。外部の公式フレームは固定の別オリジンのみ。
  frame.sandbox.add('allow-scripts');
  if (surface !== 'android') frame.sandbox.add('allow-popups', 'allow-popups-to-escape-sandbox');
  if (target.mode === 'widget') {
    frame.src = './embed.html#' + encodeURIComponent(target.url);
  } else {
    frame.sandbox.add('allow-same-origin');
    frame.src = target.src!;
  }
  return frame;
}
