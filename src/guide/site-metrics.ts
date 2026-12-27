import { siteOrigin, type PageInfo, type PublicAction } from './analytics-events';

declare const __TRUEFAV_GA4_ID__: string;
declare const __TRUEFAV_METRICS_ORIGIN__: string;

// Google タグが読み戻す値は、この枠を閉じると消える。ブラウザの Cookie は読み書きしない。
function usePageOnlyCookies() {
  const values = new Map<string, string>();
  Object.defineProperty(document, 'cookie', {
    get: () => Array.from(values.values()).join('; '),
    set(line: string) {
      const pair = line.split(';')[0];
      const name = pair.split('=')[0];
      if (!/^_ga(?:_[A-Za-z0-9]+)?$/.test(name)) return;
      if (pair === name + '=' || pair === name + '=deleted') values.delete(name);
      else values.set(name, pair);
    },
  });
}

// 同意後に親から渡された列挙値だけを使う。枠を単独で開いても計測は開始しない。
function measure({ page, source }: PageInfo, port: MessagePort) {
  usePageOnlyCookies();
  const id = __TRUEFAV_GA4_ID__;
  const dataLayer: unknown[] = [];
  Object.assign(window, { dataLayer });
  function gtag(..._args: unknown[]) {
    dataLayer.push(arguments);
  }
  const context = { ...page, page_referrer: '', source_group: source };
  // タグの初期化時にも、枠自身を閲覧として数えない。
  gtag('set', 'send_page_view', false);
  gtag('consent', 'default', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'granted',
  });
  gtag('set', 'ads_data_redaction', true);
  gtag('set', { ...context, allow_google_signals: false, allow_ad_personalization_signals: false });
  gtag('js', new Date());
  gtag('config', id, {
    ...context,
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    // ページをまたぐ識別子は使わない。
    client_id: crypto.randomUUID(),
    cookie_expires: 0,
    cookie_update: false,
  });
  gtag('event', 'page_view', context);
  port.onmessage = ({ data }: MessageEvent<PublicAction | 'leaving'>) => {
    if (!data) return;
    // 遷移時に枠が先に破棄される場合に備え、枠内にだけ終了を伝える。リンクの移動は待たせない。
    if (data === 'leaving') {
      window.dispatchEvent(new PageTransitionEvent('pagehide'));
      return;
    }
    const fields = data.name === 'style_view' ? { ...context, style_id: data.style } : context;
    gtag('event', data.name, fields);
  };
  const tag = document.createElement('script');
  tag.referrerPolicy = 'no-referrer';
  tag.async = true;
  tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + id;
  document.head.append(tag);
}

if (
  window.origin === __TRUEFAV_METRICS_ORIGIN__ &&
  window.parent !== window &&
  window.parent === window.top
) {
  window.addEventListener('message', function init(event: MessageEvent<PageInfo>) {
    if (event.origin !== siteOrigin || event.source !== parent || !event.ports[0]) return;
    window.removeEventListener('message', init);
    measure(event.data, event.ports[0]);
  });
}
