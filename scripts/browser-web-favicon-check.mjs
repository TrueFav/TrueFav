// node scripts/browser-web-favicon-check.mjs [Web版フォルダー]
// 配布用のSWをローカルで起動。外部の宛先は画像も含めて試験内で処理し、実サイトに接続しない。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve } from 'node:path';
import { chromium } from 'playwright';

const root = resolve(process.argv[2] || process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const png = await readFile(resolve(root, 'icons/180.png'));
const iconUrl = 'https://garden.example.org/favicon.ico';
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};
const server = createServer(async (req, res) => {
  try {
    if (req.method !== 'GET' || req.headers.host !== '127.0.0.1:' + server.address().port) throw Error();
    const name = /^\/((?:(?:assets|icons)\/)?[\w-]+\.\w+)$/.exec(req.url)?.[1];
    const type = name && mime[extname(name)];
    if (!type) throw Error();
    const body = await readFile(resolve(root, name));
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});

const items = [
  ['https://garden.example.org/park?q=flower#here', '庭園の散歩道'],
  ['https://localhost/private', '端末内'],
  ['https://login.example.org/oauth/callback?code=fiction', 'ログイン'],
  ['https://drive.google.com/file/d/sample123/view', '地図.pdf'],
  ['https://www.pixiv.net/artworks/456', '窓辺の絵', { pixiv: { coverCleared: true } }],
  // 最後の一般サイトを、描画される60件の範囲内で画面から十分に離す。
  ...Array.from({ length: 42 }, (_, i) => ['https://localhost/n/' + i, '下書き ' + i]),
  ['https://distant.example.org/harbor', '画面外のカード'],
].map(([url, title, extra], i) => {
  const savedAt = new Date(Date.UTC(2026, 4, 20, 14, 59 - i)).toISOString();
  return {
    id: 'web-' + createHash('sha256').update(url).digest('hex'),
    kind: 'bookmark',
    url,
    title,
    text: '',
    tags: [],
    savedAt,
    updatedAt: savedAt,
    ...extra,
  };
});

async function records(page, seed) {
  return page.evaluate(
    (entries) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('truefav');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('posts', entries ? 'readwrite' : 'readonly');
          const store = tx.objectStore('posts');
          for (const entry of entries ?? []) store.put(entry);
          const read = store.getAll();
          tx.oncomplete = () => resolve(read.result);
          tx.onabort = () => reject(tx.error);
          db.close();
        };
      }),
    seed,
  );
}

const avatar = (page, i) =>
  page
    .locator('.post-grid .bookmark-card')
    .filter({
      has: page.locator(`input[value="${items.at(i).id}"]`),
    })
    .locator('.avatar.page-icon');
const setting = (page) => page.locator('input[name="truefav-web-site-icons"]');
async function advanced(page) {
  if (!(await page.locator('.settings-button').isVisible()))
    await page.locator('.breadcrumbs button').first().click();
  await page.locator('.settings-button').click();
  await page.locator('#settings-tab-advanced').click();
  await setting(page).waitFor();
}

