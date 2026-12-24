// 隔離した架空のページから、本物のページ内サイドバーと拡張の一覧を行き来する。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { launchSidebarFixture } from './extension-fixture.mjs';

const { context, worker, open, close, siteUrl } = await launchSidebarFixture(
  resolve(process.argv[2] || process.env.TRUEFAV_BUILD || 'dist'),
  {
    width: 1366,
    height: 900,
  },
  { favicon: true },
);
const errors = [];
const filters = 'truefav:side-panel:filters';
const action = 'truefav:side-panel:page';
const article = 'https://walk.example/park';
const report = 'https://walk.example/map';
const tweet = 'https://x.com/walk/status/123456';
const video = 'https://www.youtube.com/watch?v=abcdefghijk';

async function add(library, url, title, tag) {
  await library.bringToFront();
  await library.getByRole('button', { name: 'URLを追加', exact: true }).click();
  const form = library.locator('#bookmark-form');
  await form.locator('input[type=url]').fill(url);
  await form.getByLabel('タイトル', { exact: true }).fill(title);
  await form.locator('input[name=tags]').fill(tag);
  await library.getByRole('dialog').getByRole('button', { name: '保存する', exact: true }).click();
  await form.waitFor({ state: 'detached' });
  await library.locator('.post-grid a.page-title[href="' + url + '"]').waitFor();
}

async function links(panel, ...urls) {
  // タブ復帰時の読み込みや検索の完了を待つ。
  await panel.waitForFunction(
    (expected) => {
      const links = [...document.querySelectorAll('a.panel-item')];
      return links.length === expected.length && expected.every((url) => links.some((a) => a.href === url));
    },
    urls,
    { polling: 75 },
  );
  assert.equal(await panel.locator('.panel-item').count(), urls.length);
}

async function defaults(page, mode, tag = '', network = '') {
  await page.waitForFunction(
    async ([key, mode, tag, network]) => {
      const value = (await chrome.storage.local.get(key))[key];
      return value?.mode === mode && (value.tag ?? '') === tag && (value.network ?? '') === network;
    },
    [filters, mode, tag, network],
    { polling: 75 },
  );
}

async function checkLayout(panel, width) {
  await panel.evaluate((n) => chrome.storage.local.set({ 'truefav:side-panel:width': n }), width);
  await panel.waitForFunction((n) => innerWidth >= n - 2 && innerWidth <= n, width);
  const overflow = await panel.evaluate(() => {
    const nodes = document.querySelectorAll('button, select, input, .panel-item, .panel-settings');
    const errors = [];
    if (document.documentElement.scrollWidth > innerWidth + 1) errors.push('document');
    for (const element of nodes) {
      const box = element.getBoundingClientRect();
      if (box.width && (box.left < -1 || box.right > innerWidth + 1))
        errors.push(element.className || element.tagName);
    }
    return errors;
  });
  assert.deepEqual(overflow, [], 'サイドバーの横幅 ' + width);
}

