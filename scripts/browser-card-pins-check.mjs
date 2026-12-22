// node scripts/browser-card-pins-check.mjs [Web版フォルダー] [Chrome拡張版フォルダー]
// 外部通信を止め、使い捨てのブラウザー内で保存日時・本文・同期待ちを変えずに固定できるか調べる。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const origin = 'https://pins.invalid';
const root = resolve(process.argv[2] || process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const extension = resolve(process.argv[3] || process.env.TRUEFAV_BUILD || 'dist');
const desktop = { width: 1366, height: 900 };
const items = [
  [
    'https://notes.truefav.invalid/12345678-1234-4567-8123-123456789012',
    '庭園の持ち物',
    { memo: '- [ ] 水筒' },
  ],
  ['https://walk.example/cafe', '駅前の喫茶店'],
  [
    'https://x.com/fixture/status/701702',
    '',
    {
      kind: 'post',
      id: '701702',
      author: { name: '散歩の会', handle: 'fixture' },
      text: '季節の花',
      postedAt: null,
      media: [],
      links: [],
      source: 'like',
    },
  ],
  ['https://drive.google.com/file/d/sample123/view', '周辺地図.pdf'],
  ['https://walk.example/park', '庭園の案内'],
].map(([url, title, extra], i) => {
  const savedAt = new Date(Date.UTC(2026, 4, 20, 14, i)).toISOString();
  return {
    id: 'web-' + createHash('sha256').update(url).digest('hex'),
    kind: 'bookmark',
    url,
    ...(title && { title }),
    text: '',
    tags: [],
    savedAt,
    updatedAt: savedAt,
    ...extra,
  };
});
const [note, site, post, file, recent] = items.map((i) => i.id);
const normal = [recent, file, post, site, note];

async function records(page, seed) {
  return page.evaluate(
    (entries) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('truefav');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(['posts', 'pending'], entries ? 'readwrite' : 'readonly');
          const posts = tx.objectStore('posts');
          const pending = tx.objectStore('pending');
          if (entries) {
            for (const entry of entries) posts.put(entry);
            // 同期待ち有り・無しのカードを両方固定する。
            const { id, updatedAt } = entries[0];
            pending.put({ id, updatedAt });
          }
          const list = posts.getAll();
          const queue = pending.getAll();
          tx.oncomplete = () => resolve({ posts: list.result, pending: queue.result });
          tx.onabort = () => reject(tx.error);
          db.close();
        };
      }),
    seed,
  );
}

