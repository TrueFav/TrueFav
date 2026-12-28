// node scripts/browser-library-position-check.mjs [Web版フォルダー] [Chrome拡張版フォルダー] [モバイル版HTML]
// 全版で使い捨ての保存領域と同じ架空カードを使う。Androidの起動通知だけを模擬する。
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const web = resolve(process.argv[2] || process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const extension = resolve(process.argv[3] || process.env.TRUEFAV_BUILD || 'dist');
// 公開ソースにはモバイル版を含めない。明示して指定された場合は欠落を見逃さない。
const requestedApp = process.argv[4] || process.env.TRUEFAV_MOBILE_HTML;
const app = resolve(requestedApp || 'mobile/dist/index.html');
if (requestedApp && !existsSync(app)) throw Error('Missing mobile HTML: ' + app);
const bridge = existsSync(app) ? (await import('../mobile/widget-test-bridge.mjs')).bridge : undefined;
if (!bridge) console.log('android skipped (no local mobile build)');
const viewport = { width: 1366, height: 900 };
const origin = 'https://truefav.invalid';

// 初期データの準備と、新着2件の再現。履歴はアプリ本体だけが書き込む。
async function database({ from = 0, count = 0 } = {}) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('truefav');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const tx = db.transaction(['posts', 'meta'], count ? 'readwrite' : 'readonly');
  for (let i = from; i < from + count; i++) {
    const savedAt = new Date(1700000000000 + i).toISOString();
    tx.objectStore('posts').put({
      id: 'fixture-' + i,
      kind: 'bookmark',
      url: 'https://example.invalid/' + i,
      title: 'Card ' + i,
      text: '',
      memo: '',
      tags: [],
      savedAt,
      updatedAt: savedAt,
    });
  }
  const history = tx.objectStore('meta').get('recent-cards-1');
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
  db.close();
  return history.result;
}

async function check(context, label, url = origin + '/') {
  const mobile = label === 'android';
  const errors = [];
  await context.route(/^https?:/, (route) => {
    const u = new URL(route.request().url());
    const path = u.pathname.slice(1) || 'index.html';
    if (u.origin !== origin || label === 'extension') return route.abort();
    if (mobile && path === 'index.html') return route.fulfill({ path: app });
    if (!mobile && /^(?:(?:assets|icons)\/)?[\w-][\w.-]*$/.test(path))
      return route.fulfill({ path: resolve(web, path) });
    return route.abort();
  });
  let page, cards;
  // ブラウザ自身のスクロール復元を除くため毎回新規タブで起動する。
  async function open(targeted = false) {
    await page?.close();
    page = await context.newPage();
    if (mobile)
      await page.addInitScript({
        content:
          '(' +
          bridge.toString() +
          ')("android"); window.widget.launch = ' +
          JSON.stringify({ action: targeted ? 'search' : 'resume' }),
      });
    page.on('pageerror', (error) => errors.push(error.message));
    page.setDefaultTimeout(8000);
    await page.goto(url + (!mobile && targeted ? '?feature=other' : ''));
    cards = page.locator(mobile ? '#cards article' : '.post-grid .post-card');
    await page
      .locator(mobile ? '.recent-open' : '.post-grid')
      .first()
      .waitFor({ state: 'attached' });
    await page.waitForTimeout(750); // 起動時の段組み補正の終了を待つ
  }
  async function scroll(index) {
    await cards.nth(index).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(420); // スクロール終了後にだけ記録する
  }

  await open();
  await page.evaluate(database, { count: 128 });
  await open();
  await scroll(22);
  assert.equal(await page.evaluate(database), undefined);
  await page.locator('.recent-open').first().click();
  await page.locator('dialog[open] .recent-start').click();
  await page.locator('dialog[open] .recent-start').waitFor({ state: 'detached' });
  await page.keyboard.press('Escape');
  await page
    .locator(mobile ? '.more' : '.load-more-area button')
    .first()
    .click();
  await scroll(70);
  const { position, generation, entries } = await page.evaluate(database);
  assert.deepEqual(Object.keys(position).sort(), ['count', 'id', 'savedAt', 'top']);
  assert.equal(entries.length, 0);
  await page.evaluate(database, { from: 128, count: 2 });
  await open();
  const target = cards
    .filter({ has: page.getByText(position.id.replace('fixture-', 'Card '), { exact: true }) })
    .first();
  const top = await target.evaluate((el) => el.getBoundingClientRect().top);
  assert.equal(await cards.count(), mobile ? 80 : 120);
  assert(Math.abs(top - position.top) < 3, label + ': anchor shifted');
  assert.deepEqual((await page.evaluate(database)).position, position);

  await open(true);
  if (mobile) assert.equal(await page.evaluate(() => document.activeElement.id), 'search');
  else assert.equal(await page.evaluate(() => scrollY), 0);
  assert.equal(await cards.count(), mobile ? 40 : 60);
  assert.deepEqual((await page.evaluate(database)).position, position);
  await open();
  await page
    .locator(mobile ? '#search' : 'input[type=search]')
    .first()
    .fill('Card');
  await page.waitForTimeout(330);
  await scroll(18);
  assert.deepEqual((await page.evaluate(database)).position, position);
  await open();
  await page.keyboard.press('Home');
  await page.waitForTimeout(600);
  assert.deepEqual(await page.evaluate(database), { generation, entries });
  assert.deepEqual(errors, []);
  console.log(label, 'recording, second page, arrivals, dedicated launch, search exclusion and reset OK');
}

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  for (const label of bridge ? ['web', 'android'] : ['web']) {
    const mobile = label === 'android';
    const context = await browser.newContext({
      locale: 'ja-JP',
      viewport: mobile ? { width: 390, height: 802 } : viewport,
      offline: true,
      serviceWorkers: 'block',
      isMobile: mobile,
      hasTouch: mobile,
    });
    try {
      await check(context, label);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
const context = await launchFixture('', extension, viewport);
try {
  await context.setOffline(true);
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await check(context, 'extension', new URL('/index.html', worker.url()).href);
} finally {
  await context.close();
}