async function checkSearch(panel) {
  // 実際の検索権限を使い、このフレームでのみ実行先を模擬する。
  await panel.evaluate(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    window.searchRequests = [];
    chrome.runtime.sendMessage = (message, ...args) => {
      if (message?.type !== 'truefav:quick-search:run') return send(message, ...args);
      window.searchRequests.push([message.action, message.text]);
      return Promise.resolve(true);
    };
  });
  const search = panel.locator('input[type=search]');
  const action = panel.locator('.panel-search-action');
  const requests = () => panel.evaluate(() => window.searchRequests);
  await panel.locator('input[placeholder="検索 / URL"]').waitFor();
  await panel.evaluate(() => chrome.storage.local.set({ 'truefav:quick-search:web': false }));
  await panel.locator('input[type=search]:not([placeholder="検索 / URL"])').waitFor();
  await search.fill('端末内のみ');
  await links(panel);
  await search.press('Shift+Enter');
  assert.deepEqual(await requests(), [['lookup', '端末内のみ']]);
  await panel.evaluate(() => chrome.storage.local.set({ 'truefav:quick-search:web': true }));
  await panel.locator('input[placeholder="検索 / URL"]').waitFor();
  assert.equal(await action.isVisible(), false, '切り替え前の入力はWebへ送らない');
  await search.press('Enter');
  await search.fill('散歩道');
  await action.filter({ hasText: 'Webで検索' }).waitFor();
  await checkLayout(panel, 112);
  const selected = panel.locator('a.panel-item:focus');
  await search.press('Tab');
  const firstUrl = await selected.getAttribute('href');
  await selected.press('ArrowRight');
  await panel.locator('.panel-row .icon-button:focus').press('ArrowLeft');
  await selected.press('Tab');
  assert.notEqual(await selected.getAttribute('href'), firstUrl);
  await selected.press('Shift+Tab');
  assert.equal(await selected.getAttribute('href'), firstUrl);
  await selected.press('Shift+Tab');
  assert.equal(await search.evaluate((el) => el.matches(':focus')), true);
  await search.press('ArrowUp');
  await selected.press('Tab');
  assert.equal(await panel.locator('.panel-row:last-child .icon-button:focus').count(), 1, '末尾は通常移動');
  await search.fill('候補にない語');
  await search.press('Tab');
  assert.equal(await action.evaluate((el) => el.matches(':focus')), true, '候補なしは通常移動');
  await search.fill('散歩道');
  await search.press('ArrowUp');
  await selected.press('Escape');
  assert.equal(await search.inputValue(), '散歩道', '選択の解除では検索語を消さない');
  assert.equal(await search.evaluate((el) => document.activeElement === el), true);
  await search.press('Escape');
  assert.equal(await search.inputValue(), '');
  assert.equal(await action.isVisible(), false);
  await search.fill('javascript:alert(1)');
  assert.match(await action.innerText(), /開けないURL/);
  assert.equal(await action.isDisabled(), true);
  await search.press('Enter');
  await search.fill('夜景');
  await search.dispatchEvent('compositionstart');
  await search.press('Enter');
  await search.dispatchEvent('compositionend');
  assert.deepEqual(await requests(), [['lookup', '端末内のみ']], '入力・選択・変換だけでは送信しない');
  await search.press('Enter');
  await search.fill('walk.example/map');
  await action.filter({ hasText: 'URLを開く' }).click();
  await search.press('Shift+Enter');
  assert.deepEqual(await requests(), [
    ['lookup', '端末内のみ'],
    ['web', '夜景'],
    ['url', 'walk.example/map'],
    ['lookup', 'walk.example/map'],
  ]);
  await panel.evaluate(() => chrome.storage.local.remove('truefav:quick-search:web'));
  await action.waitFor({ state: 'hidden' });
  await search.clear();
  await checkLayout(panel, 180);
  console.log('PASS 検索先の切替、112px、候補選択、Esc、IME、URL判定、確定時だけ実行');
}

