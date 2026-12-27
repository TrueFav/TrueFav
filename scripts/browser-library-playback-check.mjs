// node scripts/browser-library-playback-check.mjs [Web版フォルダー] [Chrome拡張版フォルダー]
// 両方とも使い捨ての保存領域で同期処理を呼ぶ。クラウドや動画サイトには接続しない。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const root = resolve(process.argv[2] || process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const extension = resolve(process.argv[3] || process.env.TRUEFAV_BUILD || 'dist');
const origin = 'https://truefav.invalid';
const viewport = { width: 1366, height: 900 };

// 初回の一括受信、差分受信、変更なしの完了通知を実際の保存経路に通す。
const fixture = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
      import { bookmarkId } from './src/lib/bookmark';
      import { insertMissingRemote, mergeRemote } from './src/lib/repository-merge';
      import { commitSyncResult } from './src/lib/sync-queue';
      import { setCardPin } from './src/lib/pins';

      const timestamp = i => new Date(Date.UTC(2026, 4, 1, 9, i)).toISOString();
      async function record(i) {
        const url = i === 18 ? 'https://youtu.be/sample_0-12' : 'https://example.org/card-' + i;
        return {
          id: await bookmarkId(url), kind: 'bookmark', url, title: 'Card ' + i, text: '',
          memo: '', tags: [], savedAt: timestamp(i), updatedAt: timestamp(i),
        };
      }

      window.syncFixture = {
        async add(start, count) {
          const cards = await Promise.all(Array.from({ length: count }, (_, i) => record(start + i)));
          return (await insertMissingRemote(cards)).size;
        },
        finish: () => commitSyncResult(new Date().toISOString(), new Map(), undefined),
        async receive(i, version, fields) {
          return mergeRemote({ ...await record(i), ...fields, updatedAt: timestamp(version) });
        },
        async pin(i, pinned) { await setCardPin((await record(i)).id, pinned); },
        async trash(i) { return this.receive(i, 50, { trashedAt: timestamp(50) }); },
      };
    `,
  },
  bundle: true,
  format: 'iife',
  write: false,
});

// 枠が同じでも一時停止する場合があるので、架空のプレイヤーで動画を流す。
async function play(video) {
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d');
  let x = 0;
  setInterval(() => {
    pen.clearRect(0, 0, canvas.width, canvas.height);
    pen.fillRect(x++ % canvas.width, 20, 20, 40);
  }, 40);
  video.srcObject = canvas.captureStream(25);
  video.muted = true;
  await video.play();
  video.onpause = () => (video.dataset.interrupted = 'true');
}

async function check(page, url) {
  const isExtension = url.startsWith('chrome-extension:');
  const label = isExtension ? 'extension' : 'web';
  const errors = [];
  let loads = 0;
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/^https?:/, async (route) => {
    const u = new URL(route.request().url());
    const path = u.pathname.slice(1) || 'index.html';
    if (u.origin === origin && /^(?:(?:assets|icons)\/)?[\w-][\w.-]*$/.test(path))
      return route.fulfill({ path: resolve(root, path) });
    if (
      ['www.youtube-nocookie.com', 'www.youtube.com'].includes(u.hostname) &&
      u.pathname.startsWith('/embed/')
    ) {
      loads++;
      return route.fulfill({ contentType: 'text/html', body: '<video muted playsinline></video>' });
    }
    return route.abort();
  });
  await page.goto(url);
  await page.locator('.empty-state').waitFor();
  await page.evaluate(fixture.outputFiles[0].text);
  if (isExtension) {
    // 使用許可のダイアログを開かずに、試験ページだけで許可済みを再現。
    await page.evaluate(() => {
      const contains = chrome.permissions.contains.bind(chrome.permissions);
      chrome.permissions.request = async (permissions) =>
        permissions.origins?.length === 1 && permissions.origins[0] === 'https://www.youtube.com/*';
      chrome.permissions.contains = (permissions, ...args) =>
        permissions.origins?.includes('https://www.youtube.com/*')
          ? Promise.resolve(true)
          : contains(permissions, ...args);
    });
  }
  assert.equal(await page.evaluate(() => window.syncFixture.add(0, 37)), 37);
  const grid = page.locator('.post-grid');
  const embed = grid.locator('truefav-preview[data-site=youtube]');
  await embed.locator('.embed-automatic').click();
  const frame = await embed.locator('iframe').elementHandle();
  await frame.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const video = embed.frameLocator('iframe').locator('video');
  await video.evaluate(play);
  const top = (await frame.boundingBox()).y;
  assert.ok(await page.evaluate(() => window.scrollY > 0), label + ': list did not scroll');
  const untouched = grid.locator('.post-card').filter({ has: page.getByText('Card 17', { exact: true }) });
  const nodes = await untouched
    .locator(':scope > .card-header, :scope > .page-title, :scope > .card-footer')
    .elementHandles();
  assert.equal(nodes.length, 3);
  nodes.push(await untouched.elementHandle());

  let time = 0;
  async function playing(step) {
    const why = label + ' / ' + step;
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    assert.equal(await frame.evaluate((el) => el.isConnected), true, why + ': detached iframe');
    assert.equal(loads, 1, why + ': reloaded player');
    const state = await video.evaluate(async (el, previous) => {
      // 同期直後が次のフレームよりも早かった場合だけ、再生が進むまで待つ。
      if (!el.paused && el.currentTime <= previous)
        await new Promise((done) => {
          const timer = setTimeout(done, 1200);
          el.requestVideoFrameCallback(() => {
            clearTimeout(timer);
            done();
          });
        });
      return { interrupted: el.paused || !!el.dataset.interrupted, time: el.currentTime };
    }, time);
    assert.equal(state.interrupted, false, why + ': interrupted playback');
    assert.ok(state.time > time, why + ': playback did not advance');
    time = state.time;
  }

  async function stable(step) {
    await playing(step);
    const why = label + ' / ' + step;
    for (const node of nodes)
      assert.equal(await node.evaluate((el) => el.isConnected), true, why + ': rebuilt unaffected card');
    const y = (await frame.boundingBox()).y;
    assert.ok(Math.abs(top - y) <= 2, why + ': player moved from ' + top + ' to ' + y);
  }

  assert.equal(await page.evaluate(() => window.syncFixture.finish()), true);
  await page.waitForTimeout(350); // 変更なしの通知には表示上の待ち合わせ先がない。
  await stable('unchanged sync');
  assert.equal(
    await page.evaluate(() => window.syncFixture.receive(21, 40, { title: 'Edited elsewhere' })),
    true,
  );
  await grid.getByText('Edited elsewhere', { exact: true }).waitFor();
  await stable('another card updated');
  assert.equal(await page.evaluate(() => window.syncFixture.receive(41, 41, {})), true);
  await grid.getByText('Card 41', { exact: true }).waitFor();
  await stable('insert above player');
  assert.equal(
    await page.evaluate(() => window.syncFixture.receive(18, 42, { memo: 'Note on video' })),
    true,
  );
  await grid.getByText('Note on video', { exact: true }).first().waitFor();
  await stable('memo on playing card');
  await page.evaluate(() => window.syncFixture.pin(7, true));
  await grid
    .locator('.post-card:has(.card-pin[aria-pressed=true])')
    .getByText('Card 7', { exact: true })
    .waitFor();
  await stable('pin another card');

  // 2件目のピンで別の段へ移動し、解除で通常の一覧に戻る。画面上端では位置補正に限界がある。
  await page.evaluate(() => window.syncFixture.pin(18, true));
  await grid.locator('.pinned-cards iframe').waitFor();
  await playing('pin playing card');
  await page.evaluate(() => window.syncFixture.pin(18, false));
  await grid.locator('.pinned-cards').waitFor({ state: 'detached' });
  await playing('unpin playing card');

  // ピン1件と直近19件に続く動画を60件目まで押し下げ、さらに1件受信してページをまたぐ。
  const cards = grid.locator('.post-card');
  await frame.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  assert.equal(await page.evaluate(() => window.syncFixture.add(60, 39)), 39);
  await cards.nth(59).locator('iframe').waitFor();
  await playing('last card on first page');
  assert.equal(await page.evaluate(() => window.syncFixture.add(99, 1)), 1);
  await cards.nth(60).locator('iframe').waitFor();
  await playing('moved beyond first page');

  // 本文を受信したら埋め込みは不要。本文を消した後とゴミ箱への移動時も古い枠を残さない。
  assert.equal(
    await page.evaluate(() => window.syncFixture.receive(18, 43, { text: 'Saved description' })),
    true,
  );
  await grid.getByText('Saved description', { exact: true }).waitFor();
  assert.equal(await frame.evaluate((el) => el.isConnected), false);
  assert.equal(await grid.locator('iframe').count(), 0);
  assert.equal(await page.evaluate(() => window.syncFixture.receive(18, 44, {})), true);
  await video.waitFor();
  const replacement = await embed.locator('iframe').elementHandle();
  assert.equal(loads, 2);
  assert.equal(await page.evaluate(() => window.syncFixture.trash(18)), true);
  await embed.waitFor({ state: 'detached' });
  assert.equal(await replacement.evaluate((el) => el.isConnected), false);
  assert.deepEqual(errors, []);
  console.log(label, 'sync, card identity, playback, scroll, pins, pagination, body and removal OK');
}

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  await check(
    await browser.newPage({ locale: 'ja-JP', viewport, offline: true, serviceWorkers: 'block' }),
    origin,
  );
} finally {
  await browser.close();
}

const context = await launchFixture('', extension, viewport);
try {
  await context.setOffline(true);
  await context.route(/^https?:/, (route) => route.abort());
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  await check(await context.newPage(), new URL('/index.html', worker.url()).href);
} finally {
  await context.close();
}