async function check(browser, origin, later, worker = true) {
  const context = await browser.newContext({
    locale: 'ja-JP',
    viewport: { width: worker ? 1280 : 390, height: 1024 },
    serviceWorkers: worker ? 'allow' : 'block',
  });
  context.setDefaultTimeout(12000);
  const errors = [];
  const requests = [];
  let enabled = false;
  try {
    await context.addCookies([
      {
        name: 'fixture',
        value: 'not-for-icons',
        url: iconUrl,
        secure: true,
        sameSite: 'None',
      },
    ]);
    context.on('weberror', (error) => errors.push(error.error().message));
    await context.route('**/*', async (route) => {
      const req = route.request();
      const url = req.url();
      if (new URL(url).origin === origin) return route.continue();
      if (!enabled || url !== iconUrl || req.method() !== 'GET') {
        errors.push(req.method() + ' ' + url);
        return route.abort();
      }
      const headers = await req.allHeaders();
      if (headers.cookie || headers.authorization || headers.referer) errors.push('認証情報または参照元');
      requests.push({ url, worker: !!req.serviceWorker() });
      // 通常はCORSなし。ワーカーが使えないときだけ読み取りを許可した配信元を試す。
      return route.fulfill({
        contentType: 'image/png',
        body: png,
        headers: worker ? {} : { 'Access-Control-Allow-Origin': '*' },
      });
    });
    const open = async () => {
      const page = await context.newPage();
      // Playwrightはページの /favicon.ico をルート処理より前に中止するため、ワーカーなしの経路だけfetchを模擬する。
      if (!worker) {
        await page.exposeFunction('checkIconRequest', (url, credentials, referrer, redirect) => {
          if (
            !enabled ||
            url !== iconUrl ||
            credentials !== 'omit' ||
            referrer !== 'no-referrer' ||
            redirect !== 'error'
          )
            errors.push(url);
          requests.push({ worker: false, url });
          return png.toString('base64');
        });
        await page.addInitScript(() => {
          const original = window.fetch;
          window.fetch = async (url, options) => {
            if (!String(url).endsWith('/favicon.ico')) return original(url, options);
            const bytes = await window.checkIconRequest(
              url,
              options.credentials,
              options.referrerPolicy,
              options.redirect,
            );
            return new Response(
              Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0)),
              { headers: { 'Content-Type': 'image/png' } },
            );
          };
        });
      }
      await page.goto(origin + '/index.html');
      if (worker) await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
      return page;
    };
    const page = await open();
    await page.locator('.empty-state').waitFor();
    const before = await records(page, items);
    await page.reload();
    await avatar(page, 0).waitFor();
    const start = page.locator('#web-site-icons-start input[type=checkbox]');
    await start.waitFor();
    assert.ok(await start.isChecked());
    await mkdir('test-results/favicon', { recursive: true });
    await page.screenshot({
      path: 'test-results/favicon/favicon-start-' + page.viewportSize().width + '.png',
    });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    assert.deepEqual(errors, []);
    assert.equal(await page.locator('img.library-favicon').count(), 0);
    if (later) {
      await page.locator('#web-site-icons-later').click();
      await start.waitFor({ state: 'hidden' });
      assert.equal(await page.locator('img.library-favicon').count(), 0);
      await advanced(page);
      assert.equal(await setting(page).isChecked(), false);
    } else {
      enabled = true;
      await page.locator('#web-site-icons-apply').click();
      const image = avatar(page, 0).locator('img.library-favicon');
      await avatar(page, 0).scrollIntoViewIfNeeded();
      await image.waitFor();
      await image.evaluate((img) => img.decode());
      await avatar(page, 0).locator('img.library-favicon.loaded').waitFor();
      assert.ok(await image.isVisible());
      assert.deepEqual(requests, [{ worker, url: iconUrl }], '保存先のルートの画像だけを取得');
      for (const i of [1, 2, 3, 4]) {
        await avatar(page, i).scrollIntoViewIfNeeded();
        assert.equal(await avatar(page, i).locator('img.library-favicon').count(), 0, items[i].title);
      }
      assert.ok(await avatar(page, 4).locator('.service-icon[data-service=pixiv]').isVisible());
      assert.ok(await avatar(page, -1).evaluate((el) => el.getBoundingClientRect().top > innerHeight));
      assert.deepEqual(errors, []);
      await advanced(page);
      assert.ok(await setting(page).isChecked());
      await setting(page).uncheck();
      await image.waitFor({ state: 'detached' });
      enabled = false;
    }
    await page.close();
    const reopened = await open();
    await avatar(reopened, 0).waitFor();
    assert.equal(await reopened.locator('img.library-favicon').count(), 0);
    await advanced(reopened);
    assert.equal(await setting(reopened).isChecked(), false);
    assert.deepEqual(await records(reopened), before);
    assert.deepEqual(errors, []);
    console.log(
      'PASS Web favicon:',
      later
        ? 'later remains off'
        : (worker ? 'SW' : 'CORS') + ', opt-in, no cookies/referrer, exclusions, disable and reopen',
    );
  } finally {
    await context.close();
  }
}

let browser;
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({
    executablePath: process.env.TRUEFAV_CHROME,
    proxy: { server: 'http://127.0.0.1:1', bypass: '127.0.0.1' },
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  });
  await check(browser, origin, false);
  await check(browser, origin, true);
  await check(browser, origin, false, false);
} finally {
  await browser?.close();
  server.close();
}
