import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { fetchPageImage, normalizePageImage, pageImageTarget, readPageImage } from '../src/lib/page-image';

const page = 'https://news.example.org/weekly/start?p=12#section';
const cover = 'https://cdn.example.org/cover.png?w=900&q=85';
const headers = { 'Content-Type': 'text/html; charset=UTF-8' };

function fixture(t: TestContext) {
  const win = new Window({ url: page });
  const doc = win.document as unknown as Document;
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else Reflect.deleteProperty(globalThis, 'document');
    return win.happyDOM.close();
  });
  return doc;
}

test('ページ画像は一般のHTTPSページに限り、SNSや共有ファイル、認証用URLを自動取得しない', () => {
  assert.equal(pageImageTarget(page)?.href, page.split('#')[0]);
  assert.ok(pageImageTarget('https://example.org/index.html'));
  for (const value of [
    'file:///test.txt',
    'http://news.example.org/',
    'https://localhost/',
    'https://127.1/',
    'https://[::1]/',
    'https://user@news.example.org/',
    'https://admin.local/',
    'https://server.example.org:8443/',
    'https://drive.google.com/file/d/demo/view',
    'https://www.dropbox.com/s/abc/doc',
    'https://1drv.ms/f/demo',
    'https://example.org/archive/file.pdf',
    'https://x.com/u/status/123',
    'https://mobile.twitter.com/',
    'https://bsky.app/profile/test',
    'https://www.youtube.com/shorts/abc',
    'https://youtu.be/abc',
    'https://m.instagram.com/p/post',
    'https://social.example.org/@user/123',
    'https://social.example.org/notes/abc',
    'https://example.org/logout',
    'https://example.org/?access_%74oken=secret',
    'https://example.org/?code=x',
  ]) {
    assert.equal(pageImageTarget(value), undefined, value);
    assert.equal(normalizePageImage(value, cover), undefined, value);
    assert.equal(normalizePageImage(value, ''), undefined, value);
  }
});

test('画像URLはリサイズ指定と明示的な棄却を保ち、危険な取り込み値は無視する', () => {
  assert.equal(normalizePageImage(page, cover + '#fragment'), cover);
  assert.equal(normalizePageImage(page, ''), '');
  for (const value of [
    false,
    {},
    ' ',
    page,
    'data:image/png;base64,AAAA',
    'javascript:void(0)',
    '../cover.jpg',
    'http://cdn.example.org/photo',
    'https://192.168.1.1/image',
    'https://user@cdn.example.org/image',
    'https://docs.google.com/image',
    cover + '&X-Amz-Signature=secret',
    cover + 'a'.repeat(4096),
  ])
    assert.equal(normalizePageImage(page, value), undefined);
});

test('開いたページのheadからOG画像を優先し、相対パスを解決する。移動済みのタブは無視する', (t) => {
  const doc = fixture(t);
  doc.head.innerHTML =
    '<base href="/assets/"><meta name="twitter:image" content="social.png">' +
    '<meta property="og:image" content="http://example.org/insecure.jpg">' +
    '<meta property="OG:IMAGE:SECURE_URL" content="cover.png">';
  assert.equal(readPageImage(null, page), 'https://news.example.org/assets/cover.png');
  assert.equal(readPageImage(null, 'https://other.example.org/'), undefined);
  doc.head.innerHTML = '<meta property="og:image:url" content="../photo.png">';
  assert.equal(readPageImage(doc, page), 'https://news.example.org/photo.png');
  doc.head.innerHTML =
    '<meta property="og:image" content="javascript:bad"><meta name="twitter:image:src" content="//cdn.example.org/a.png">';
  assert.equal(readPageImage(doc, page), 'https://cdn.example.org/a.png');
  doc.head.innerHTML = '';
  doc.body.innerHTML = '<meta property="og:image" content="/hidden.jpg">';
  assert.equal(readPageImage(doc, page), undefined);
});

