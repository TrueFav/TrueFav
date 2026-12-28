// TikTok には接続しない。投稿情報の取得前に枠だけが読み込まれる場合も再現する。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const web = 'https://truefav.invalid';
const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const desktop = { width: 1366, height: 850 };
const phone = { width: 390, height: 850 };
const player = 'https://www.tiktok.com/player/v1/';
const prefix = 'https://www.tiktok.com/@demo/video/';
const slots = '.post-grid truefav-preview[data-site=tiktok]';

async function seed(page, url) {
  await page.goto(url);
  await page.locator('.empty-state').waitFor();
  await page.evaluate(async (prefix) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('truefav');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction('posts', 'readwrite');
    for (let i = 0; i < 12; i++) {
      const savedAt = new Date(1700000000000 + i).toISOString();
      tx.objectStore('posts').put({
        id: 'clip-' + i,
        kind: 'bookmark',
        url: prefix + '71805564155467317' + (10 + i),
        title: 'www.tiktok.com',
        text: '',
        tags: [],
        savedAt,
        updatedAt: savedAt,
      });
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, prefix);
  await page.reload();
  await page.locator(slots).first().waitFor();
}

async function scrollWhileEnabling(control) {
  // 画面内に同じカードが残っていても、指で送り続けている間は接続しない。
  await control.evaluate(async (button) => {
    button.click();
    const view = button.closest('truefav-preview').querySelector('.embed-inline');
    view.scrollIntoView({ block: 'start', behavior: 'instant' });
    let scroller = view.parentElement;
    while (
      scroller &&
      !(
        scroller.scrollHeight > scroller.clientHeight &&
        /auto|scroll/.test(getComputedStyle(scroller).overflowY)
      )
    )
      scroller = scroller.parentElement;
    scroller ??= document.scrollingElement;
    const start = scroller.scrollTop;
    for (let i = 0; i < 9; i++) {
      scroller.scrollTop += 4;
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    if (scroller.scrollTop === start) throw Error('一覧をスクロールできません');
  });
}

// 画面外の再生を時間だけで止めず、停止時には通常の解放へ戻す。
async function checkPlayback(page) {
  // 他の枠も応答済みにしてから時計を進め、通信タイムアウトと区別する。
  await page.route(player + '**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><p>Player</p><script>parent.postMessage({'x-tiktok-player':true,type:'onPlayerReady'},'*')</script>`,
    }),
  );
  await page.clock.install();
  await page.reload();
  const previews = page.locator(slots);
  const first = previews.first();
  const control = first.locator('.embed-automatic');
  const scroll = (slot) =>
    slot
      .locator('.embed-inline')
      .evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await control.evaluate((button) => button.click());
  await scroll(first);
  const fixture = first.frameLocator('iframe').getByText('Player');
  await fixture.waitFor();
  const handle = await first.locator('iframe').elementHandle();
  const notify = async (state) => {
    await fixture.evaluate((_, value) => {
      parent.postMessage({ 'x-tiktok-player': true, type: 'onStateChange', value }, '*');
    }, state);
    await page.waitForTimeout(100);
  };

  await notify(1);
  await scroll(previews.last());
  await page.waitForFunction((frame) => frame.getBoundingClientRect().bottom < 0, handle);
  await page.waitForTimeout(1100);
  await page.clock.fastForward(31_000);
  assert.ok(await handle.evaluate((el) => el.isConnected));
  await notify(2);
  await page.clock.fastForward(15_000);
  await notify(1);
  await page.clock.fastForward(31_000);
  assert.ok(await handle.evaluate((el) => el.isConnected));
  await notify(0);
  await page.clock.fastForward(31_000);
  assert.equal(await handle.evaluate((el) => el.isConnected), false);

  await scroll(first);
  await fixture.waitFor();
  await notify(1);
  await control.evaluate((button) => button.click());
  assert.equal(await previews.locator('iframe').count(), 0);
}

