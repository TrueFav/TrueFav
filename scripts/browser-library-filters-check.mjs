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
  const sidebar = page.locator('.sidebar');
  const menu = page.locator('.breadcrumbs .icon-button').first();
  const toggle = page.locator('.library-sidebar-toggle');
  async function openMenu() {
    if ((await menu.isVisible()) && !(await sidebar.evaluate((e) => e.classList.contains('open'))))
      await menu.click();
  }
  const cards = page.locator('.post-grid .post-card');
  const source = sidebar.locator('.source-nav-item').filter({ hasText: 'youtube.com' });
  const untagged = sidebar.locator('.nav-item').filter({ hasText: '未整理' });
  const video = page.locator('.kind-filters').getByRole('button', { name: '動画', exact: true });
  const search = page.getByRole('searchbox');
  const save = page.locator('.save-search');
  const saved = sidebar.locator('.saved-search');
  const modal = page.locator('.saved-search-dialog');
  const pin = sidebar.locator('.shortcut-row').filter({ hasText: '参考' }).locator('.pin-tag');
  async function checkVisibleKind() {
    const bounds = await video.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= page.viewportSize().width);
    assert.equal(await video.getAttribute('aria-pressed'), 'true');
  }
  const shot = async (stage) => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({
      path: 'test-results/filters/' + name + '-' + stage + '.png',
      animations: 'disabled',
    });
  };
  await page.goto(url);
  await page.locator('.empty-state').waitFor();
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('truefav');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction('posts', 'readwrite');
    const completed = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = reject;
    });
    const add = (n, title, channel, tags) => {
      const time = '2026-01-0' + n + 'T01:00:00Z';
      const url = channel ? 'https://www.youtube.com/watch?v=abcdefghi0' + n : 'https://example.org/story';
      const row = {
        kind: 'bookmark',
        id: 'test-' + n,
        title,
        text: '',
        url,
        tags,
        savedAt: time,
        updatedAt: time,
      };
      if (channel)
        Object.assign(row, {
          youtubeChannel: 'https://www.youtube.com/@' + channel,
          authorOverride: '空の人',
        });
      tx.objectStore('posts').put(row);
    };
    add(1, '湖の朝焼け', 'ao', ['youtube.com']);
    add(2, '湖の夜空', 'ao', ['youtube.com', '参考']);
    add(3, '雪の街', 'sora', ['youtube.com', '散歩']);
    add(4, '海の朝焼け', 'sora', ['youtube.com']);
    add(5, '湖の旅行記', null, ['example.org']);
    await completed;
    db.close();
  });
  await page.reload();
  await cards.nth(4).waitFor();
  if (page.viewportSize().width > 600) {
    const main = page.locator('.main');
    const initial = await main.boundingBox();
    assert.ok(initial.x > 0);
    assert.equal(await menu.isVisible(), false);
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    await page.getByRole('button', { name: 'サイドバーを隠す' }).click();
    await sidebar.waitFor({ state: 'hidden' });
    assert.equal((await main.boundingBox()).x, 0);
    assert.ok((await main.boundingBox()).width > initial.width);
    await shot('collapsed');
    await page.reload();
    await cards.nth(4).waitFor();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await sidebar.isVisible(), false);
    // 狭い画面では従来のメニューを開ける。PC幅に戻したときは元の指定を維持する。
    await page.setViewportSize({ width: 600, height: 860 });
    assert.equal(await toggle.isVisible(), false);
    await openMenu();
    await page.locator('.sidebar.open').waitFor();
    await sidebar.locator('.brand').click();
    await page.setViewportSize(desktop);
    await sidebar.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'サイドバーを表示' }).press('Enter');
    await sidebar.waitFor();
    assert.equal((await main.boundingBox()).x, initial.x);
    await page.reload();
    await cards.nth(4).waitFor();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(await sidebar.isVisible(), true);
  } else assert.equal(await toggle.isVisible(), false);
  await video.click();
  await openMenu();
  await source.click();
  await openMenu();
  await untagged.click();
  assert.equal(await cards.count(), 2);
  await checkVisibleKind();
  await search.fill('湖');
  assert.equal(await cards.count(), 1);
  assert.match(await cards.first().innerText(), /湖の朝焼け/);
  if (await toggle.isVisible()) {
    assert.equal(await sidebar.locator('.tag-layout').isVisible(), false);
    await sidebar.locator('.library-sidebar-toggle').press('Enter');
    assert.equal((await page.locator('.main').boundingBox()).x, 0);
    assert.equal(await sidebar.isVisible(), false);
    assert.equal(await page.locator('.breadcrumbs .library-sidebar-toggle:focus').count(), 1);
    await toggle.press('Space');
    assert.equal(await sidebar.locator('.library-sidebar-toggle:focus').count(), 1);
    assert.equal(await search.inputValue(), '湖');
    assert.equal(await cards.count(), 1);
  }
  await page.locator('.sort-wrap select').selectOption('saved-asc');
  await shot('combined');
  await save.click();
  await modal.locator('#saved-search-name').fill('未整理の湖の動画');
  await modal.locator('[type=submit]').click();
  await modal.waitFor({ state: 'detached' });
  await page.locator('.selected-untagged').click();
  assert.equal(await cards.count(), 2);
  await page.locator('.selected-site').click();
  assert.equal(await video.getAttribute('aria-pressed'), 'true');
  await openMenu();
  await pin.click();
  await sidebar.locator('.pin-tag[aria-pressed=true]').waitFor({ state: 'attached' });
  await page.reload();
  await cards.nth(4).waitFor();
  await openMenu();
  await saved.waitFor();
  await sidebar.locator('.pin-tag[aria-pressed=true]').waitFor();
  assert.match(await sidebar.locator('.tag-nav-item').first().innerText(), /参考/);
  await shot('sidebar');
  await saved.click();
  await checkVisibleKind();
  assert.equal(await search.inputValue(), '湖');
  assert.equal(await page.locator('.sort-wrap select').inputValue(), 'saved-asc');
  assert.equal(await cards.count(), 1);
  await page.locator('.selected-site').waitFor();
  await page.locator('.selected-untagged').waitFor();
  await cards.first().locator('.author-filter').click();
  await page.locator('.selected-author').waitFor();
  assert.equal(await search.inputValue(), '');
  assert.equal(await cards.count(), 2);
  assert.ok((await cards.allInnerTexts()).every((text) => text.includes('湖')));
  await shot('author');
  await openMenu();
  await untagged.click();
  assert.equal(await cards.count(), 1);
  await page.locator('.selected-author').click();
  assert.equal(await cards.count(), 3);
  await openMenu();
  await source.click();
  await video.click();
  assert.equal(await cards.count(), 2);
  await openMenu();
  await pin.click();
  await sidebar.locator('.pin-tag[aria-pressed=true]').waitFor({ state: 'detached' });
  await sidebar.locator('.edit-search').click();
  const replace = modal.locator('#replace-search-criteria');
  assert.equal(await replace.isChecked(), false);
  const nextCriteria = await modal.locator('#replacement-criteria').textContent();
  await replace.check();
  await modal.locator('[type=submit]').click();
  await modal.waitFor({ state: 'detached' });
  await sidebar.locator('.edit-search').click();
  assert.equal(await modal.locator('#saved-search-criteria').textContent(), nextCriteria);
  assert.equal(await replace.count(), 0);
  page.once('dialog', (d) => d.accept());
  await modal.locator('.delete-search').click();
  await saved.waitFor({ state: 'detached' });
  await page.reload();
  await cards.nth(4).waitFor();
  assert.equal(await saved.count(), 0);
  assert.equal(await sidebar.locator('.pin-tag[aria-pressed=true]').count(), 0);
  assert.deepEqual(errors, []);
  console.log('PASS', name);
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
