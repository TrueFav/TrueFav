// 記事・画像の配信元は架空。ブラウザ内だけで応答し、外へ問い合わせない。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const origin = 'https://truefav.invalid';
const article = 'https://reading.example.org/tea';
const picture = 'https://images.example.org/tea.webp';
const desktop = { width: 1366, height: 900 };
const mobile = process.env.TRUEFAV_MOBILE_HTML;
const image = Buffer.from(
  'UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoIAAgAAgA0JaACdLoB+AADsAD+8MQL/yC5YXXI1/8gP+QH/ID/+PIAAAA=',
  'base64',
);

async function check(page, app, mode) {
  const phone = mode === 'mobile';
  const calls = [];
  const errors = [];
  let show = false;
  let permit = false;
  page.setDefaultTimeout(6500);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https?:/, (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin) {
      const path = url.pathname.slice(1) || 'index.html';
      if (!/^(?:(?:assets|icons)\/)?[\w-][\w.-]*$/.test(path)) return route.abort();
      return route.fulfill({
        path: phone ? mobile : resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist', path),
      });
    }
    if (req.headers().referer || req.headers().cookie) errors.push('Referrer or cookie');
    calls.push(url.href);
    const headers = { 'Access-Control-Allow-Origin': '*' };
    if (url.href === picture) {
      if (req.resourceType() === 'image' ? !show : !permit) return route.fulfill({ status: 403, headers });
      return route.fulfill({ body: image, contentType: 'image/webp', headers });
    }
    if (url.href === article)
      return route.fulfill({
        body:
          '<article><p>' +
          'Tea by the window. '.repeat(30) +
          '</p><img src="https://example.org/unused"></article>',
        contentType: 'text/html',
        headers,
      });
    errors.push('Unexpected connection: ' + url.href);
    return route.abort();
  });
  await page.goto(app);
  await page.locator(phone ? '#thumbnail-summary' : '.empty-state').waitFor();
  await page.evaluate(
    async ([url, pageImage]) => {
      if (document.querySelector('#thumbnail-summary')) localStorage.setItem('mobile-thumbnails:main', '1');
      const savedAt = '2026-01-01T12:00:00.000Z';
      await new Promise((resolve, reject) => {
        const open = indexedDB.open('truefav');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('posts', 'readwrite');
          tx.objectStore('posts').put({
            id: 'web-' + '1'.repeat(64),
            url,
            kind: 'bookmark',
            title: 'Reading',
            savedAt,
            updatedAt: savedAt,
            text: 'Preview',
            tags: [],
            pageImage,
          });
          tx.oncomplete = resolve;
          tx.onabort = () => reject(tx.error);
          db.close();
        };
      });
    },
    [article, picture],
  );
  await page.reload();
  const open = () => page.locator(phone ? '#cards article .open' : '.card-detail-open').click();
  const detail = page.locator('.offline-reading');
  const failed = page.locator(phone ? '#cards .thumbnail-failure' : '.post-card .thumbnail-failure');
  await failed.waitFor();
  if (phone) await open();
  const retry = phone ? page.locator('.card-detail .thumbnail-failure button') : failed.locator('button');
  await retry.waitFor();
  assert.deepEqual(calls, [picture]);
  show = true;
  await retry.click();
  await page.waitForFunction(
    (s) => document.querySelector(s)?.naturalWidth === 8,
    phone ? '.card-detail .remote-thumbnail' : '.page-image-preview img',
  );
  if (!phone) await open();
  await detail.locator('summary').click();
  assert.deepEqual(calls, [picture, picture]);
  await detail.locator('.offline-article').click();
  await detail.locator('.offline-text').waitFor();
  await detail.locator('.offline-image').click();
  await detail.locator('.offline-status button').waitFor();
  assert.equal(await detail.locator('.offline-content img').count(), 0);
  permit = true;
  await detail.locator('.offline-status button').click();
  await detail.locator('.offline-content img').waitFor();
  assert.deepEqual(calls, [picture, picture, article, picture, picture]);
  calls.length = 0;
  await page.context().setOffline(true);
  await page.reload();
  await open();
  await detail.locator('summary').click();
  await page.waitForFunction(() => document.querySelector('.offline-content img')?.naturalWidth > 0);
  assert.match(await detail.locator('.offline-text').textContent(), /Tea by the window/);
  assert(await detail.evaluate((node) => node.scrollWidth <= node.clientWidth + 1));
  assert.deepEqual(calls, []);
  await detail.locator('.offline-remove').click();
  await detail.locator('.offline-article').waitFor();
  assert.equal(await detail.locator('.offline-content img').count(), 0);
  assert.equal(await detail.locator('.offline-text').count(), 0);
  assert.deepEqual(calls, []);
  assert.deepEqual(errors, []);
  console.log('PASS', mode, 'image failure, retry, text, CORS, offline photo and article, local removal');
}

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME || undefined,
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  for (const mode of mobile ? ['mobile'] : ['web']) {
    const page = await browser.newPage({
      viewport: mobile ? { width: 320, height: 700 } : desktop,
      locale: 'ja-JP',
      isMobile: !!mobile,
      hasTouch: !!mobile,
      colorScheme: 'dark',
      serviceWorkers: 'block',
    });
    await check(page, origin, mode);
  }
} finally {
  await browser.close();
}
if (!mobile) {
  const extension = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), desktop);
  try {
    const worker = extension.serviceWorkers()[0] ?? (await extension.waitForEvent('serviceworker'));
    await check(await extension.newPage(), new URL('/index.html', worker.url()).href, 'extension');
  } finally {
    await extension.close();
  }
}
