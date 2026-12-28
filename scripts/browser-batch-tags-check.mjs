// 複数選択・確認・確定・再表示を、端末内の架空データのみで検証する。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const desktop = { width: 1366, height: 900 };
const origin = 'https://truefav.invalid';
const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');

async function check(page, url, name) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(7500);
  const cards = page.locator('.post-grid .post-card');
  const open = page.locator('.batch-bar button.primary');
  const dialog = page.locator('.batch-tag-dialog');
  const apply = dialog.locator('.dialog-footer button.primary');
  const remove = dialog.locator('.batch-tag-list label').filter({ hasText: '候補' });
  const input = dialog.locator('#my-tags-input');
  const preview = dialog.locator('.batch-tag-details');
  const error = dialog.locator('.batch-tag-status.invalid');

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
    for (const [i, title] of ['湖畔の喫茶店', '森のパン屋', '海辺のベンチ'].entries()) {
      const time = '2026-01-0' + (i + 1) + 'T01:00:00Z';
      tx.objectStore('posts').put({
        kind: 'bookmark',
        id: 'test-' + i,
        url: 'https://example.org/' + i,
        title,
        text: '',
        tags: ['example.org', i === 2 ? '夏休み' : '候補', ...(i === 1 ? ['散歩'] : [])],
        savedAt: time,
        updatedAt: time,
      });
    }
    await completed;
    db.close();
  });
  await page.reload();
  await cards.nth(2).waitFor();
  if (page.viewportSize().width === desktop.width) {
    // タグの相談例はガイドで読める。整理画面からは統合と表示設定に直接進める。
    await page.locator('.organize-tags').click();
    const organizer = page.locator('.tag-organizer');
    await organizer.locator('.tag-merge summary').click();
    const choices = organizer.locator('.tag-merge select');
    await choices.nth(1).waitFor();
    assert.equal(await choices.count(), 2);
    assert.equal(await organizer.locator('.tag-advice, textarea').count(), 0);
    await page.keyboard.press('Escape');
    await organizer.waitFor({ state: 'hidden' });
  }
  await page.locator('.select-all').click();
  // 端末のクリップボードに触れずに、表示したURLだけが渡り、選択が残ることを確かめる。
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text) => {
          window.copiedLinks = text;
        },
      },
    });
  });
  await page.locator('.batch-bar .selection-links').click();
  const links = page.locator('.link-export');
  const urls = (await links.locator('textarea').inputValue()).split('\n').sort();
  assert.deepEqual(
    urls,
    [0, 1, 2].map((i) => 'https://example.org/' + i),
  );
  await links.locator('select').selectOption('markdown');
  const text = await links.locator('textarea').inputValue();
  assert(text.includes('[森のパン屋](https://example.org/1)') && !text.includes('散歩'));
  assert.equal(await links.locator('.secondary').count(), 0);
  assert(await links.evaluate((box) => box.scrollWidth <= box.clientWidth + 1));
  await links.locator('.primary').click();
  await links.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => window.copiedLinks), text);
  await open.click();
  assert.ok(await apply.isDisabled());
  assert.equal(await dialog.locator('.batch-tag-list label').count(), 3);
  assert.equal(await remove.locator('small').textContent(), '2');
  await input.fill(Array.from({ length: 32 }, (_, i) => 't' + i).join(','));
  assert.ok(await apply.isDisabled());
  assert.match(await error.textContent(), /32/);
  await preview.locator('summary').click();
  await preview.locator('.batch-tag-limit').nth(2).waitFor();
  assert.match(await preview.locator('.batch-tag-limit').first().textContent(), /\/32/);
  await input.fill('z'.repeat(80));
  await input.press('Enter');
  assert.ok(await apply.isEnabled());
  assert.ok(await dialog.locator('.dialog-body').evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
  await dialog.locator('.editable-tag').click();
  await input.fill('候補');
  await remove.click();
  assert.ok(await apply.isDisabled());
  assert.match(await error.textContent(), /候補/);
  await dialog.locator('.dialog-footer .secondary').click();
  await open.click();
  assert.equal(await input.inputValue(), '');
  assert.equal(await remove.locator('input').isChecked(), false);

  await remove.click();
  assert.ok(await apply.isEnabled());
  await input.fill('夏休み');
  await preview.locator('summary').click();
  await preview.locator('li').nth(1).waitFor();
  assert.equal(await preview.locator('li').count(), 2);
  assert.deepEqual(await preview.locator('.batch-tag-plus').allTextContents(), ['+ 夏休み', '+ 夏休み']);
  assert.deepEqual(await preview.locator('.batch-tag-minus').allTextContents(), ['− 候補', '− 候補']);
  assert.ok(
    await dialog.evaluate((d) =>
      [d, d.querySelector('.dialog-body')].every((e) => e.scrollWidth <= e.clientWidth + 1),
    ),
  );
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await preview.locator('li').last().scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/batch-tags/' + name + '.png', animations: 'disabled' });
  await apply.click();
  await dialog.waitFor({ state: 'detached' });
  await page.reload();
  await cards.nth(2).waitFor();
  const rows = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('truefav');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const items = await new Promise((resolve, reject) => {
      const req = db.transaction('posts').objectStore('posts').getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items;
  });
  assert.deepEqual(
    rows.map((p) => p.tags),
    [
      ['example.org', '夏休み'],
      ['example.org', '散歩', '夏休み'],
      ['example.org', '夏休み'],
    ],
  );
  assert.equal(rows[2].updatedAt, rows[2].savedAt);
  assert.deepEqual(errors, []);
  console.log('PASS', name);
}

const browser = await chromium.launch({ executablePath: process.env.TRUEFAV_CHROME });
try {
  for (const locale of ['ja-JP', 'en-US', 'ko-KR', 'zh-CN', 'zh-TW']) {
    const viewport = locale === 'ja-JP' ? desktop : { width: 320, height: 740 };
    const page = await browser.newPage({ locale, viewport, serviceWorkers: 'block' });
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.slice(1) || 'index.html';
      if (url.origin !== origin || !/^(?:(?:assets|icons)\/)?[\w-][\w.-]*$/.test(path)) return route.abort();
      return route.fulfill({ path: resolve(root, path) });
    });
    await check(page, origin, 'web-' + locale);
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