async function checkOpenTabs(panel) {
  const key = 'truefav:quick-search:tabs';
  await panel.evaluate(
    ([key, article, report]) => {
      const api = window.browser?.runtime?.id ? window.browser : chrome;
      const contains = api.permissions.contains.bind(api.permissions);
      api.permissions.contains = (p) =>
        p.permissions?.includes('tabs') ? Promise.resolve(true) : contains(p);
      const send = chrome.runtime.sendMessage.bind(chrome.runtime);
      window.tabRequests = [];
      window.tabSwitches = [];
      window.searchRequests = [];
      chrome.runtime.sendMessage = (message, ...args) => {
        if (message?.type === 'truefav:quick-search:switch') {
          window.tabSwitches.push([message.tabId, message.url]);
          return Promise.resolve(message.tabId !== 13);
        }
        if (message?.type !== key) return send(message, ...args);
        window.tabRequests.push(message.text);
        if (message.text === '公園')
          return Promise.resolve([{ tabId: 16, title: '公園の散歩道', url: article }]);
        if (message.text === '前の候補')
          return new Promise((resolve) => {
            window.replyLate = () => resolve([{ tabId: 5, title: '古いタブ', url: 'https://old.example/' }]);
          });
        return Promise.resolve([
          { tabId: 11, title: '散歩道の地図' + '長'.repeat(80), url: report },
          { tabId: 12, title: '別の地図', url: report },
          { tabId: 13, title: '公園の散歩道', url: article },
          { tabId: 14, title: '散歩道の天気', url: 'https://weather.example/' },
          { tabId: 15, title: '散歩道の写真', url: 'https://photos.example/' },
        ]);
      };
    },
    [key, article, report],
  );
  const search = panel.locator('input[type=search]');
  const tabs = panel.locator('button.panel-tab');
  const focused = panel.locator('button.panel-tab:focus');
  const switches = () => panel.evaluate(() => window.tabSwitches);
  await search.fill('散歩道');
  await links(panel, article, tweet);
  assert.deepEqual(await panel.evaluate(() => window.tabRequests), [], '許可だけでは照合しない');
  await panel.evaluate((k) => chrome.storage.local.set({ [k]: true }), key);
  await tabs.nth(2).waitFor();
  await links(panel, tweet);
  assert.equal(await tabs.count(), 3);
  assert.equal(await panel.locator('.panel-tab + .panel-detail').count(), 1);
  assert.equal(await panel.locator('.count').innerText(), '4');
  assert.deepEqual(await tabs.evaluateAll((items) => items.map((el) => el.dataset.url)), [
    report,
    article,
    'https://weather.example/',
  ]);
  const settings = panel.locator('.panel-settings');
  await settings.locator('summary').click();
  await settings.locator('select[name=tag]').selectOption('散歩');
  await settings.locator('select[name=addTag]').selectOption('花見');
  await settings.locator('summary').click();
  await links(panel);
  assert.equal(await tabs.count(), 1, '絞り込み中は条件に合う保存リンクのタブだけを表示');
  assert.equal(await tabs.first().getAttribute('data-url'), article);
  await panel.locator('.panel-clear').click();
  assert.equal(await tabs.count(), 0);
  await checkLayout(panel, 112);
  await search.fill('公園');
  await tabs.first().waitFor();
  await links(panel);
  await search.press('Enter');
  assert.deepEqual(await switches(), [[16, article]], '保存リンク先頭のタブを再利用する');
  await search.fill('前の候補');
  await panel.waitForFunction(() => !!window.replyLate);
  await search.fill('散歩道');
  await tabs.nth(2).waitFor();
  await panel.evaluate(() => window.replyLate());
  assert.equal(await tabs.count(), 3, '前の検索結果は破棄');
  await search.press('Tab');
  assert.match(await focused.innerText(), /タブに切り替え/);
  await focused.press('Enter');
  assert.deepEqual(await switches(), [
    [16, article],
    [11, report],
  ]);
  await focused.press('ArrowDown');
  assert.equal(await focused.getAttribute('data-url'), article);
  await focused.press('Escape');
  assert.equal(await search.inputValue(), '散歩道');
  await panel.evaluate(() => chrome.storage.local.set({ 'truefav:quick-search:web': true }));
  await panel.locator('input[placeholder="検索 / URL"]').waitFor();
  await search.fill('散歩');
  await tabs.nth(2).waitFor();
  await search.press('Enter');
  assert.deepEqual(
    await switches(),
    [
      [16, article],
      [11, report],
    ],
    '未選択の Enter は Web 検索',
  );
  await tabs.nth(1).click();
  await panel.locator('.panel-search-error').filter({ hasText: 'タブが閉じ' }).waitFor();
  assert.deepEqual(await switches(), [
    [16, article],
    [11, report],
    [13, article],
  ]);
  assert.deepEqual(await panel.evaluate(() => window.searchRequests), [['web', '散歩']]);
  await links(panel, article, tweet);
  await panel.evaluate((k) => chrome.storage.local.remove(k), key);
  await tabs.first().waitFor({ state: 'detached' });
  assert.equal(await panel.locator('.panel-search-action').isVisible(), true);
  await panel.evaluate(() => chrome.storage.local.remove('truefav:quick-search:web'));
  await search.clear();
  await checkLayout(panel, 180);
  console.log('PASS タブとWeb検索の個別設定、候補の重複・遅延応答、Tab・矢印・クリック、閉じたタブ');
}