async function check(page, url) {
  const calls = [];
  const errors = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route(/^https?:/, async (route) => {
    const href = route.request().url();
    if (href.startsWith(player)) {
      const id = new URL(href).pathname.split('/').at(-1);
      calls.push(id);
      // 2つ目の枠が先に作られる実装は、最初の応答が来るまでの呼び出し数で検出する。
      await new Promise((resolve) => setTimeout(resolve, 600));
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><p>Player</p>' });
    }
    const asset = new URL(href);
    const file = asset.pathname.slice(1) || 'index.html';
    if (asset.origin !== web || !/^(?:(?:assets|icons)\/)?[\w-][\w.-]*$/.test(file)) return route.abort();
    return route.fulfill({ path: resolve(root, file) });
  });
  await seed(page, url);
  const previews = page.locator(slots);
  const control = previews.first().locator('.embed-automatic');
  const card = (id) =>
    page
      .locator('.post-grid .post-card')
      .filter({ has: page.locator('.original-link[href="' + prefix + id + '"]') });

  // オンにした直後、待機中のままオフにしたカードには接続しない。
  await control.evaluate((button) => {
    button.click();
    button
      .closest('truefav-preview')
      .querySelector('.embed-inline')
      .scrollIntoView({ block: 'start', behavior: 'instant' });
  });
  await page.waitForTimeout(130);
  await control.evaluate((button) => button.click());
  await page.waitForTimeout(650);
  assert.deepEqual(calls, []);
  assert.equal(await previews.locator('iframe').count(), 0);

  await scrollWhileEnabling(control);
  assert.deepEqual(calls, [], 'スクロール中の自動接続');
  for (const count of [1, 2]) {
    // モバイルで先のカードがまだ見えない場合も、次の枠を画面内に入れる。
    if (count === 2 && page.viewportSize().width === phone.width)
      await previews
        .nth(1)
        .locator('.embed-inline')
        .evaluate((node) => node.scrollIntoView({ block: 'start', behavior: 'instant' }));
    const loaded = previews.frameLocator('iframe').getByText('Player');
    await loaded.waitFor();
    assert.equal(calls.length, count, 'プレーヤーの同時読み込み');
    assert.equal(new Set(calls).size, count, '失敗した投稿の自動再試行');
    await loaded.evaluate(() => {
      parent.postMessage({ 'x-tiktok-player': true, type: 'onPlayerReady' }, '*');
      parent.postMessage({ 'x-tiktok-player': true, type: 'onPlayerError', value: { errorCode: 2005 } }, '*');
    });
    const failed = card(calls.at(-1));
    await failed.locator('iframe').waitFor({ state: 'detached' });
    await failed.locator('.embed-status').waitFor();
    await failed.locator('.original-link').waitFor();
    await failed.locator('.embed-retry').waitFor();
  }

  // 連続失敗後、枠が縮んで次の投稿が見えても、自動接続を続けない。
  // 複数列では先頭以外の列で5件目が先に失敗することもある。
  const untouched = await previews.evaluateAll(
    (nodes, failed) =>
      nodes.findIndex(
        (node, i) =>
          i >= 4 && !failed.includes(node.closest('.post-card').querySelector('.original-link').href),
      ),
    calls.map((id) => prefix + id),
  );
  assert.ok(untouched >= 4);
  const remaining = previews.nth(untouched);
  await remaining.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await page.waitForTimeout(1400);
  assert.equal(calls.length, 2, '連続失敗後に別の投稿を自動読み込み');
  await remaining.locator('.embed-status').waitFor();
  await remaining.locator('.embed-retry').waitFor();
  const retry = card(calls[0]).locator('.embed-retry');
  assert.match(await retry.innerText(), /再試行/);
  await retry.click();
  const modal = page.locator('.tiktok-dialog[open]');
  await modal
    .frameLocator('iframe[src^="' + player + calls[0] + '?"]')
    .getByText('Player')
    .waitFor();
  assert.deepEqual(calls, [calls[0], calls[1], calls[0]]);
  await modal
    .frameLocator('iframe')
    .getByText('Player')
    .evaluate(() => {
      parent.postMessage({ 'x-tiktok-player': true, type: 'onStateChange', value: 1 }, '*');
    });
  await remaining.locator('.embed-status').waitFor({ state: 'hidden' });
  await page.keyboard.press('Escape');
  await modal.waitFor({ state: 'detached' });
  await remaining.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const resumed = previews.locator('iframe').first();
  await resumed.waitFor();
  assert.ok(calls.slice(3).every((id) => !calls.slice(0, 2).includes(id)));
  // 枠だけ読み込まれて公式通知が遅れた場合も、元の枠を操作できる。
  if (url === web && page.viewportSize().width === desktop.width) {
    const row = card(calls[3]);
    await row.locator('truefav-preview[data-loaded]').waitFor();
    await row.locator('.embed-retry').waitFor({ timeout: 18_000 });
    await row
      .frameLocator('iframe')
      .getByText('Player')
      .evaluate(() => {
        parent.postMessage({ 'x-tiktok-player': true, type: 'onPlayerReady' }, '*');
      });
    await row.locator('.embed-retry').waitFor({ state: 'detached' });
    assert.equal(calls.filter((id) => id === calls[3]).length, 1);
  }
  await control.evaluate((button) => button.click());
  const total = calls.length;
  await page.waitForTimeout(700);
  assert.equal(await previews.locator('iframe').count(), 0);
  assert.equal(await page.evaluate(() => localStorage.getItem('truefav.cardPreview.v1.tiktok')), null);
  assert.equal(calls.length, total);
  await checkPlayback(page);
  assert.deepEqual(errors, []);
  console.log(
    'PASS TikTok',
    new URL(url).protocol,
    page.viewportSize().width,
    'scroll, cancellation, staggered loads, pause, retry, recovery, late ready and playback retention',
  );
}

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME || undefined,
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  for (const viewport of [desktop, phone]) {
    const page = await browser.newPage({
      locale: 'ja-JP',
      viewport,
      offline: true,
      serviceWorkers: 'block',
      isMobile: viewport === phone,
      hasTouch: viewport === phone,
    });
    await check(page, web);
    await page.close();
  }
} finally {
  await browser.close();
}

const extension = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), desktop);
try {
  await extension.setOffline(true);
  await extension.route(/^https?:/, (route) => route.abort());
  const worker = extension.serviceWorkers()[0] ?? (await extension.waitForEvent('serviceworker'));
  await check(await extension.newPage(), new URL('/index.html', worker.url()).href);
} finally {
  await extension.close();
}
