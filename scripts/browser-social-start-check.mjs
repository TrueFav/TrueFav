// npm run build:web 後に実行。空のプロファイルに拡張を読み込み、権限要求と
// スクリプト登録は模擬する。実際のSNSを開かず、Web版も手元のファイルだけで検査する。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

const fixture = 'https://social-start.invalid';
const web = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const html = (await readFile(resolve(web, 'index.html'), 'utf8')).replace(/<link rel="manifest"[^>]*>/, '');
const context = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), {
  width: 1280,
  height: 900,
});
const errors = [];
const key = 'truefav-social-start';
const historyKey = 'truefav:quick-search:history';
const sites = [
  'x',
  'pixiv',
  'youtube',
  'bluesky',
  'misskey',
  'tiktok',
  'niconico',
  'seiga',
  'mastodon',
].sort();
const chosen = ['https://bsky.app/*', 'https://www.youtube.com/*'];

function mockSites() {
  localStorage.setItem('truefav-language', 'ja');
  const api = window.browser?.runtime?.id ? window.browser : chrome;
  const stateKey = 'social-start-fixture';
  const state = JSON.parse(sessionStorage.getItem(stateKey) ?? 'null') ?? {
    requests: [],
    scripts: [],
    granted: [],
  };
  const keep = () => sessionStorage.setItem(stateKey, JSON.stringify(state));
  window.mockSites = state;
  window.allowSites = false;
  window.testShortcut = 'Ctrl+Shift+H';
  api.commands.getAll = async () => [{ name: 'quick-search', shortcut: window.testShortcut }];
  api.permissions.request = async (request) => {
    state.requests.push(request);
    if (window.allowSites) state.granted.push(...(request.origins ?? []), ...(request.permissions ?? []));
    keep();
    return window.allowSites;
  };
  api.permissions.remove = async ({ permissions }) => {
    state.granted = state.granted.filter((item) => !permissions.includes(item));
    keep();
    return true;
  };
  api.permissions.contains = async ({ origins = [], permissions = [] }) =>
    [...origins, ...permissions].every((p) => state.granted.includes(p));
  api.scripting.getRegisteredContentScripts = async (options) =>
    state.scripts.filter((script) => !options?.ids || options.ids.includes(script.id));
  api.scripting.registerContentScripts = async (scripts) => {
    state.scripts.push(...scripts);
    keep();
  };
  api.scripting.unregisterContentScripts = async (options) => {
    state.scripts = state.scripts.filter((script) => !options.ids.includes(script.id));
    keep();
  };
}

async function readState(page) {
  return page.evaluate(async (key) => {
    const saved = await chrome.storage.local.get([key, 'truefav-social-sites', 'truefav-settings']);
    const { requests, scripts } = window.mockSites;
    return {
      pending: saved[key] === true,
      x: saved['truefav-settings']?.captureEnabled ?? true,
      sites: (saved['truefav-social-sites'] ?? []).map((site) => site.network).sort(),
      requests: requests.map((r) => (r.origins ? { ...r, origins: [...r.origins].sort() } : r)),
      registered: scripts.flatMap((script) => script.matches).sort(),
    };
  }, key);
}

async function checkLayout(page, width) {
  await page.setViewportSize({ width, height: 900 });
  const panel = page.locator('#social-start');
  assert.ok(
    await panel.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      return (
        rect.width > 0 &&
        rect.left >= -1 &&
        rect.right <= innerWidth + 1 &&
        node.scrollWidth <= node.clientWidth + 1
      );
    }),
    '初回案内の横幅 ' + width,
  );
  for (const selector of ['#social-start-title', '#social-start-apply', '#social-start-later'])
    await panel.locator(selector).waitFor();
  if (process.env.TRUEFAV_SOCIAL_START_SHOTS)
    await panel.screenshot({ path: 'test-results/social-start-' + width + '.png', animations: 'disabled' });
}