async function check(context, url) {
  const errors = [];
  context.setDefaultTimeout(9000);
  context.on('weberror', (e) => errors.push(e.error().message));
  await context.route(/^https?:/, (route) => {
    const target = new URL(route.request().url());
    if (target.origin === origin && /^\/(?:assets\/|icons\/)?[\w.-]+$/.test(target.pathname))
      return route.fulfill({ path: resolve(root, target.pathname.slice(1)) });
    return route.abort();
  });
  const page = await context.newPage();
  const cards = page.locator('.post-grid .post-card');
  const card = (id) => cards.filter({ has: page.locator('.card-checkbox input[value="' + id + '"]') });
  const pin = (id) => card(id).locator('.card-pin');
  const checkbox = (id) => card(id).locator('.card-checkbox input');
  const filter = (name) => page.locator('.filter-row').getByRole('button', { name, exact: true });
  const search = page.getByRole('searchbox');
  const layout = (name) => page.locator('.layout-switch [data-layout="' + name + '"]');
  const sort = page.locator('.sort-wrap select');
  async function order(ids, pinned = []) {
    // 検索の完了を待ち、重複や絞り込み対象外の固定カードが混ざっていないことも確認する。
    await page.waitForFunction((expected) => {
      const rows = [...document.querySelectorAll('.post-grid .post-card .card-checkbox input')];
      return rows.length === expected.length && rows.every((el, i) => el.value === expected[i]);
    }, ids);
    assert.deepEqual(
      await cards
        .locator('.card-pin')
        .evaluateAll((buttons) => buttons.map((b) => b.getAttribute('aria-pressed'))),
      ids.map((id) => String(pinned.includes(id))),
    );
    assert.equal(await page.locator('.result-label strong').textContent(), String(ids.length));
  }
  async function widthCheck(width) {
    await page.setViewportSize({ width, height: 900 });
    const overflow = await page.evaluate(async () => {
      await document.fonts.ready;
      const nodes = document.querySelectorAll('.post-grid, .post-card, .post-card .card-header');
      return [document.documentElement, ...nodes]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => [el.className || el.tagName, el.scrollWidth, el.clientWidth]);
    });
    assert.deepEqual(overflow, [], width + 'px での横はみ出し');
    assert.ok(
      await cards.locator('.card-pin').evaluateAll((buttons) =>
        buttons.every((b) => {
          const rect = b.getBoundingClientRect();
          const bounds = b.closest('.post-card').getBoundingClientRect();
          return rect.width > 0 && rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1;
        }),
      ),
    );
  }

  await page.goto(url);
  await page.locator('.empty-state').waitFor();
  const original = await records(page, items);
  await page.reload();
  await order(normal);
  await checkbox(note).check();
  await pin(site).click();
  await order([site, recent, file, post, note], [site]);
  await pin(note).press('Space');
  const top = [note, site, recent, file, post];
  await order(top, [note, site]);
  assert.ok(await checkbox(note).isChecked());
  assert.equal(await cards.locator('.card-checkbox input:checked').count(), 1);
  assert.equal(await page.locator('dialog[open], .memo-editor').count(), 0);
  await checkbox(note).uncheck();
  await sort.selectOption('saved-asc');
  await order([note, site, post, file, recent], [note, site]);
  await sort.selectOption('saved-desc');
  await search.fill('庭園');
  await order([note, recent], [note]);
  await search.fill('季節の花');
  await order([post]);
  await search.fill('');
  await order(top, [note, site]);
  await filter('テキスト').click();
  await order([note, post], [note]);
  await filter('ファイル').click();
  await order([file]);
  await filter('すべて').click();
  await order(top, [note, site]);
  const left = await card(note).boundingBox();
  const right = await card(site).boundingBox();
  const below = await card(recent).boundingBox();
  assert.equal(left.y, right.y);
  assert.ok(right.x > left.x && below.y > Math.max(left.y + left.height, right.y + right.height));
  if (url.startsWith('chrome-extension:')) {
    const later = page.locator('#social-start-later');
    if (await later.isVisible()) await later.click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await mkdir('test-results/notes', { recursive: true });
    await page.screenshot({ path: 'test-results/notes/pinned.png', animations: 'disabled' });
  }
  assert.deepEqual(await records(page), original);

  await page.reload();
  await order(top, [note, site]);
  for (const mode of ['cards', 'compact']) {
    await layout(mode).click();
    await order(top, [note, site]);
    for (const width of [1366, 390, 320]) await widthCheck(width);
  }
  await pin(post).click();
  await pin(file).click();
  await order([file, post, note, site, recent], [file, post, note, site]);
  await pin(file).click();
  await pin(post).click();
  await order(top, [note, site]);
  await page.setViewportSize(desktop);

  // デモの操作は再読み込みで消え、通常の一覧に戻ると元の固定順を維持する。
  await page.goto(url + '?demo=1');
  await cards.nth(1).waitFor();
  const demoId = await cards.nth(1).locator('.card-checkbox input').inputValue();
  await pin(demoId).click();
  await page.waitForFunction(
    (id) => document.querySelector('.post-grid .card-checkbox input')?.value === id,
    demoId,
  );
  assert.equal(await pin(demoId).getAttribute('aria-pressed'), 'true');
  await page.reload();
  await cards.nth(1).waitFor();
  assert.equal(await cards.locator('.card-pin[aria-pressed=true]').count(), 0);
  await page.goto(url);
  await order(top, [note, site]);
  await pin(note).click();
  await order([site, recent, file, post, note], [site]);
  await pin(site).click();
  await order(normal);
  await page.reload();
  await order(normal);
  assert.deepEqual(await records(page), original);
  assert.deepEqual(errors, []);
  console.log(
    'PASS',
    new URL(url).protocol,
    'pin order, selection, sort, search, filters, layouts, demo, reload, unpin, cards and queue unchanged',
  );
}

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  await check(
    await browser.newContext({ viewport: desktop, locale: 'ja-JP', offline: true, serviceWorkers: 'block' }),
    origin + '/index.html',
  );
} finally {
  await browser.close();
}
const context = await launchFixture('', extension, desktop);
try {
  await context.setOffline(true);
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await check(context, new URL('/index.html', worker.url()).href);
} finally {
  await context.close();
}
