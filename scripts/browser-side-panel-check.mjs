// Chromeのサイドパネルと同じHTMLを一時プロファイルの独立タブで開く。
// 実サイト、個人のライブラリ、ブラウザ本体のサイドパネル設定には接続しない。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

const context = await launchFixture('', resolve(process.argv[2] || process.env.TRUEFAV_BUILD || 'dist'), {
  width: 1366,
  height: 900,
});
const errors = [];
const filters = 'truefav:side-panel:filters';
const action = 'truefav:side-panel:action';
const denied = 'https://no-access.example/article';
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
  // 保存側のタブが手前にあっても、別タブの表示が更新されるまで待つ。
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
  await panel.setViewportSize({ width, height: 740 });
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
  assert.deepEqual(overflow, [], 'サイドパネルの横幅 ' + width);
}

try {
  context.on('weberror', (error) => errors.push(error.error().message));
  await context.setOffline(true);
  await context.route(/^https?:/, (route) => {
    const request = route.request();
    if (request.url() === denied && request.isNavigationRequest() && request.method() === 'GET')
      return route.fulfill({ contentType: 'text/html', body: '<title>Access test</title>' });
    errors.push(request.method() + ' ' + request.url());
    return route.abort();
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const index = new URL('/index.html', worker.url()).href;
  const library = await context.newPage();
  await library.goto(index);
  await library.locator('.empty-state').waitFor();
  await add(library, article, '公園の散歩道', '散歩');
  await add(library, tweet, '水辺の散歩道', '散歩');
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
  const panel = await context.newPage();
  await panel.setViewportSize({ width: 320, height: 740 });
  await panel.goto(new URL('/side-panel.html', worker.url()).href);
  const mode = (name) => panel.locator('.panel-modes button[data-mode="' + name + '"]');
  const search = panel.locator('input[type=search]');
  const settings = panel.locator('.panel-settings');
  await links(panel, article);
  assert.equal(await mode('bookmarks').getAttribute('aria-pressed'), 'true');
  const first = panel.locator('a.panel-item').first();
  assert.match(await first.innerText(), /公園の散歩道/);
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
  await first.press('Escape');
  assert.equal(await search.evaluate((input) => document.activeElement === input), true);
  await search.fill('見つからない言葉');
  await links(panel);
  await search.clear();
  await links(panel, article, tweet, video);

  // 別タブで追加した記事がパネルにも現れる。検索やモードの切替だけでは初期値を変えない。
  await add(library, report, '地図' + 'M'.repeat(160), '地図');
  await panel.bringToFront();
  await links(panel, article, report, tweet, video);
  assert.equal(await panel.locator('.panel-item').first().getAttribute('href'), report);
  const pinned = panel.locator('.quick-tags').getByRole('button', { name: '#散歩' });
  await pinned.click();
  await links(panel, article, tweet);
  await panel.reload();
  await links(panel, article, report);
  assert.equal(await mode('bookmarks').getAttribute('aria-pressed'), 'true');
  if (!(await settings.evaluate((el) => el.open))) await settings.locator('summary').click();
  for (const width of [280, 320, 390]) await checkLayout(panel, width);
  await settings.locator('select[name=mode]').selectOption('social');
  // 保存前でも次回から表示するSNSを指定できる。
  assert.equal(await settings.locator('select[name=network] option[value=pixiv]').count(), 1);
  await settings.locator('select[name=network]').selectOption('x');
  await settings.locator('select[name=tag]').selectOption('散歩');
  await panel.locator('button.panel-default').click();
  await defaults(panel, 'social', '散歩', 'x');
  await panel.reload();
  await links(panel, tweet);
  assert.equal(await mode('social').getAttribute('aria-pressed'), 'true');

  // 一覧ボタンは開いているタブを再利用する。初期設定とツールバー動作は別々に変更できる。
  await panel.locator('button.panel-library').click();
  await library.waitForFunction(async () => (await chrome.tabs.getCurrent()).active, undefined, {
    polling: 75,
  });
  assert.equal(context.pages().filter((p) => p.url() === index).length, 1);
  await library.locator('.settings-button').click();
  await library.locator('#settings-tab-general').click();
  const preferences = library.locator('.side-panel-preferences');
  const toolbar = preferences.locator('input[name="' + action + '"]');
  await preferences.locator('select[name=mode] option[value=social]:checked').waitFor({ state: 'attached' });
  assert.equal(await preferences.locator('select[name=network]').inputValue(), 'x');
  assert.equal(await preferences.locator('select[name=tag]').inputValue(), '散歩');
  assert.equal(await toolbar.isChecked(), false);
  await toolbar.check();
  await library.waitForFunction(async (k) => (await chrome.storage.local.get(k))[k] === true, action);
  await defaults(library, 'social', '散歩', 'x');
  await preferences.locator('select[name=mode]').selectOption('bookmarks');
  await preferences.locator('select[name=tag]').selectOption('地図');
  await defaults(library, 'bookmarks', '地図');
  assert.equal(await toolbar.isChecked(), true);
  await toolbar.uncheck();
  await library.waitForFunction(async (k) => !(await chrome.storage.local.get(k))[k], action);
  await library.keyboard.press('Escape');
  await panel.bringToFront();
  await links(panel, report);
  await panel.reload();
  await links(panel, report);

  // クリックによるactiveTab権限のないサイトを手前に置く。カードや設定を増やさずエラーを伝える。
  const site = await context.newPage();
  await site.goto(denied);
  await site.bringToFront();
  const save = panel.locator('button.panel-save');
  const before = await panel.locator('.panel-status').textContent();
  await save.evaluate((button) => button.click());
  await panel.waitForFunction(
    (before) => {
      const status = document.querySelector('.panel-status')?.textContent;
      return status && status !== before && status.includes('右クリック');
    },
    before,
    { polling: 75 },
  );
  await site.close();
  await library.close();
  await panel.bringToFront();
  const opening = context.waitForEvent('page');
  await panel.locator('button.panel-library').click();
  const reopened = await opening;
  await reopened.waitForURL(index);
  const cards = reopened.locator('.post-grid .post-card');
  await cards.nth(3).waitFor();
  assert.equal(await cards.count(), 4);
  assert.equal(await cards.locator('a[href="' + denied + '"]').count(), 0);
  await panel.bringToFront();
  await mode('all').click();
  await settings.locator('summary').click();
  await settings.locator('select[name=tag]').selectOption('');
  await settings.locator('summary').click();
  await panel.locator('.panel-compact').click();
  await panel.locator('[data-compact=true] .folder-list').waitFor();
  for (const width of [180, 220, 280, 320]) await checkLayout(panel, width);
  await panel.setViewportSize({ width: 230, height: 700 });
  if (process.env.TRUEFAV_SCREENSHOTS)
    await panel.screenshot({ path: process.env.TRUEFAV_SCREENSHOTS + '/compact.png' });
  await panel.locator('.folder-list').getByRole('button', { name: '散歩', exact: true }).click();
  await links(panel, article, tweet);
  await panel
    .locator('.panel-row')
    .filter({ has: panel.locator('a[href="' + tweet + '"]') })
    .locator('.pin-link')
    .click();
  await panel.locator('.pin-link[aria-pressed=true]').waitFor();
  await panel.reload();
  await panel.locator('[data-compact=true] .panel-row').waitFor({ state: 'attached' });
  await links(panel, report);
  await mode('all').click();
  await settings.locator('summary').click();
  await settings.locator('select[name=tag]').selectOption('');
  await settings.locator('summary').click();
  await panel.waitForFunction((url) => document.querySelector('.panel-item')?.href === url, tweet);
  await panel.locator('.panel-row').first().locator('.icon-button').first().click();
  await reopened.getByRole('dialog').waitFor();
  await reopened.keyboard.press('Escape');
  const query = reopened.locator('input[type=search]').first();
  await query.fill('散歩');
  await reopened.locator('.save-search').click();
  await reopened.locator('#saved-search-name').fill('朝の散歩');
  await reopened.locator('button[form=saved-search-form]').click();
  await query.fill('夜景');
  await panel.bringToFront();
  await panel.locator('.panel-recall').selectOption({ label: '朝の散歩' });
  await reopened.waitForFunction(() => document.querySelector('input[type=search]')?.value === '散歩');
  console.log('PASS コンパクト表示・180px〜320px・タグ・固定リンク・編集・保存した検索条件');
  // 実際のChrome拡張のウィンドウに、専用のサイドパネルが作られたことを検査。
  await reopened.locator('.settings-button').click();
  await reopened.locator('#settings-tab-general').click();
  await reopened
    .locator('.side-panel-preferences')
    .getByRole('button', { name: 'サイドパネルを開く', exact: true })
    .click();
  await reopened.waitForFunction(async () =>
    (await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] })).some(
      (ctx) => ctx.documentUrl === chrome.runtime.getURL('side-panel.html'),
    ),
  );
  assert.deepEqual(errors, []);
  console.log('PASS Chrome サイドパネルの表示・検索・タグ・初期値・別タブ反映・一覧起動・権限なしの保存');
} finally {
  await context.close();
}
