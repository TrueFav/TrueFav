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
    for(const [event,name] of [[chrome.commands.onCommand,'command'],[chrome.action.onClicked,'iconClick']]){
      const add=event.addListener.bind(event);
      event.addListener=fn=>{globalThis[name]=fn;add(fn);};
    }
    const title=chrome.action.setTitle.bind(chrome.action);
    globalThis.titles=[];
    chrome.action.setTitle=async options=>{globalThis.titles.push(options.title);return title(options);};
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
  assert((await worker.evaluate(() => globalThis.titles)).some((t) => t.includes('PrivateFixture')));
  console.log('PASS immediate right-click and X saves isolated');
  async function panel(quick, url) {
    const user = await context.newPage();
    await user.goto(base + url);
    await user.bringToFront();
    await worker.evaluate(async (quick) => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (quick) globalThis.command('quick-search', tab);
      else await globalThis.iconClick(tab);
    }, quick);
    const match = /\/page-panel\.html$/;
    const frame =
      user.frame({ url: match }) ??
      (await user.waitForEvent('framenavigated', { predicate: (f) => match.test(f.url()), timeout: 8000 }));
    const select = frame.locator('select.profile-picker').first();
    await select.waitFor({ timeout: 7000 });
    assert.equal(await select.inputValue(), '');
    return { user, frame, select };
  }
  const quick = await panel(true, 'lookup');
  const input = quick.frame.locator('.quick-input');
  await input.fill('Page');
  await quick.user.waitForTimeout(300);
  assert.equal(await quick.frame.locator('.quick-result').count(), 0);
  await quick.select.selectOption({ label: 'PrivateFixture' });
  assert.equal(await input.inputValue(), '');
  await input.fill('Page 1');
  await quick.frame.locator('.quick-result').filter({ hasText: 'Page 1' }).waitFor({ timeout: 5000 });
  assert.equal(await quick.frame.locator('.quick-primary').getAttribute('data-intent'), 'lookup');
  // 文字だけで確定した場合はWeb検索やメインへの転送を行わず、選んだ一覧に移る。
  await Promise.race([
    quick.user.keyboard.down('Enter'),
    page.waitForFunction(() => document.querySelector('input[type=search]')?.value === 'Page 1', undefined, {
      timeout: 6000,
    }),
  ]);
  await page.waitForFunction(
    () => document.querySelector('input[type=search]')?.value === 'Page 1',
    undefined,
    { timeout: 6000 },
  );
  await quick.user.keyboard.up('Enter');
  await page.locator('input[type=search]').first().fill('');
  assert.equal(await main.locator('input[type=search]').first().inputValue(), '');
  await quick.user.close();
  // メインの一覧や閲覧中のページに追加プロファイルのカードを渡さずに開く。
  for (const fromQuick of [true, false]) {
    const selected = await panel(fromQuick, 'lookup');
    await selected.select.selectOption({ label: 'PrivateFixture' });
    if (fromQuick) await selected.frame.locator('.quick-input').fill('Page 1');
    await selected.frame
      .locator(fromQuick ? '.quick-choice' : '.panel-row')
      .filter({ hasText: 'Page 1' })
      .first()
      .locator(fromQuick ? '.quick-detail' : '.panel-detail')
      .click();
    const detail = page.locator('dialog.card-detail[open]');
    await detail.locator('.detail-title').filter({ hasText: 'Page 1' }).waitFor();
    assert.equal(await main.locator('dialog.card-detail[open]').count(), 0);
    await page.keyboard.press('Escape');
    await detail.waitFor({ state: 'hidden' });
    await selected.user.close();
  }
  console.log('PASS 追加プロファイルの検索・サイドバーから対象の一覧だけでカード詳細を表示');
  const side = await panel(false, 'profile-page');
  assert.equal(await side.frame.locator('a.panel-item').count(), 0);
  await side.select.selectOption({ label: 'PrivateFixture' });
  await side.frame.locator('a.panel-item').filter({ hasText: 'Page 1' }).waitFor({ timeout: 5000 });
  const pinInProfile = side.frame.locator('.panel-row').filter({ hasText: 'Page 1' }).locator('.pin-link');
  await pinInProfile.click();
  await side.frame.locator('.pin-link[aria-pressed=true]').waitFor();
  await side.frame.locator('.panel-save').click();
  await side.frame.locator('.panel-status').filter({ hasText: 'PrivateFixture' }).waitFor({ timeout: 5000 });
  await side.frame
    .locator('a.panel-item')
    .filter({ hasText: 'Page profile-page' })
    .waitFor({ timeout: 5000 });
  assert.match(await side.frame.locator('.panel-item').first().innerText(), /Page 1/);
  await side.select.selectOption('');
  assert.equal(await side.frame.locator('a.panel-item').count(), 0);
  await side.frame.locator('.panel-save').click();
  await main
    .locator('.post-grid')
    .getByText('Page profile-page', { exact: true })
    .first()
    .waitFor({ timeout: 5000 });
  await side.user.close();
  console.log('PASS explicit Quick Search and sidebar isolation, local-only query and destination override');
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
  const lockPanel = await panel(false, 'lock-check');
  await lockPanel.select.selectOption({ label: 'PrivateFixture' });
  await lockPanel.frame.locator('a.panel-item').filter({ hasText: 'Page 1' }).waitFor({ timeout: 5000 });
  await page.evaluate(() => document.querySelector('.profile-exit').click());
  await lockPanel.frame.locator('.panel-status').filter({ hasText: 'ロック' }).waitFor({ timeout: 5000 });
  assert.equal(await lockPanel.frame.locator('.panel-save,a.panel-item').count(), 0);
  assert.doesNotMatch(await lockPanel.frame.locator('body').textContent(), /PrivateFixture|profile-page/);
  await lockPanel.user.close();
  console.log('PASS active sidebar cleared when the profile locks');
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
