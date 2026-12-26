import { mountWidget as niconico } from '../niconico/widget';
import { mountWidget as reddit } from '../reddit/widget';
import { mountWidget as threads } from '../threads/widget';
import { widgetAdapters } from './widgets';

// このファイルだけを権限・保存領域のない専用HTMLに束ねる。親には表示寸法だけを伝える。
function start() {
  if (window.top === window || window.origin !== 'null') return;
  let href;
  try {
    href = decodeURIComponent(location.hash.slice(1));
  } catch {
    return;
  }
  const mount = { niconico, reddit, threads };
  for (const match of widgetAdapters) {
    const target = match(href);
    if (!target || target.mode !== 'widget' || target.url !== href) continue;
    const host = document.querySelector('main');
    if (host && target.network in mount) {
      mount[target.network as keyof typeof mount](target, host);
      if (typeof ResizeObserver !== 'undefined') {
        new ResizeObserver(([entry]) => {
          const height = Math.ceil(entry.contentRect.height);
          if (height >= 50 && height <= 12000 && height !== window.innerHeight)
            parent.postMessage({ truefavWidgetHeight: height }, '*');
        }).observe(host);
      }
    }
    break;
  }
}
start();
