// 普段のChromeとクラウドには接続せず、架空のページで拡張の保存先を切り替える。
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { launchFixture } from './extension-fixture.mjs';
const root = await mkdtemp(join(tmpdir(), 'truefav-profile-capture-'));
const build = join(root, 'extension');
const base = 'https://library.example/';
const password = 'PrivateFixtureOnly213';
let context;
try {
  await cp(resolve(process.env.TRUEFAV_BUILD || 'dist'), build, { recursive: true });
  const manifest = join(build, 'manifest.json');
  const info = JSON.parse(await readFile(manifest, 'utf8'));
  info.host_permissions = [base + '*'];
  await writeFile(manifest, JSON.stringify(info));
  const workerFile = join(build, 'background.js');
  await writeFile(
    workerFile,
    `
    const menu = chrome.contextMenus.onClicked;
    const register = menu.addListener.bind(menu);
    menu.addListener = fn=>{ globalThis.rightClick=fn;register(fn); };
  ` + (await readFile(workerFile, 'utf8')),
  );
  context = await launchFixture(join(root, 'browser'), build, { width: 1250, height: 850 });
  const errors = [];
  context.on('weberror', (e) => errors.push(e.error().message));
  await context.setOffline(true);
  await context.route(/^https?:/, (route) => {
    const url = route.request().url();
    if (url.startsWith(base))
      return route.fulfill({
        contentType: 'text/html',
        body: '<title>Page ' + url.split('/').at(-1) + '</title>',
      });
    if (url === 'https://x.com/home')
      return route.fulfill({
        contentType: 'text/html',
        body: [711, 712, 713]
          .map(
            (id) => `
      <article data-testid="tweet">
      <div data-testid="User-Name"><a href="/fixture">Fixture</a><a href="/fixture/status/${id}"><time datetime="2026-01-01T08:00:00Z">date</time></a></div>
      <div data-testid="tweetText">Fixture post ${id}</div>
      <button id="like${id}" data-testid="like" aria-pressed="false" onclick="this.dataset.testid='unlike';this.setAttribute('aria-pressed','true')">Like</button></article>
      `,
          )
          .join(''),
      });
    return route.abort();
  });
  await context.addInitScript(() => {
    if (location.protocol !== 'chrome-extension:') return;
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (options) {
      return attach.call(this, { ...options, mode: 'open' });
    };
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const page = await context.newPage();
  const library = new URL('/index.html', worker.url()).href;
  await page.goto(library);
  const menu = page.locator('.topbar .profile-menu');
  await menu.waitFor();
  const later = page.locator('#social-start-later');
  if (await later.isVisible()) await later.click();
  await page.locator('.settings-button').click();
  await page.locator('#settings-tab-social').click();
  await page.getByLabel('Xと連携', { exact: true }).and(page.locator(':enabled')).waitFor();
  for (const name of ['Xと連携', 'Xのいいね']) await page.getByLabel(name, { exact: true }).check();
  const confirm = page
    .locator('#settings-panel label.setting-row')
    .filter({ hasText: '保存前に内容を確認' })
    .locator('input')
    .first();
  await confirm.uncheck();
  await page.waitForFunction(
    async () =>
      (await chrome.storage.local.get('truefav-settings'))['truefav-settings']?.confirmBeforeSave === false,
  );
  await page.keyboard.press('Escape');
  await menu.click();
  const form = page.locator('.profile-create');
  await form.locator('[name=profileName]').fill('PrivateFixture');
  await form.locator('[name=lock]').check();
  for (const n of ['password', 'confirm']) await form.locator('[name=' + n + ']').fill(password);
  await form.locator('[type=submit]').click();
  await page.locator('.profile-entry[data-name=PrivateFixture] .profile-open').click();
  await page.locator('.profile-unlock [name=password]').fill(password);
  await page.locator('.profile-unlock [type=submit]').click();
  await page.locator('.profile-exit').waitFor();
  await menu.click();
  await page.getByText('この一覧を既定の保存先にする').click();
  await page.getByText('SNS・右クリック保存の既定の保存先です。').waitFor();
  await page.keyboard.press('Escape');
  const main = await context.newPage();
  await main.goto(library);
  await main.locator('.empty-state').waitFor();
  const site = await context.newPage();
  async function capture(n) {
    const url = base + n;
    await site.goto(url);
    await worker.evaluate(async (url) => {
      const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
      globalThis.rightClick({ pageUrl: url, menuItemId: 'save-bookmark', frameId: 0 }, tab);
    }, url);
  }
  await capture(1);
  await page.locator('.post-grid').getByText('Page 1', { exact: true }).first().waitFor();
  const x = await context.newPage();
  await x.goto('https://x.com/home');
  await x.waitForTimeout(900);
  await x.locator('#like711').click();
  await page.locator('.post-grid').getByText('Fixture post 711').first().waitFor();
  assert.equal(await main.locator('.post-grid .card').count(), 0);
  console.log('PASS immediate right-click and X saves isolated');
  await main.bringToFront();
  await main.locator('.settings-button').click();
  await main.locator('#settings-tab-social').click();
  await main.getByLabel('Xと連携', { exact: true }).and(main.locator(':enabled')).waitFor();
  await main
    .locator('#settings-panel label.setting-row')
    .filter({ hasText: '保存前に内容を確認' })
    .locator('input')
    .first()
    .check();
  await main.waitForFunction(
    async () =>
      (await chrome.storage.local.get('truefav-settings'))['truefav-settings']?.confirmBeforeSave === true,
  );
  await main.keyboard.press('Escape');
  async function choose(trigger, override) {
    const next = context.waitForEvent('page');
    await trigger();
    const popup = await next;
    const options = popup.locator('#capture-library');
    await options.waitFor();
    assert.equal(await options.locator('option:checked').textContent(), 'PrivateFixture');
    if (override && process.env.TRUEFAV_SCREENSHOTS) {
      await popup.setViewportSize({ width: 390, height: 580 });
      await popup.screenshot({ path: join(process.env.TRUEFAV_SCREENSHOTS, 'capture-library.png') });
    }
    if (override) await options.selectOption('');
    await popup.locator('#capture-destination button').first().click();
    return popup;
  }
  const mainReview = await choose(() => capture(2), true);
  await mainReview.locator('.done').click();
  await main.locator('.post-grid').getByText('Page 2', { exact: true }).first().waitFor();
  await x.bringToFront();
  await choose(() => x.locator('#like712').click(), false);
  const editor = page.locator('#truefav-capture-panel');
  await editor.getByText('保存先　PrivateFixture').waitFor();
  await page.evaluate(() => document.documentElement.classList.add('profile-obscured'));
  assert.equal(await editor.isVisible(), false);
  await page.evaluate(() => document.documentElement.classList.remove('profile-obscured'));
  await editor.locator('.done').click();
  await page.locator('.post-grid').getByText('Fixture post 712').first().waitFor();
  assert.equal(await page.locator('.post-grid').getByText('Page 2', { exact: true }).count(), 0);
  console.log('PASS one-time override, prior default retained and private review');
  await page.locator('.profile-exit').click();
  await page.locator('.post-grid').getByText('Page 2', { exact: true }).first().waitFor();
  const stopped = await choose(() => capture(3), false);
  await stopped
    .locator('[role=alert]')
    .filter({ hasText: /ロックを解除/ })
    .waitFor();
  await stopped.close();
  // ロック中に即時保存が来ても、別の一覧の既存カードを編集しない。
  await main.bringToFront();
  await main.locator('.settings-button').click();
  await main.locator('#settings-tab-social').click();
  await main.getByLabel('Xと連携', { exact: true }).and(main.locator(':enabled')).waitFor();
  await main
    .locator('#settings-panel label.setting-row')
    .filter({ hasText: '保存前に内容を確認' })
    .locator('input')
    .first()
    .uncheck();
  await main.waitForFunction(
    async () =>
      (await chrome.storage.local.get('truefav-settings'))['truefav-settings']?.confirmBeforeSave === false,
  );
  await main.keyboard.press('Escape');
  await capture(4);
  await x.bringToFront();
  await x.locator('#like713').click();
  await x.waitForTimeout(2600);
  await main.reload();
  await main.locator('.post-grid').getByText('Page 2', { exact: true }).first().waitFor();
  assert.doesNotMatch(await main.locator('.post-grid').innerText(), /Page [134]|Fixture post/);
  await main.locator('.profile-menu').first().click();
  await main.getByText('既定の保存先をメインに戻す').click();
  await main.getByText('SNS・右クリック保存の既定の保存先です。').waitFor();
  await main.keyboard.press('Escape');
  await capture(5);
  await main.locator('.post-grid').getByText('Page 5', { exact: true }).first().waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS locked destination blocked without fallback');
} finally {
  await context?.close();
  await rm(root, { recursive: true, force: true });
}