try {
  context.setDefaultTimeout(12000);
  context.on('weberror', (error) => errors.push(error.error().message));
  await context.setOffline(true);
  await context.route(/^https?:/, (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.origin === fixture) {
      if (url.pathname === '/index.html') return route.fulfill({ contentType: 'text/html', body: html });
      if (
        /^\/(?:assets|icons)\/[\w.-]+\.(?:js|css|png|svg)$/.test(url.pathname) ||
        url.pathname === '/instagram-demo.mp4'
      )
        return route.fulfill({ path: resolve(web, url.pathname.slice(1)) });
    }
    errors.push('Unexpected request: ' + url.origin);
    return route.abort();
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const index = new URL('index.html', worker.url()).href;
  // CDPで読み込んだChromiumの版によってはインストール通知が来ない。再現した場合はログで区別する。
  const installed = await worker.evaluate(async (key) => {
    const installed = (await chrome.storage.local.get(key))[key] === true;
    if (!installed) await chrome.storage.local.set({ [key]: true });
    return installed;
  }, key);
  await worker.evaluate((name) => chrome.storage.local.set({ [name]: 'offer' }), historyKey);
  console.log('Install marker:', installed ? 'onInstalled' : 'fixture');

  const browserPage = await context.newPage();
  await browserPage.goto(fixture + '/index.html');
  await browserPage.locator('.empty-state').waitFor();
  assert.equal(await browserPage.locator('#social-start').count(), 0);
  assert.equal(await browserPage.locator('.empty-chrome-tips').count(), 0);
  await browserPage.close();

  const page = await context.newPage();
  await page.addInitScript(mockSites);
  const panel = page.locator('#social-start');
  const tips = page.locator('.empty-chrome-tips');
  const pick = (network) => panel.locator('input[type=checkbox][value="' + network + '"]');
  const apply = panel.locator('#social-start-apply');
  const icons = panel.getByRole('checkbox', { name: 'サイトのアイコンを表示', exact: true });
  const history = pick('history');
  const historyChoice = () =>
    page.evaluate(async (name) => (await chrome.storage.local.get(name))[name], historyKey);
  const mode = (key) => panel.locator('input[name=first-use][value="' + key + '"]');
  const sidebar = panel.getByRole('radio', { name: 'ページ内サイドバー', exact: true });
  const library = panel.getByRole('radio', { name: 'TrueFavの一覧', exact: true });
  const panelChoice = () =>
    page.evaluate(async () => {
      const filter = 'truefav:side-panel:filters';
      const placement = 'truefav:side-panel:page';
      const stored = await chrome.storage.local.get([filter, placement]);
      return [stored[filter]?.mode ?? null, stored[placement] ?? null];
    });
  const reoffer = async (configure = true) => {
    await page.evaluate((key) => chrome.storage.local.set({ [key]: true }), key);
    await page.reload();
    await page.locator('.empty-state').waitFor();
    if (configure) await panel.locator('.initial-options-toggle').click();
  };
  const initial = { pending: true, x: true, sites: [], requests: [], registered: [] };
  await page.goto(index + '?demo=1');
  await page.locator('.post-card').first().waitFor();
  assert.equal(await panel.count(), 0);
  assert.equal(await tips.count(), 0);
  assert.deepEqual(await readState(page), initial);
  await page.goto(index);
  await panel.waitFor();
  const configure = panel.locator('.initial-options-toggle');
  assert.equal(await configure.getAttribute('aria-expanded'), 'false');
  assert.ok(await apply.isHidden());
  assert.ok(await page.locator('.empty-state .first-note').isVisible());
  if (process.env.TRUEFAV_SOCIAL_START_SHOTS)
    await page.screenshot({ path: 'test-results/first-extension.png' });
  await configure.press('Enter');
  assert.equal(await configure.getAttribute('aria-expanded'), 'true');
  assert.match(await panel.locator('#first-toolbar-hint').innerText(), /TrueFavを固定/);
  assert.equal(await tips.isVisible(), false, '初回の選択中には同じ設定へ別の場所から誘導しない');
  const values = async (selector) =>
    panel.locator(selector).evaluateAll((items) => items.map((input) => input.value).sort());
  assert.deepEqual(
    await values('.social-start-sites input[type=checkbox]'),
    sites,
    '手動保存専用のサイトを含めず、対象すべてを表示する',
  );
  assert.deepEqual(await values('input[name=first-use]'), ['all', 'bookmarks', 'social']);
  assert.deepEqual(await values('input[name=first-toolbar]'), ['library', 'sidebar']);
  assert.deepEqual(await values('input:checked'), ['favicon', 'history', 'sidebar', 'social', 'x']);
  assert.ok(await icons.isChecked());
  assert.ok(await sidebar.isChecked());
  assert.equal(await historyChoice(), 'offer');
  assert.ok(await history.isChecked());
  assert.match(await history.getAttribute('aria-label'), /Chromeの閲覧履歴/);
  assert.match(await panel.locator('#first-history-hint').innerText(), /最大5件/);
  const defaultPanelChoice = await panelChoice();
  assert.deepEqual(await readState(page), initial);
  const terms = panel.locator('.social-start-terms');
  assert.equal(await terms.isVisible(), false);
  await pick('misskey').check();
  await terms.waitFor();
  await page.locator('.empty-help > summary').click();
  assert.ok(await tips.isHidden(), '初回設定中は使い方を開いても同じ設定を二重に表示しない');
  assert.equal(new URL(await terms.locator('a').getAttribute('href')).hostname, 'support.misskey.io');
  for (const width of [1280, 320]) await checkLayout(page, width);
  await pick('x').uncheck();
  await library.check();
  assert.deepEqual(await readState(page), initial, '選択しただけでは設定を変えず権限も求めない');
  await panel.locator('#social-start-later').click();
  await panel.waitFor({ state: 'detached' });
  assert.equal(await historyChoice(), false);
  const skipped = { ...initial, pending: false };
  await tips.waitFor();
  const shortcut = tips.locator('kbd');
  assert.equal(await shortcut.innerText(), 'Ctrl+Shift+H');
  await tips.getByRole('button', { name: 'クイック検索の設定' }).click();
  await page.locator('#settings-tab-advanced[aria-selected=true]').waitFor();
  await page.locator('.quick-search-settings[open] > summary:focus').waitFor();
  for (const option of ['web', 'tabs', 'history']) {
    const input = page.locator('#quick-search-' + option + ':enabled');
    await input.waitFor();
    assert.equal(await input.isChecked(), false);
  }
  await page.evaluate(() => {
    window.testShortcut = '';
  });
  await page.keyboard.press('Escape');
  await shortcut.filter({ hasText: 'ショートカット未設定' }).waitFor();
  await tips.getByRole('button', { name: 'サイドバーの設定' }).click();
  await page.locator('.side-panel-preferences[open] > summary:focus').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#settings-panel').waitFor({ state: 'hidden' });
  assert.deepEqual(await readState(page), skipped);
  assert.deepEqual(await panelChoice(), defaultPanelChoice, 'あとではアイコンやパネルの設定も変えない');
  await page.reload();
  await page.locator('.empty-state').waitFor();
  assert.equal(await panel.count(), 0);
  assert.deepEqual(await readState(page), skipped);
  console.log('PASS: web and demo excluded, X only, supported sites, Misskey terms, 1280/320px and Not now.');

  await page.setViewportSize({ width: 1280, height: 900 });
  await reoffer();
  await panel.waitFor();
  assert.equal(await history.count(), 0, '未処理のSNS設定だけでは履歴をチェック済みにしない');
  await icons.uncheck();
  await apply.click();
  await panel.waitFor({ state: 'detached' });
  await page.locator('.empty-help > summary').click();
  await tips.waitFor();
  assert.deepEqual(await readState(page), skipped, 'Xのみでは追加権限を求めない');
  assert.deepEqual(await panelChoice(), ['social', true], 'SNS中心でもアイコンはサイドバーが既定');
  await reoffer();
  await panel.waitFor();
  await pick('youtube').check();
  await library.check();
  await mode('bookmarks').check();
  assert.equal(await pick('x').isVisible(), false);
  await mode('all').check();
  assert.ok(await pick('youtube').isChecked());
  await mode('bookmarks').check();
  assert.ok(await library.isChecked(), '表示する内容を変えてもアイコンの選択を維持する');
  assert.ok(await icons.isVisible());
  assert.ok(await icons.isChecked());
  await icons.uncheck();
  await apply.click();
  await panel.waitFor({ state: 'detached' });
  assert.deepEqual(
    await readState(page),
    { ...skipped, x: false },
    'ブックマーク中心ではXを切り、追加サイトへの許可も求めない',
  );
  assert.deepEqual(await panelChoice(), ['bookmarks', false]);
  await page.reload();
  await page.locator('.settings-button').click();
  await page.getByRole('tab', { name: 'SNS連携', exact: true }).click();
  await page.getByLabel('Xと連携', { exact: true }).check();
  await page.waitForFunction(
    async () =>
      (await chrome.storage.local.get('truefav-settings'))['truefav-settings']?.captureEnabled === true,
  );
  // SNS連携の設定画面は、表示のたびに初回案内の印を消す。閉じてから新規導入を再現する。
  await page.getByLabel('Xと連携', { exact: true }).and(page.locator(':enabled')).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#settings-panel').waitFor({ state: 'hidden' });
  await page.goto(index);
  await page.locator('.empty-state').waitFor();
  // 履歴だけを拒否した場合は、追加権限の要らない設定をそのまま保存する。
  await page.evaluate((name) => chrome.storage.local.set({ [name]: 'offer' }), historyKey);
  await reoffer();
  await icons.uncheck();
  await apply.click();
  await panel.waitFor({ state: 'detached' });
  assert.equal(await historyChoice(), false);
  assert.deepEqual(await panelChoice(), ['social', false]);
  assert.deepEqual((await readState(page)).requests, [{ permissions: ['history'] }]);
  await page.evaluate((name) => {
    sessionStorage.removeItem('social-start-fixture');
    return chrome.storage.local.set({ [name]: 'offer' });
  }, historyKey);
  await reoffer();
  await panel.waitFor();
  assert.ok(await library.isChecked(), '既にアイコンの動作が選ばれていれば反映する');
  await sidebar.check();
  await mode('all').check();
  await pick('x').uncheck();
  await pick('youtube').check();
  await pick('bluesky').check();
  assert.deepEqual(await readState(page), initial);
  await apply.click();
  await panel.locator('[role=alert]').filter({ hasText: '許可されません' }).waitFor();
  assert.equal(await tips.isVisible(), false);
  assert.ok(await apply.isEnabled());
  assert.deepEqual(await values('input:checked'), ['all', 'bluesky', 'favicon', 'sidebar', 'youtube']);
  assert.deepEqual(await panelChoice(), ['social', false], '権限拒否後は初期表示も変えない');
  const request = { origins: chosen, permissions: ['favicon', 'history'] };
  assert.deepEqual(
    await readState(page),
    { ...initial, requests: [request] },
    '拒否後はXと追加サイトの設定を変えない',
  );
  assert.equal(await history.isChecked(), false);
  assert.notEqual(await historyChoice(), true);
  await history.check();
  await page.evaluate(() => {
    window.allowSites = true;
  });
  await apply.click();
  await panel.waitFor({ state: 'detached' });
  assert.equal(await historyChoice(), true);
  const applied = {
    pending: false,
    x: false,
    sites: ['bluesky', 'youtube'],
    registered: chosen,
    requests: [request, request],
  };
  assert.deepEqual(await readState(page), applied);
  assert.deepEqual(await panelChoice(), ['all', true]);
  // 設定済みなら未処理の印が残った場合も案内と権限要求を繰り返さない。
  await reoffer(false);
  await page.waitForFunction(async (key) => (await chrome.storage.local.get(key))[key] !== true, key);
  assert.equal(await panel.count(), 0);
  assert.deepEqual(await readState(page), applied);
  assert.deepEqual(errors, []);
  console.log(
    'PASS: default site icon and Chrome history choices, no permission for X alone, combined request, denial, retry and retained settings.',
  );
} finally {
  await context.close();
}
