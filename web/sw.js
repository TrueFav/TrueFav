// オフライン用に保存するのは、ビルド時に指定した画面のファイルだけ。
// カードの内容や共有 URL、認証の応答はここに保存しない。
const scope = self.registration.scope;
const prefix = 'truefav:' + scope + ':';
const cacheName = prefix + __REVISION__;
const assets = __SHELL__.map((path) => new URL(path, scope).href);
const index = new URL('index.html', scope).href;
const shareTarget = new URL('share-target', scope).href;

self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      await cache.addAll(assets.map((url) => new Request(url, { cache: 'reload' })));
    })(),
  ),
);

// 初回インストールや更新の検出だけでは、開いている画面の版を切り替えない。
// 同じホストにある別のサイトからのメッセージでも更新を開始しない。
self.addEventListener('message', (event) => {
  if (event.data === 'truefav:site-icons') {
    event.ports[0]?.postMessage(true);
    return;
  }
  if (event.data !== 'truefav:apply-update' || event.source?.type !== 'window') return;
  const page = new URL(event.source.url);
  page.search = page.hash = '';
  if (page.href !== scope && page.href !== index) return;
  event.waitUntil(self.skipWaiting());
});

// 新しい版の準備ができてから、このアプリの古いキャッシュだけを削除する。
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  ),
);

// 共有された URL やタイトルは # 以降に入れると、配信元に送らずに画面へ渡せる。
async function receiveShare(request) {
  const dest = new URL(index);
  dest.hash = 'share=';

  try {
    const data = await request.formData();
    const params = new URLSearchParams({
      share: data.get('url') || '',
      title: data.get('title') || '',
      text: data.get('text') || '',
    });
    if (params.toString().length < 60000) dest.hash = params.toString();
  } catch {
    /* 形式に問題があることは共有先の画面で知らせる。 */
  }

  return Response.redirect(dest.href, 303);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method === 'POST' && req.url === shareTarget) {
    event.respondWith(receiveShare(req));
    return;
  }

  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  url.hash = '';

  // 画像としてのみ表示する。配信先への転送時もCookieや参照元は送らず、アプリには保存しない。
  if (
    req.destination === 'image' &&
    req.mode === 'no-cors' &&
    url.protocol === 'https:' &&
    url.href === url.origin + '/favicon.ico' &&
    url.origin !== self.location.origin
  ) {
    event.respondWith(
      fetch(req, {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'force-cache',
      }),
    );
    return;
  }

  // 認証後の画面を開くときも、配信元へのリクエストには認証用のパラメーターを含めない。
  if (req.mode === 'navigate') url.search = '';
  const key = url.href === scope ? index : url.href;
  if (!assets.includes(key)) return;

  event.respondWith(caches.open(cacheName).then(async (cache) => (await cache.match(key)) || fetch(key)));
});
