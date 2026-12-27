// 実サイトや普段のブラウザに接続しない。試験用のコピーでChromeのアイコン操作と
// 許可ダイアログの結果だけを模擬し、注入、登録、フレーム、検索、保存は拡張本体を使う。
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

const temp = await mkdtemp(join(tmpdir(), 'truefav-rail-'));
const dir = join(temp, 'extension');
const host = 'https://walk.example';
const start = host + '/cafe';
const second = 'http://park.example/garden';
const auto = 'truefav:side-panel:auto';
const choice = 'truefav:side-panel:page';
const closedKey = 'truefav:side-panel:closed';
const closeLabel = 'すべてのタブでサイドバーを閉じる';
const hideKey = 'truefav:side-panel:hide-seconds';
const widthKey = 'truefav:side-panel:width';
const w = 1160,
  h = 760;
const errors = [];
let context;
async function screenshot(page, name) {
  if (process.env.TRUEFAV_SCREENSHOTS)
    await page.screenshot({
      path: join(process.env.TRUEFAV_SCREENSHOTS, name + '.png'),
      animations: 'disabled',
    });
}
try {
  await cp(resolve(process.env.TRUEFAV_BUILD || 'dist'), dir, { recursive: true });
  const file = join(dir, 'manifest.json');
  const manifest = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(manifest.host_permissions, undefined);
  assert.deepEqual(manifest.optional_permissions, ['favicon', 'tabs', 'bookmarks', 'webRequest', 'history']);
  assert.ok(manifest.permissions.includes('search'));
  assert.equal(manifest.permissions.includes('sidePanel'), false);
  assert.equal(manifest.side_panel, undefined);
  assert.deepEqual(
    manifest.web_accessible_resources.map((r) => r.resources),
    [['page-panel.html']],
  );
  manifest.host_permissions = manifest.optional_host_permissions;
  delete manifest.optional_host_permissions;
  await writeFile(file, JSON.stringify(manifest));
  const path = join(dir, 'background.js');
  const original = await readFile(path, 'utf8');
  await writeFile(
    path,
    `
    const add = chrome.action.onClicked.addListener.bind(chrome.action.onClicked);
    chrome.action.onClicked.addListener = fn => { self.clickAction = fn; add(fn); };
  ` + original,
  );
  context = await launchFixture(join(temp, 'profile'), dir, { width: w, height: h });
  context.setDefaultTimeout(5500);
  context.on('weberror', (e) => errors.push(e.error().message));
  await context.setOffline(true);
  await context.route(/^https?:/, (route) => {
    const url = route.request().url();
    if ([start, second].includes(url) && route.request().isNavigationRequest()) {
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><html lang="ja"><head><title>川沿いの喫茶店</title><link rel="icon" href="data:,"><style>body{background:#eef2f3;margin:10vh 12vw;color:#18313d;font:18px/1.8 sans-serif}h1{font-size:36px} iframe,button{display:none!important} body > * {max-width:500px}</style></head>
        <body><article><h1>川沿いの喫茶店</h1><p>窓際の席から、遊歩道の並木を眺める。<br>散歩の途中に立ち寄りたいお店。</p></article></body></html>`,
      });
    }
    errors.push(url);
    return route.abort();
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const index = new URL('/index.html', worker.url()).href;
  // 試験プロファイルの確認画面だけ、入力と保存の検査用に内側を開く。
  await context.addInitScript((url) => {
    if (location.href.split('#')[0] !== url) return;
    const original = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (options) {
      return original.call(this, { ...options, mode: 'open' });
    };
  }, new URL('/review.html', worker.url()).href);
  const library = await context.newPage();
  await library.goto(index);
  await library.locator('.empty-state').waitFor();
  await library.evaluate(() => {
    window.requests = [];
    const api = window.browser?.runtime?.id ? window.browser : chrome;
    api.permissions.request = async (data) => {
      if (data.permissions) {
        window.iconRequest = data.permissions;
        return false;
      }
      window.requests.push(data.origins);
      return !!window.granted;
    };
  });
  await library.getByRole('button', { name: 'URLを追加', exact: true }).click();
  const form = library.locator('#bookmark-form');
  await form.locator('input[type=url]').fill(host + '/books');
  await form.getByLabel('タイトル', { exact: true }).fill('森の古書店');
  await form.locator('input[name=tags]').fill('散歩');
  await library.getByRole('dialog').getByRole('button', { name: '保存する', exact: true }).click();
  await form.waitFor({ state: 'detached' });
  await library.locator('.settings-button').click();
  const general = library.locator('#settings-tab-general');
  const advanced = library.locator('#settings-tab-advanced');
  const prefs = library.locator('.side-panel-preferences');
  const expand = library.locator('.side-panel-preferences > summary');
  await general.click();
  assert.equal(await prefs.count(), 0, '基本設定にはサイドバー設定を表示しない');
  await screenshot(library, 'settings-general');
  await general.press('ArrowRight');
  assert.equal(await advanced.getAttribute('aria-selected'), 'true', '基本設定の次は詳細設定');
  assert.equal(
    await library.locator('#settings-panel').getAttribute('aria-labelledby'),
    'settings-tab-advanced',
  );
  await screenshot(library, 'settings-advanced');
  const direct = prefs.locator('[value=library]');
  const page = prefs.locator('[value=page]');
  const always = prefs.locator('[name="' + auto + '"]');
  assert.equal(await page.isVisible(), false, '詳細設定を開いた直後はサイドバー設定を折りたたむ');
  const icons = library.locator('#settings-panel > [data-setting=siteIcons] input');
  await icons.waitFor();
  assert.equal(await prefs.locator('[data-setting=siteIcons]').count(), 0);
  assert.equal(await icons.isChecked(), false);
  const settingsSearch = library.locator('.settings-find input');
  await settingsSearch.fill('ファビコン');
  await settingsSearch.press('Enter');
  await library.locator('[data-setting=siteIcons].settings-found').waitFor();
  assert.equal(await page.isVisible(), false, '検索でアイコンの設定を開いてもサイドバー設定は展開しない');
  assert.equal(await library.evaluate(() => window.iconRequest), undefined);
  await icons.click();
  await library.waitForFunction(
    () => window.iconRequest && !document.querySelector('[data-setting=siteIcons] input').checked,
  );
  assert.deepEqual(await library.evaluate(() => window.iconRequest), ['favicon']);
  await library.locator('[data-setting=siteIcons] [role=status]').filter({ hasText: 'オフのまま' }).waitFor();
  await expand.click();
  await prefs.locator('[value=page]:checked').waitFor({ state: 'attached' });
  await always.waitFor();
  assert.equal(await prefs.locator('[value=standard]').count(), 0);
  assert.equal(await prefs.locator('[name="truefav:side-panel:compact"]').count(), 0);
  await page.check();
  await always.waitFor();
  assert.equal(await always.isChecked(), false);
  assert.deepEqual(await library.evaluate(() => window.requests), []);
  const hide = prefs.locator('[name="' + hideKey + '"]');
  const seconds = prefs.locator('#page-panel-hide-seconds');
  assert.equal(await hide.isChecked(), false);
  assert.equal(await seconds.isVisible(), false);
  const waitValue = async (key, value) =>
    library.waitForFunction(async ([k, v]) => (await chrome.storage.local.get(k))[k] === v, [key, value]);
  await always.scrollIntoViewIfNeeded();
  await screenshot(library, 'sidebar-settings');
  const site = await context.newPage();
  await site.goto(start);
  const click = () =>
    worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      await self.clickAction(tab);
    });
  const railCount = () => site.evaluate(() => document.querySelectorAll('html > div').length);
  const checkRail = async (n, target = site) =>
    target.waitForFunction((n) => document.querySelectorAll('html > div').length === n, n, { polling: 60 });
  const frameUrl = /\/page-panel\.html$/;
  const getPanel = async (target = site) => {
    const panel =
      target.frames().find((f) => frameUrl.test(f.url())) ??
      (await target.waitForEvent('framenavigated', { predicate: (f) => frameUrl.test(f.url()) }));
    await panel.locator('#panel[data-in-page=true] .panel-search').waitFor();
    return panel;
  };
  const checkWidth = async (frame, outer) => {
    await frame.waitForFunction((n) => innerWidth >= n - 2 && innerWidth <= n, outer);
    assert.ok(await frame.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '幅 ' + outer);
  };
  const resize = async (from, to) => {
    await site.waitForFunction((x) => {
      const host = document.querySelector('html > div');
      return document.elementFromPoint(innerWidth - x - 4, innerHeight / 2) === host;
    }, from);
    await site.mouse.move(w - from, h / 2);
    await site.mouse.down();
    await site.mouse.move(w - to, h / 2, { steps: 8 });
    await site.mouse.up();
  };
  await site.bringToFront();
  const width = await site.evaluate(() => document.body.offsetWidth);
  assert.equal(await railCount(), 0);
  await click();
  await checkRail(1);
  assert.equal(await site.evaluate(() => document.body.offsetWidth), width);
  assert.equal(await site.evaluate(() => document.querySelector('html > div').shadowRoot), null);

  const panel = await getPanel();
  await panel.locator('.folder-list').getByText('散歩', { exact: true }).waitFor();
  assert.equal(await site.evaluate(() => document.body.innerText.includes('森の古書店')), false);
  assert.equal(await panel.locator('img').count(), 0, '未許可の場合はアイコンを取得しない');
  const dimensions = await panel.evaluate(() => [innerWidth, document.documentElement.scrollWidth]);
  assert.ok(
    dimensions[0] >= 176 && dimensions[0] <= 180 && dimensions[1] <= dimensions[0],
    String(dimensions),
  );
  await panel.waitForFunction(() => !document.getAnimations().length);
  await screenshot(site, 'sidebar-open');
  await site.mouse.move(w - 20, h / 2);
  await site.mouse.click(200, 180);
  await site.keyboard.press('Escape');
  await site.waitForTimeout(450);
  await checkRail(1);
  await checkWidth(panel, 180);
  await resize(180, 78);
  await checkWidth(panel, 112);
  await waitValue(widthKey, 112);
  await screenshot(site, 'sidebar-narrow');
  await resize(112, 475);
  await checkWidth(panel, 400);
  await waitValue(widthKey, 400);
  await resize(400, 136);
  await checkWidth(panel, 136);
  await waitValue(widthKey, 136);
  const search = panel.locator('input[type=search]');
  await search.fill('古書店');
  await panel.getByRole('heading', { name: '検索結果', exact: true }).waitFor();
  await panel.locator('a.panel-item').getByText('森の古書店').waitFor();
  await panel.locator('.pin-link').click();
  await panel.locator('.pin-link[aria-pressed=true]').waitFor();
  await search.press('Escape');
  assert.equal(await search.inputValue(), '');
  await checkRail(1);
  await search.press('Escape');
  await checkRail(0);
  await site.mouse.move(w - 20, h / 2);
  await site.waitForTimeout(350);
  assert.equal(await railCount(), 0, '端に触れても再表示しない');
  await screenshot(site, 'sidebar-closed');
  await click();
  await checkRail(1);
  const reopened = await getPanel();
  await checkWidth(reopened, 136);
  const opened = context.waitForEvent('page');
  await reopened.locator('.panel-save').click();
  const review = await opened;
  await Promise.all([
    review.waitForEvent('close'),
    review.getByRole('button', { name: '保存する', exact: true }).click(),
  ]);
  await site.bringToFront();
  const saved = await getPanel();
  await saved.locator('.panel-current:not([hidden])').waitFor();
  const detached = site.waitForEvent('framedetached', { predicate: (item) => item === saved });
  await saved.locator('.panel-library').click();
  await library.waitForFunction(async () => (await chrome.tabs.getCurrent()).active);
  await detached;
  assert.equal(site.frames().length, 1, '非表示タブの一覧は破棄する');
  await site.bringToFront();
  const restored = await getPanel();
  await restored.locator('.pin-link[aria-pressed=true]').waitFor();
  await checkWidth(restored, 136);
  await click();
  await checkRail(0);
  console.log('PASS アイコンで直接開閉、外側クリック・Esc、幅変更と記憶、検索、固定、保存、タブ復帰');

  await library.bringToFront();
  await hide.check();
  await waitValue(hideKey, 5);
  assert.equal(await seconds.inputValue(), '5');
  await seconds.fill('301');
  await seconds.press('Enter');
  assert.equal(await seconds.inputValue(), '5');
  await seconds.fill('1');
  await seconds.press('Enter');
  await waitValue(hideKey, 1);
  await general.click();
  assert.equal(await prefs.count(), 0);
  await advanced.click();
  await expand.click();
  await seconds.and(library.locator(':enabled')).waitFor();
  assert.equal(await hide.isChecked(), true);
  assert.equal(await seconds.inputValue(), '1', '設定タブを往復しても自動非表示の秒数を保持する');
  await seconds.scrollIntoViewIfNeeded();
  await screenshot(library, 'sidebar-auto-hide');
  assert.deepEqual(await library.evaluate(() => window.requests), []);
  await site.bringToFront();
  await click();
  await checkRail(1);
  const timed = await getPanel();
  await timed.locator('input[type=search]').hover();
  await site.waitForTimeout(1150);
  assert.equal(await railCount(), 1);
  await site.mouse.move(200, 180);
  await site.waitForTimeout(550);
  await site.mouse.move(w - 30, 85);
  await site.waitForTimeout(650);
  assert.equal(await railCount(), 1, '戻るとタイマーを解除する');
  await site.mouse.move(200, 180);
  await checkRail(0);
  await waitValue(closedKey, false);
  await library.bringToFront();
  await hide.uncheck();
  await waitValue(hideKey, 0);
  assert.equal(await seconds.isVisible(), false);
  await site.bringToFront();
  await click();
  await checkRail(1);
  const sticky = await getPanel();
  await sticky.locator('input[type=search]').hover();
  await site.mouse.move(200, 180);
  await site.waitForTimeout(1200);
  assert.equal(await railCount(), 1, '自動非表示は任意');
  const extra = await context.newPage();
  await extra.goto(second);
  await extra.bringToFront();
  await checkRail(0, extra);
  // 新しいタブへの自動表示はオフ。両方を閉じたあと、元のタブだけで再開する。
  await site.bringToFront();
  await click();
  await checkRail(0);
  await waitValue(closedKey, true);
  await click();
  await checkRail(1);
  await checkRail(1, extra);
  assert.equal(extra.frames().length, 1, '非表示タブでは一覧をまだ読み込まない');
  await extra.bringToFront();
  const other = await getPanel(extra);
  await checkRail(1);
  await other.getByRole('button', { name: closeLabel }).click();
  await waitValue(closedKey, true);
  await checkRail(0, extra);
  await checkRail(0);
  await site.bringToFront();
  await checkRail(0);
  await click();
  await getPanel();
  await checkRail(1, extra);
  await extra.bringToFront();
  await getPanel(extra);
  await click();
  await checkRail(0);
  await checkRail(0, extra);
  await waitValue(closedKey, true);
  await extra.close();
  await site.bringToFront();
  await checkRail(0);
  console.log('PASS 未表示タブも含めて開く、×・アイコンでの全タブ一括非表示と再開');
  console.log('PASS 自動非表示の初期オフ・秒数・再進入・解除、常時表示の権限不要');
  // ページ側が公開されたHTMLを直接埋め込んでも、ライブラリのスクリプトは起動しない。
  const url = await worker.evaluate(() => chrome.runtime.getURL('page-panel.html'));
  await site.evaluate((src) => {
    const iframe = document.createElement('iframe');
    iframe.src = src;
    document.body.append(iframe);
    return new Promise((resolve) => (iframe.onload = resolve));
  }, url);
  const blank = site.frames().find((f) => frameUrl.test(f.url()));
  assert.ok(blank);
  await site.evaluate(() =>
    document.querySelector('iframe').contentWindow.postMessage('invalid', '*', [new MessageChannel().port1]),
  );
  assert.equal(await blank.locator('#panel').innerText(), '');
  assert.equal(await blank.locator('script[src="side-panel.js"]').count(), 0);
  await site.goto(second);
  assert.equal(await railCount(), 0);
  await library.bringToFront();
  await always.click();
  await prefs.getByRole('status').filter({ hasText: '自動表示を有効にできませんでした' }).waitFor();
  await library.waitForFunction((k) => !document.querySelector('[name="' + k + '"]').checked, auto);
  assert.equal(
    await worker.evaluate(
      async () => (await chrome.scripting.getRegisteredContentScripts({ ids: ['truefav-page-rail'] })).length,
    ),
    0,
  );
  await library.evaluate(() => (window.granted = true));
  await always.click();
  await library.waitForFunction(async (k) => (await chrome.storage.local.get(k))[k] === true, auto);
  assert.deepEqual(await library.evaluate(() => window.requests), [
    manifest.host_permissions,
    manifest.host_permissions,
  ]);
  await site.bringToFront();
  await site.reload();
  await checkRail(1);
  await site.goto(start);
  await checkRail(1);
  const automatic = await getPanel();
  await automatic.waitForFunction(() => document.readyState === 'complete');
  await resize(136, 95);
  await waitValue(widthKey, 112);
  await checkWidth(automatic, 112);
  await screenshot(site, 'sidebar-saved');
  await automatic.getByRole('button', { name: closeLabel }).click();
  await waitValue(closedKey, true);
  await checkRail(0);
  await site.reload();
  const newTab = await context.newPage();
  await newTab.goto(second);
  await newTab.bringToFront();
  await newTab.waitForTimeout(350);
  await checkRail(0);
  await checkRail(0, newTab);
  assert.equal(newTab.frames().length, 1);
  assert.equal(site.frames().length, 1);
  await waitValue(auto, true);
  await click();
  await getPanel(newTab);
  await checkRail(1);
  await site.bringToFront();
  await checkWidth(await getPanel(), 112);
  await click();
  await checkRail(0, newTab);
  await checkRail(0);
  await newTab.close();
  await waitValue(auto, true);
  console.log('PASS 自動表示オンでも閉じたまま。新しいタブ・再読み込み・幅の復元');
  // 各言語で、狭い枠の中に検索とタグ、保存済み表示が収まることを確認する。
  for (const lang of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW']) {
    await library.evaluate((value) => localStorage.setItem('truefav-language', value), lang);
    await site.reload();
    await click();
    await checkRail(1);
    const narrow = await getPanel();
    await narrow.locator('.panel-current:not([hidden])').waitFor();
    assert.equal(await narrow.locator('html').getAttribute('lang'), lang);
    await checkWidth(narrow, 112);
    await narrow.locator('.panel-settings summary').click();
    await screenshot(site, 'sidebar-saved-' + lang);
    const fits = await narrow.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth &&
        Array.from(document.querySelectorAll('input,select,button')).every((e) => {
          const box = e.getBoundingClientRect();
          return !box.width || (box.left >= -1 && box.right <= innerWidth + 1);
        }),
    );
    assert.ok(fits, lang);
    await narrow.locator('header button').last().click();
    await checkRail(0);
  }
  await library.evaluate(() => localStorage.setItem('truefav-language', 'ja'));
  await site.reload();
  await click();
  await checkRail(1);
  await library.bringToFront();
  await direct.check();
  await library.waitForFunction(
    async ([mode, auto]) => {
      const settings = await chrome.storage.local.get([mode, auto]);
      return settings[mode] === false && settings[auto] === false;
    },
    [choice, auto],
  );
  await checkRail(0);
  assert.equal(await always.isVisible(), false);
  await site.reload();
  assert.equal(await railCount(), 0);
  assert.equal(
    await worker.evaluate(
      async () => (await chrome.scripting.getRegisteredContentScripts({ ids: ['truefav-page-rail'] })).length,
    ),
    0,
  );
  assert.deepEqual(errors, []);
  console.log('PASS 不正な埋め込み拒否、常時表示の拒否・許可、HTTP/HTTPS、一覧を選んで解除');
} finally {
  await context?.close();
  await rm(temp, { recursive: true, force: true });
}