test('Web版はCookie・参照元なしでHTMLだけを1回読み、headを越える前に取得を打ち切る', async (t) => {
  fixture(t);
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start(stream) {
      for (const chunk of [
        '<html><head><script>bad()</script><meta name="twitter:image" content="tw.jpg">',
        '<meta property="og:image" content="//cdn.example.org/cover.png?w=900&amp;q=85"></he',
        'ad><body><meta property="og:image" content="body.png"><img src="/other.jpg">',
      ]) {
        stream.enqueue(new TextEncoder().encode(chunk));
      }
    },
    cancel() {
      cancelled = true;
    },
  });
  const request = t.mock.method(globalThis, 'fetch', async () => new Response(body, { headers }));
  assert.equal(await fetchPageImage(page, new AbortController().signal), cover);
  assert.equal(cancelled, true);
  assert.equal(request.mock.callCount(), 1);
  const [url, options] = request.mock.calls[0].arguments;
  assert.equal(url, page.split('#')[0]);
  assert.equal(options?.credentials, 'omit');
  assert.equal(options?.referrerPolicy, 'no-referrer');
  assert.equal(options?.redirect, 'error');
  assert.equal(options?.mode, 'cors');
  assert.equal(options?.cache, 'no-store');
});

test('HTML以外、本文中、サイズ上限より先のタグ、読み取り拒否は画像候補にしない', async (t) => {
  fixture(t);
  const meta = '<meta property="og:image" content="/image.jpg">';
  const results = [
    new Response(meta),
    new Response(meta, { headers, status: 403 }),
    new Response('<head></head><body>' + meta, { headers }),
    new Response(' '.repeat(256 * 1024) + meta, { headers }),
  ];
  const request = t.mock.method(globalThis, 'fetch', async () => {
    const response = results.shift();
    if (!response) throw new TypeError('CORS');
    return response;
  });
  const signal = new AbortController().signal;
  assert.equal(await fetchPageImage('https://localhost/', signal), undefined);
  assert.equal(await fetchPageImage(page, AbortSignal.abort()), undefined);
  assert.equal(request.mock.callCount(), 0);
  for (let i = 0; i < 5; i++) assert.equal(await fetchPageImage(page, signal), undefined);
  assert.equal(request.mock.callCount(), 5);
});

test('途中でURLが変わると読み取りとリクエストを取り消し、途中まで読んだ画像は返さない', async (t) => {
  fixture(t);
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start(stream) {
      stream.enqueue(new TextEncoder().encode('<meta property="og:image" content="/img.jpg">'));
    },
    cancel() {
      cancelled = true;
    },
  });
  const request = t.mock.method(globalThis, 'fetch', async () => new Response(body, { headers }));
  const controller = new AbortController();
  const pending = fetchPageImage(page, controller.signal);
  await new Promise((resolve) => setTimeout(resolve, 0));
  controller.abort();
  assert.equal(await pending, undefined);
  assert.equal(cancelled, true);
  assert.equal(request.mock.calls[0].arguments[1]?.signal?.aborted, true);
});

test('応答が来なければ4秒で通信を中止する', async (t) => {
  fixture(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const request = t.mock.method(
    globalThis,
    'fetch',
    (_url: string, options: RequestInit) =>
      new Promise<Response>((_, reject) =>
        options.signal?.addEventListener('abort', () => reject(new Error('timeout'))),
      ),
  );
  const pending = fetchPageImage(page, new AbortController().signal);
  const signal = request.mock.calls[0].arguments[1]?.signal;
  t.mock.timers.tick(3999);
  assert.equal(signal?.aborted, false);
  t.mock.timers.tick(1);
  assert.equal(signal?.aborted, true);
  assert.equal(await pending, undefined);
});

test('ブラウザ外やオフライン時はURLを問い合わせない', async (t) => {
  const request = t.mock.method(globalThis, 'fetch', async () => new Response());
  const signal = new AbortController().signal;
  const doc = fixture(t);
  Object.defineProperty(globalThis, 'document', { configurable: true, value: undefined });
  assert.equal(await fetchPageImage(page, signal), undefined);
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else Reflect.deleteProperty(globalThis, 'navigator');
  });
  assert.equal(await fetchPageImage(page, signal), undefined);
  assert.equal(request.mock.callCount(), 0);
});