try {
  context.on('weberror', (error) => errors.push(error.error().message));
  await context.route(/^https?:/, (route) => {
    const request = route.request();
    errors.push(request.method() + ' ' + request.url());
    return route.abort();
  });
  const index = new URL('/index.html', worker.url()).href;
  const library = await context.newPage();
  await library.goto(index);
  await library.locator('.empty-state').waitFor();
  await add(library, article, '公園の散歩道', '散歩,花見');
  await add(library, tweet, '水辺の散歩道', '散歩,川沿い');
  await add(library, video, '港の夜景', '映像');
  const pin = library.locator('.sidebar .shortcut-row').filter({ hasText: '散歩' }).locator('.pin-tag');
  await pin.click();
  await library.locator('.sidebar .pin-tag[aria-pressed=true]').waitFor({ state: 'attached' });

  const slim = library.locator('.sidebar .tag-layout');
  await slim.click();
  assert.equal(await library.locator('.sidebar').evaluate((e) => e.offsetWidth), 166);
  assert.ok(
    await library
      .locator('.sidebar')
      .evaluate(
        (e) =>
          e.querySelector('.tags-nav').offsetTop < e.querySelector('.main-nav').offsetTop &&
          e.scrollWidth === e.clientWidth,
      ),
  );
  await library.reload();
  await library.locator('.sidebar.tag-first .pin-tag[aria-pressed=true]').waitFor();
  await slim.click();
  const site = await context.newPage();
  let panel = await open(site);
  const mode = (name) => panel.locator('.panel-modes button[data-mode="' + name + '"]');
  const search = panel.locator('input[type=search]');
  const reset = async () => {
    await site.reload();
    panel = await open(site);
  };
  const showAll = async () => {
    await mode('all').click();
    const options = panel.locator('.panel-settings');
    await options.locator('summary').click();
    await options.locator('select[name=tag]').selectOption('');
    await options.locator('summary').click();
    await links(panel, article, tweet, report, video);
  };
  await links(panel, article);
  assert.equal(await mode('bookmarks').getAttribute('aria-pressed'), 'true');
  const first = panel.locator('a.panel-item').first();
  assert.match(await first.innerText(), /公園の散歩道/);
  const siteIcon = first.locator('.site-icon img');
  await siteIcon.scrollIntoViewIfNeeded();
  const src = new URL(await siteIcon.getAttribute('src'));
  assert.equal(src.protocol, 'chrome-extension:');
  assert.equal(src.host, new URL(index).host);
  assert.equal(src.pathname, '/_favicon/');
  assert.equal(src.searchParams.get('pageUrl'), article);
  assert.equal(
    await siteIcon.evaluate(async (img) => {
      await img.decode();
      return img.naturalWidth;
    }),
    16,
  );
  console.log('PASS サイトのアイコンはChrome内で読み込み、外部通信しない');
  assert.equal(await first.getAttribute('target'), '_blank');
  assert.equal(
    await first.evaluate((a) => a.relList.contains('noopener') && a.relList.contains('noreferrer')),
    true,
  );
  await mode('social').click();
  await links(panel, tweet, video);
  await mode('all').click();
  await links(panel, article, tweet, video);
  await search.fill('散歩道 -公園');
  await links(panel, tweet);
  await search.press('ArrowDown');
  assert.equal(await first.evaluate((a) => document.activeElement === a), true);
  await first.press('ArrowUp');
  assert.equal(await search.evaluate((input) => document.activeElement === input), true);
  await search.fill('見つからない言葉');
  await links(panel);
  await search.clear();
  await links(panel, article, tweet, video);
  await checkSearch(panel);
  await checkOpenTabs(panel);

  // 別タブで追加した記事がパネルにも現れる。検索やモードの切替だけでは初期値を変えない。
  await add(library, report, '地図' + 'M'.repeat(160), '地図');
  panel = await open(site);
  await links(panel, article, report);
  await mode('all').click();
  await links(panel, article, report, tweet, video);
  assert.equal(await panel.locator('.panel-item').first().getAttribute('href'), report);
  // 先頭は「すべてのタグ」、続いて一覧で固定したタグが並ぶ。
  const pinned = panel.locator('.folder-list button').nth(1);
  assert.equal(await pinned.innerText(), '散歩');
  await pinned.click();
  await links(panel, article, tweet);
  const folder = panel.locator('.panel-folders');
  await folder.locator('summary').click();
  assert.match(await folder.locator('.panel-filter-help').innerText(), /複数のタグ/);
  await folder.locator('.folder-list button[aria-pressed=true]').waitFor();
  assert.equal(await pinned.getAttribute('aria-pressed'), 'true');
  await folder.getByRole('button', { name: '花見', exact: true }).click();
  await links(panel, article);
  const chips = panel.locator('.panel-filter-chips button');
  const queryInput = panel.locator('input[type=search]');
  assert.deepEqual(await chips.allTextContents(), ['#散歩', '#花見']);
  for (const width of [112, 180, 320]) await checkLayout(panel, width);
  const presetKey = 'truefav:side-panel:presets';
  const filterSettings = panel.locator('.panel-settings summary');
  const name = panel.locator('.preset-save input:not([type=checkbox])');
  const savePreset = panel.locator('.preset-submit');
  const chooser = panel.locator('.preset-picker select');
  const records = () => panel.evaluate(async (k) => (await chrome.storage.local.get(k))[k], presetKey);
  await queryInput.fill('公園');
  await filterSettings.click();
  await name.fill('散歩と花見');
  await savePreset.click();
  await chooser.waitFor();
  assert.equal((await records())[0].query, '', '明示的に選ばない検索語は保存しない');
  await name.fill('散歩と花見');
  await savePreset.click();
  await panel.locator('.preset-status').filter({ hasText: '別の名前' }).waitFor();
  assert.equal((await records()).length, 1);
  await name.fill('公園の花見');
  await panel.locator('.preset-save input[type=checkbox]').check();
  await savePreset.click();
  await chooser.locator('option').nth(2).waitFor({ state: 'attached' });
  assert.equal((await records())[0].query, '公園');
  await checkLayout(panel, 112);
  await filterSettings.click();
  await panel.locator('.panel-clear').click();
  await links(panel, article, report, tweet, video);
  await chooser.selectOption({ label: '公園の花見' });
  await links(panel, article);
  assert.equal(await queryInput.inputValue(), '公園');
  const remove = panel.locator('.preset-picker .icon-button');
  await remove.click();
  await panel.locator('.preset-confirm button').first().click();
  assert.equal((await records()).length, 2);
  await remove.click();
  await panel.locator('.preset-confirm button').last().click();
  await chooser.locator('option').nth(2).waitFor({ state: 'detached' });
  assert.equal((await records()).length, 1);
  await chooser.selectOption({ label: '散歩と花見' });
  assert.equal(await queryInput.inputValue(), '');
  assert.deepEqual(await chips.allTextContents(), ['#散歩', '#花見']);
  console.log('PASS 絞り込みを名前付きで保存・切替・削除、検索語は任意、重複名を防止');
  await mode('social').click();
  await links(panel);
  await mode('all').click();
  await links(panel, article);
  await queryInput.fill('散歩 道 -公園');
  await links(panel);
  await chips.last().click();
  await links(panel, tweet);
  assert.equal(await queryInput.inputValue(), '散歩 道 -公園');
  await panel.locator('.panel-clear').click();
  await links(panel, article, report, tweet, video);
  assert.equal(await queryInput.inputValue(), '');
  assert.equal(await queryInput.evaluate((el) => el === document.activeElement), true);
  console.log('PASS タグを重ねてキーワードと併用、個別解除・一括クリア、モード切替、112px幅');
  await reset();
  await links(panel, article, report);
  assert.equal(await panel.locator('.preset-picker option').last().innerText(), '散歩と花見');
  assert.equal(await mode('bookmarks').getAttribute('aria-pressed'), 'true');
  const settings = panel.locator('.panel-settings');
  await settings.locator('summary').click();
  for (const width of [112, 180, 280, 320, 390]) await checkLayout(panel, width);
  await settings.locator('select[name=mode]').selectOption('social');
  // 保存前でも次回から表示するSNSを指定できる。
  assert.equal(await settings.locator('select[name=network] option[value=pixiv]').count(), 1);
  await settings.locator('select[name=network]').selectOption('x');
  await settings.locator('select[name=tag]').selectOption('散歩');
  await settings.locator('select[name=addTag]').selectOption('川沿い');
  await panel.locator('input[type=search]').fill('記憶しない検索語');
  await panel.locator('button.panel-default').click();
  await defaults(panel, 'social', '散歩', 'x');
  assert.deepEqual(await panel.evaluate(async (k) => (await chrome.storage.local.get(k))[k], filters), {
    mode: 'social',
    network: 'x',
    tag: '散歩',
    tags: ['散歩', '川沿い'],
  });
  await reset();
  await links(panel, tweet);
  assert.deepEqual(await panel.locator('.panel-filter-chips button').allTextContents(), [
    'X',
    '#散歩',
    '#川沿い',
  ]);
  assert.equal(await mode('social').getAttribute('aria-pressed'), 'true');

  // 一覧ボタンは開いているタブを再利用する。初期設定とツールバー動作は別々に変更できる。
  await panel.locator('button.panel-library').click();
  await library.waitForFunction(async () => (await chrome.tabs.getCurrent()).active, undefined, {
    polling: 75,
  });
  assert.equal(context.pages().filter((p) => p.url() === index).length, 1);
  await library.locator('.settings-button').click();
  await library.locator('#settings-tab-advanced').click();
  const preferences = library.locator('.side-panel-preferences');
  const expand = library.locator('.side-panel-preferences > summary');
  await expand.click();
  const toolbar = preferences.locator('input[value=page]');
  const showLibrary = preferences.locator('input[value=library]');
  await preferences.locator('select[name=mode] option[value=social]:checked').waitFor({ state: 'attached' });
  assert.equal(await preferences.locator('select[name=network]').inputValue(), 'x');
  assert.equal(await preferences.locator('select[name=tag]').inputValue(), '散歩');
  assert.equal(await preferences.locator('select[name=additionalTag]').inputValue(), '川沿い');
  await preferences.locator('select[name=additionalTag]').selectOption('');
  await library.waitForFunction(async (k) => !(await chrome.storage.local.get(k))[k]?.tags, filters);
  assert.equal(await toolbar.isChecked(), true);
  await showLibrary.check();
  await library.waitForFunction(async (k) => (await chrome.storage.local.get(k))[k] === false, action);
  assert.equal(await showLibrary.isChecked(), true);
  await preferences.locator('select[name=mode]').waitFor({ state: 'hidden' });
  await toolbar.check();
  await library.waitForFunction(async (k) => (await chrome.storage.local.get(k))[k] === true, action);
  await defaults(library, 'social', '散歩', 'x');
  await preferences.locator('select[name=mode]').selectOption('bookmarks');
  await preferences.locator('select[name=tag]').selectOption('地図');
  await defaults(library, 'bookmarks', '地図');
  await library.locator('#settings-tab-general').click();
  assert.equal(await preferences.count(), 0);
  await library.locator('#settings-tab-advanced').click();
  await expand.click();
  await preferences.locator('select[name=tag] option[value="地図"]:checked').waitFor({ state: 'attached' });
  assert.equal(await preferences.locator('select[name=mode]').inputValue(), 'bookmarks');
  assert.equal(await toolbar.isChecked(), true);
  await library.keyboard.press('Escape');
  panel = await open(site);
  await links(panel, report);
  await reset();
  await links(panel, report);

  // 表示後にactiveTab権限を失い、タブのURLが読めない場合をこのフレームだけで模擬する。
  await panel.evaluate(() => {
    const api = window.browser?.runtime?.id ? window.browser : chrome;
    const current = api.tabs.getCurrent.bind(api.tabs);
    api.tabs.getCurrent = async () => ({ ...(await current()), url: undefined });
  });
  await panel.locator('button.panel-save').click();
  await panel.locator('.panel-status').filter({ hasText: '右クリック' }).waitFor();
  await library.close();
  const opening = context.waitForEvent('page');
  await panel.locator('button.panel-library').click();
  const reopened = await opening;
  await reopened.waitForURL(index);
  const cards = reopened.locator('.post-grid .post-card');
  await cards.nth(3).waitFor();
  assert.equal(await cards.count(), 4);
  assert.equal(await cards.locator('a[href="' + siteUrl + '"]').count(), 0);
  panel = await open(site);
  await links(panel, report);
  await panel
    .locator('.panel-row')
    .filter({ has: panel.locator('a[href="' + report + '"]') })
    .locator('.panel-detail')
    .click();
  const detail = reopened.locator('dialog.card-detail[open]');
  await detail.locator('.detail-title').waitFor();
  assert.equal(reopened.url(), index);
  assert.ok(!context.pages().some((p) => p.url() === report));
  await reopened.keyboard.press('Escape');
  await detail.waitFor({ state: 'hidden' });
  console.log('PASS サイドバーの詳細ボタンから保存したカードを一覧で開く');
  panel = await open(site);
  await links(panel, report);
  await showAll();
  assert.equal(await panel.locator('.panel-compact').count(), 0);
  await panel.locator('.panel-folders summary').click();
  await panel.locator('.panel-folders[open] .folder-list').waitFor();
  for (const width of [112, 180, 280, 320, 360]) await checkLayout(panel, width);
  if (process.env.TRUEFAV_SCREENSHOTS)
    await site.screenshot({ path: process.env.TRUEFAV_SCREENSHOTS + '/sidebar-filters.png' });
  await panel.locator('.folder-list').getByRole('button', { name: '散歩', exact: true }).click();
  await links(panel, article, tweet);
  await panel
    .locator('.panel-row')
    .filter({ has: panel.locator('a[href="' + tweet + '"]') })
    .locator('.pin-link')
    .click();
  await panel.locator('.pin-link[aria-pressed=true]').waitFor();
  await reset();
  await links(panel, report);
  await showAll();
  await panel.waitForFunction((url) => document.querySelector('.panel-item')?.href === url, tweet);
  await panel.locator('.panel-row').first().getByRole('button', { name: 'タグを編集', exact: true }).click();
  await reopened.getByRole('dialog').waitFor();
  await reopened.keyboard.press('Escape');
  const query = reopened.locator('input[type=search]').first();
  await query.fill('散歩');
  await reopened.locator('.save-search').click();
  await reopened.locator('#saved-search-name').fill('朝の散歩');
  await reopened.locator('button[form=saved-search-form]').click();
  await query.fill('夜景');
  panel = await open(site);
  await panel.locator('.panel-recall').selectOption({ label: '朝の散歩' });
  await reopened.waitForFunction(() => document.querySelector('input[type=search]')?.value === '散歩');
  console.log('PASS ページ内表示・112px〜390px・タグ・固定リンク・編集・保存した検索条件');
  assert.deepEqual(errors, []);
  console.log('PASS サイドバーの検索・タグ・初期値・別タブ反映・一覧起動・権限なしの保存防止');
} finally {
  await close();
}
