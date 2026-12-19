// npm run build:web 後に実行。引数 extension で一時プロファイルの拡張版も検査する。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const extension = process.argv[2] === 'extension';
const web = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const fixture = 'https://storage-size.invalid';
const browser = extension ? undefined : await chromium.launch({ executablePath: process.env.TRUEFAV_CHROME });
const context = extension
  ? await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), { width: 1280, height: 900 })
  : await browser.newContext({ offline: true, serviceWorkers: 'block' });
const errors = [];
try {
  context.setDefaultTimeout(10000);
  context.on('weberror', (error) => errors.push(error.error().message));
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.protocol === 'chrome-extension:') return route.continue();
    if (
      url.origin === fixture &&
      /^\/(?:assets\/|icons\/)?[\w.-]+\.(?:html|css|js|png|svg|webmanifest)$/.test(url.pathname)
    )
      return route.fulfill({ path: resolve(web, url.pathname.slice(1)) });
    errors.push(url.origin);
    return route.abort();
  });
  const start = extension
    ? new URL(
        'index.html',
        (context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))).url(),
      ).href
    : fixture + '/index.html';
  const page = await context.newPage();
  await page.addInitScript(() => {
    localStorage.setItem('truefav-language', 'ja');
    navigator.storage.estimate = async () => ({ usage: 2048, quota: 8192 });
    const get = IDBObjectStore.prototype.getAll;
    window.fileScans = 0;
    IDBObjectStore.prototype.getAll = function (...args) {
      if (this.name === 'meta' && args[0]?.lower === 'file-cache:') {
        window.fileScans++;
        if (window.denyFiles) throw new Error('private-storage-error');
      }
      return get.apply(this, args);
    };
  });
  await page.goto(start);
  await page.locator('.heading-actions .add-note').click();
  await page.locator('#note-form textarea[name=memo]').fill('fixture-note');
  await page.locator('#note-form').evaluate((form) => form.requestSubmit());
  await page.locator('.post-grid .note-card').first().waitFor();
  await page.locator('.settings-button').click();
  await page.locator('#settings-tab-data').click();
  const panel = page.locator('.storage-size');
  const check = panel.locator('#check-storage-size');
  const size = (key) => panel.locator('[data-size="' + key + '"] dd');
  await check.waitFor();
  assert.equal(await panel.locator('progress').count(), 0);
  assert.equal(await page.evaluate(() => window.fileScans), 0);
  await check.click();
  assert.equal(await size('images').innerText(), '0 B');
  assert.equal(await size('backups').innerText(), '0 B');
  assert.notEqual(await size('cards').innerText(), '0 B');
  assert.match(await panel.locator('.size-quota').innerText(), /2 KiB.*8 KiB.*25%/);
  await page.locator('#automatic-backups').check();
  await page.locator('.recovery-point').first().waitFor();
  await check.click();
  await panel.locator('[data-size=backups] progress[value]:not([value="0"])').waitFor();
  assert.doesNotMatch(await panel.innerText(), /fixture-note/);
  assert.equal(await panel.locator('progress').count(), 5);
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 850 });
    assert.ok(await panel.evaluate((node) => node.scrollWidth <= node.clientWidth + 1));
    if (process.env.TRUEFAV_SIZE_SHOTS)
      await panel.screenshot({ path: 'test-results/storage-size-' + width + '.png' });
  }
  await page.evaluate(() => {
    navigator.storage.estimate = () => new Promise(() => {});
    window.denyFiles = true;
  });
  await check.click();
  assert.equal(await size('files').innerText(), '確認できません');
  assert.match(await panel.locator('.size-quota').innerText(), /不明/);
  assert.notEqual(await size('backups').innerText(), '0 B');
  assert.doesNotMatch(await panel.innerText(), /private-storage-error/);
  await page.evaluate(() => {
    window.denyFiles = false;
    navigator.storage.estimate = async () => ({});
  });
  await check.click();
  assert.equal(await size('files').innerText(), '0 B');
  await page.goto(start + '?demo=1');
  await page.locator('.post-card').first().waitFor();
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.locator('.settings-button').click();
  await page.locator('#settings-tab-data').click();
  assert.equal(await panel.count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    'PASS storage sizes, explicit checks, backup, timeout, retry, 320px, demo',
    extension ? 'extension' : 'web',
  );
} finally {
  await context.close();
  await browser?.close();
}
