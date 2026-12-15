// 一覧の読み込みと、圧縮済みの記事本文検索を同じブラウザで計測する。実行前に npm run prepare:media を使う。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { origin, seedMedia } from './media-library.mjs';

const root = resolve(process.argv[2] || 'web-dist');
const total = 4000;
const withImages = 1000;
const browser = await chromium.launch({ headless: true, executablePath: process.env.TRUEFAV_CHROME });
try {
  const context = await browser.newContext({
    locale: 'ja-JP',
    serviceWorkers: 'block',
    viewport: { width: 1366, height: 900 },
  });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || !/^\/(?:assets\/|icons\/)?[\w.-]+$/.test(url.pathname)) return route.abort();
    if (url.pathname === '/fixture')
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Trial</title>' });
    return route.fulfill({ path: resolve(root, url.pathname.slice(1)) });
  });

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(60000);
  const cdp = await context.newCDPSession(page);
  async function heapMiB() {
    // 比較するのは回収後にページが保持するJSヒープ。画像のデコード領域やプロセス全体は含まない。
    await cdp.send('HeapProfiler.collectGarbage');
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    return Math.round((usedSize / 1048576) * 10) / 10;
  }

  const url = origin + '/index.html';
  await page.goto(url);
  await page.locator('.empty-state').waitFor();
  const stats = await seedMedia(page, total, withImages);

  // データ投入用ページを離れてから、対象ページで読み込み回数を記録する。
  await page.addInitScript(() => {
    const get = IDBObjectStore.prototype.get;
    window.bodyReads = 0;
    IDBObjectStore.prototype.get = function (key) {
      if (this.name === 'meta' && String(key).startsWith('article-body:')) window.bodyReads++;
      return get.call(this, key);
    };
  });
  await page.goto(url);
  const result = await page.evaluate(async () => {
    const wait = async (test) => {
      const start = performance.now();
      while (!test()) {
        if (performance.now() - start > 60000) throw Error('Timed out');
        await new Promise((done) => requestAnimationFrame(done));
      }
    };
    await wait(() => document.querySelectorAll('.post-grid .post-card').length === 60);
    return Math.round(performance.now());
  });
  assert.equal(await page.locator('.attached-preview').count(), 60);
  await page.waitForFunction(() => document.querySelector('.attached-preview img')?.naturalWidth === 400);
  const heap = await heapMiB();
  const count = () =>
    page
      .locator('.result-label strong')
      .textContent()
      .then((t) => Number(t.replace(/,/g, '')));
  assert.equal(await count(), total);
  const covers = await page.locator('.attached-preview img[src]').count();
  await page.locator('.attached-preview').first().click();
  await page.locator('.attached-viewer img').waitFor();
  assert.equal(await page.locator('.attached-count').textContent(), '2 / 2');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.locator('.attached-count').textContent(), '1 / 2');
  await page.keyboard.press('Escape');

  async function measure(narrow, expected) {
    const time = await page.evaluate(async (narrow) => {
      window.bodyReads = 0;
      const start = performance.now();
      if (narrow) {
        [...document.querySelectorAll('.tag-nav-item')]
          .find((item) => item.textContent.includes('散歩'))
          .click();
      } else {
        const search = document.querySelector('input[type=search]');
        search.value = '水車小屋';
        search.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const grid = document.querySelector('.post-grid');
      if (!narrow && !grid.hasAttribute('aria-busy')) throw Error('検索が始まりませんでした。');
      while (grid.hasAttribute('aria-busy')) {
        if (performance.now() - start > 60000) throw Error('Timeout');
        await new Promise((done) => requestAnimationFrame(done));
      }
      await new Promise((done) => requestAnimationFrame(done));
      return Math.round(performance.now() - start);
    }, narrow);
    assert.equal(await count(), expected);
    assert.ok((await page.locator('.post-card').first().textContent()).includes('水車小屋'));
    return { time, reads: await page.evaluate(() => window.bodyReads), heap: await heapMiB() };
  }
  const all = await measure(false, total);
  const filtered = await measure(true, total / 5);
  assert.equal(all.reads, total);
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      version: browser.version(),
      total,
      images: withImages * 2,
      ...stats,
      open: result,
      heap,
      covers,
      all,
      filtered,
    }),
  );
  if (!process.argv[2]) {
    assert.ok(covers > 0 && covers < 60);
    assert.equal(filtered.reads, 0);

    // 画面から遠ざかった表紙を取り除き、上へ戻ったときに同じ画像を再び開ける。
    const first = page.locator('.attached-preview').first();
    await first.locator('img').waitFor();
    const src = await first.locator('img').getAttribute('src');
    await page.locator('.attached-preview').last().scrollIntoViewIfNeeded();
    await first.locator('img').waitFor({ state: 'detached' });
    await first.scrollIntoViewIfNeeded();
    await first.locator('img').waitFor();
    assert.equal(await first.locator('img').getAttribute('src'), src);
    assert.deepEqual(errors, []);
  }
} finally {
  await browser.close();
}
