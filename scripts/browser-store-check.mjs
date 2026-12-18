// 掲載候補には同梱デモだけを使う。普段のプロファイルや接続設定、外部サイトは開かない。
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const extension = process.argv.includes('--extension');
const folder = resolve(extension ? 'test-results/store-extension-ja' : 'test-results/store-ja');
const viewport = { width: 1280, height: 800 };
// 空のプロファイル名を渡すと、Playwrightが一時フォルダーを作り、終了時に片付ける。
const fixture = extension
  ? await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), viewport)
  : null;
const browser = fixture
  ? null
  : await chromium.launch({ headless: true, executablePath: process.env.TRUEFAV_CHROME });
try {
  const context =
    fixture ??
    (await browser.newContext({
      locale: 'ja-JP',
      timezoneId: 'Asia/Tokyo',
      viewport,
      deviceScaleFactor: 1,
      serviceWorkers: 'block',
      offline: true,
      reducedMotion: 'reduce',
    }));
  let origin = 'https://truefav-store.example';
  if (fixture) {
    await context.setOffline(true);
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    origin = 'chrome-extension://' + new URL(worker.url()).host;
  }
  const entry = origin + '/index.html?demo=1';

  const errors = [];
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (fixture && url.startsWith(origin + '/')) return route.continue();
    const { origin: site, pathname } = new URL(url);
    if (fixture || site !== origin || !/^\/(?:index\.html|(?:icons|assets)\/[\w.-]+)$/.test(pathname)) {
      errors.push('同梱ファイル以外へのリクエストがありました。');
      return route.abort();
    }
    return route.fulfill({ path: resolve('web-dist', pathname.slice(1)) });
  });
  const page = context.pages()[0] ?? (await context.newPage());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  page.setDefaultTimeout(10000);
  page.on('pageerror', (error) => errors.push(error.message));
  await mkdir(folder, { recursive: true });
  const grid = page.locator('.post-grid');
  const cards = grid.locator('.post-card');
  const example = (term) => page.locator('.demo-term').getByText(term, { exact: true });

  async function capture(name) {
    assert.equal(page.url(), entry);
    assert.equal(context.pages().length, 1);
    await page.mouse.move(1, 1);
    await page.evaluate(async () => {
      await document.fonts.ready;
      const visibleImages = [...document.images].filter((image) => {
        const rect = image.getBoundingClientRect();
        return rect.width > 0 && rect.bottom > 0 && rect.top < innerHeight && image.currentSrc;
      });
      await Promise.all(visibleImages.map((image) => image.decode()));
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    });
    assert.equal(await page.locator('.toast:visible').count(), 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    await page.screenshot({ path: resolve(folder, name + '.png'), animations: 'disabled' });
  }

  await page.goto(entry);
  await cards.nth(23).waitFor();
  assert.equal(await cards.count(), 24);
  await page.locator('.filter-row').getByText('画像', { exact: true }).click();
  await grid.getByText('旅のスケッチに使いたい配色', { exact: true }).first().waitFor();
  await page
    .locator('.filter-row')
    .evaluate((row) => window.scrollBy(0, row.getBoundingClientRect().top - 15));
  await grid.locator('img').first().waitFor();
  await grid.locator('.attached-preview img').first().waitFor();
  await capture('01-gallery');

  await example('ネルドリップ').click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await grid.locator('.article-excerpt mark').waitFor();
  assert.equal(await cards.count(), 1);
  await page.locator('.layout-switch button[data-layout="compact"]').click();
  await capture('02-search');

  await page.locator('.layout-switch button[data-layout="cards"]').click();
  await example('自家焙煎').click();
  await grid.locator('.match-excerpt mark').nth(1).waitFor();
  await grid.getByRole('button', { name: '関連するブックマーク 1件' }).click();
  await page.locator('dialog .bookmark-card').waitFor();
  await capture('03-related');
  await page.keyboard.press('Escape');

  await example('表紙').click();
  await page.locator('.post-grid:not([aria-busy])').waitFor();
  await grid.locator('.post-card').filter({ hasText: '次の表紙の参考に' }).first().waitFor();
  await page.locator('.layout-switch button[data-layout="compact"]').click();
  await grid.locator('.memo-edit').first().click();
  await grid.locator('.memo-editor textarea').waitFor();
  await page
    .locator('input[type=search]')
    .evaluate((field) => window.scrollBy(0, field.getBoundingClientRect().top - 32));
  await capture('04-memo');
  assert.deepEqual(errors, []);
  console.log(`PASS: 4 Japanese demo screenshots in ${folder}, 1280 × 800, offline.`);
} finally {
  await (fixture ?? browser).close();
}
