// 通常の一覧の検索、保存と再読み込みを架空のカードだけで確かめる。
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { resolve } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

const desktop = { width: 1366, height: 900 };
const origin = 'https://truefav.invalid';
const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');

async function check(page, url, name) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(6500);
  const pins = page.locator('.post-grid .card-pin');
  const buttons = page.locator('.result-label .pin-order-open');
  const selected = page.locator('.post-grid .card-pin[aria-pressed="true"]');
  const order = () => pins.evaluateAll((items) => items.map((input) => input.value).join(''));
  async function waitOrder(expected) {
    await page.waitForFunction(
      (text) =>
        Array.from(document.querySelectorAll('.post-grid .card-pin'), (el) => el.value).join('') === text,
      expected,
    );
    assert.equal(await order(), expected);
  }
  const pin = (n) => page.locator('.card-pin[value="' + n + '"]');
  await page.goto(url);
  await page.locator('.empty-state').waitFor();
  // Seed the old card pins and simulate first use with an existing separate sidebar.
  await page.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const open = indexedDB.open('truefav');
      open.onsuccess = () => resolve(open.result);
    });
    const tx = db.transaction(['posts', 'meta'], 'readwrite');
    for (const id of ['a', 'b', 'c', 'd']) {
      const time = '2026-01-0' + (id.charCodeAt(0) - 96) + 'T01:00:00Z';
      tx.objectStore('posts').put({
        kind: 'bookmark',
        id,
        title: id === 'b' ? '北の街' : '海の本 ' + id,
        text: '',
        url: 'https://example.org/' + id,
        tags: [id],
        savedAt: time,
        updatedAt: time,
      });
    }
    const meta = tx.objectStore('meta');
    meta.put({ id: 'a', order: 2 }, 'library-card-pin:a');
    meta.put({ id: 'b', order: 1 }, 'library-card-pin:b');
    meta.put({ pinned: ['a', 'c'], searches: [] }, 'truefav-library-shortcuts-v1');
    meta.delete('truefav-link-pins-imported');
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = reject;
    });
    db.close();
    if (location.protocol === 'chrome-extension:')
      await chrome.storage.local.set({ 'truefav:side-panel:links': ['b', 'c', 'c', 'missing'] });
  });
  await page.reload();
  await pins.nth(3).waitFor();
  if (name === 'extension') {
    await waitOrder('abcd');
    assert.equal(await selected.count(), 3);
    await pin('c').click();
    await waitOrder('abdc');
    await page.reload();
  }
  await waitOrder('abdc');
  assert.equal(await selected.count(), 2);
  await pin('c').click();
  await waitOrder('cabd');
  const first = page.locator('.post-grid .post-card').first();
  if (name !== 'web-320') {
    await pin('a').dragTo(first);
    await waitOrder('acbd');
    assert.equal(await selected.count(), 3);
    await pin('c').dragTo(page.locator('.post-grid .post-card').first());
    await waitOrder('cabd');
    await page.locator('.pin-tag[value="c"]').dragTo(page.locator('.pin-tag[value="a"]'));
    await page.waitForFunction(() => document.querySelector('.pin-tag')?.value === 'c');
    await page.locator('.tags-heading .pin-order-open').click();
    await page.locator('.pin-order-down').first().click();
    await page.locator('.dialog-footer .primary').click();
    await page.waitForFunction(() => document.querySelector('.pin-tag')?.value === 'a');
  }
  const search = page.locator('input[type=search]').first();
  await search.fill('海の本');
  await waitOrder('cad');
  await buttons.click();
  assert.equal(await page.locator('.pin-order-row').count(), 2);
  await page.locator('.pin-order-grip').first().press('ArrowDown');
  assert.equal(await page.locator('.pin-order-label').first().textContent(), '海の本 a');
  assert(await page.locator('dialog[open]').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await page.locator('.dialog-footer .primary').click();
  await waitOrder('acd');
  await search.fill('');
  await waitOrder('acbd');
  await buttons.click();
  await page.locator('.pin-order-grip').first().dragTo(page.locator('.pin-order-row').nth(2));
  await page.locator('.dialog-footer .primary').click();
  await waitOrder('cbad');
  await page.reload();
  await waitOrder('cbad');
  if (name !== 'web-320') {
    await page.locator('.settings-button').click();
    const setting = page.locator('.pin-display input');
    assert(await setting.isChecked());
    await setting.uncheck();
    await waitOrder('dcba');
    assert.equal(await selected.count(), 3);
    assert.equal(await buttons.count(), 0);
    await setting.check();
    await waitOrder('cbad');
  }
  assert.deepEqual(errors, []);
  console.log('PASS', name, 'legacy pins, drag and keys, persistent order, visibility');
}

const browser = await chromium.launch({ executablePath: process.env.TRUEFAV_CHROME });
try {
  for (const viewport of [desktop, { width: 320, height: 860 }]) {
    const page = await browser.newPage({ locale: 'ja-JP', viewport, serviceWorkers: 'block' });
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.slice(1) || 'index.html';
      if (url.origin !== origin || !/^(?:(?:assets|icons)\/)?[\w-][\w.-]*$/.test(path)) return route.abort();
      return route.fulfill({ path: resolve(root, path) });
    });
    await check(page, origin, 'web-' + viewport.width);
    await page.close();
  }
} finally {
  await browser.close();
}
const context = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), desktop);
try {
  await context.route(/^https?:/, (route) => route.abort());
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await check(await context.newPage(), new URL('index.html', worker.url()).href, 'extension');
} finally {
  await context.close();
}
