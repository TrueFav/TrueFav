import type { EmbedTarget } from '../integrations/embeds/contract';
import { el } from './elements';
import { embedLabel } from './embed-text';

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
