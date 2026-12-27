import { setupAnalyticsChoice } from './analytics-choice';
import {
  linkClick,
  publicPage,
  sourceGroup,
  styleView,
  type PageInfo,
  type PublicAction,
} from './analytics-events';

declare const __TRUEFAV_METRICS_ORIGIN__: string;

// このサイトと同じオリジンには保存済みカードがある。外部のタグは必ず隔離した枠で実行する。
function start(info: PageInfo) {
  const origin = __TRUEFAV_METRICS_ORIGIN__;
  if (origin === location.origin) return;
  const frame = document.createElement('iframe');
  frame.hidden = true;
  // 別サイト自身のオリジンは維持する。対応ブラウザでは枠の保存領域も一時的なものにする。
  frame.sandbox.add('allow-scripts', 'allow-same-origin');
  frame.setAttribute('credentialless', '');
  frame.referrerPolicy = 'no-referrer';
  frame.src = origin + '/site-metrics.html';
  const { port1, port2 } = new MessageChannel();
  frame.addEventListener('load', () => frame.contentWindow?.postMessage(info, origin, [port2]), {
    once: true,
  });
  document.body.append(frame);

  const seen = new Set<string>();
  function send(action: PublicAction, leaving = false) {
    if (!action) return;
    const key = action.name === 'style_view' ? action.style : action.name;
    if (seen.has(key)) return;
    seen.add(key);
    port1.postMessage(action);
    if (leaving) port1.postMessage('leaving');
  }
  function click(event: MouseEvent) {
    if (!event.isTrusted || !(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>('a[href]');
    if (!link) return;
    const leavesPage =
      !event.defaultPrevented &&
      (!link.target || link.target === '_self') &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      !event.altKey;
    send(linkClick(new URL(link.href)), leavesPage);
  }
  function view() {
    if (location.pathname.startsWith('/guide/')) send(styleView(location.hash));
  }
  view();
  window.addEventListener('hashchange', view);
  document.addEventListener('click', click, true);

  return () => {
    window.removeEventListener('hashchange', view);
    document.removeEventListener('click', click, true);
    port1.close();
    port2.close();
    frame.remove();
  };
}

const page = publicPage(new URL(location.href));
if (page && window === window.top) {
  let stop: (() => void) | undefined;
  function disable() {
    stop?.();
    stop = undefined;
  }
  window.addEventListener('pagehide', disable);
  setupAnalyticsChoice((allowed) => {
    if (!allowed) disable();
    else if (page) stop ??= start({ page, source: sourceGroup(document.referrer) });
  });
}
