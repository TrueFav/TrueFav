import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { launchSidebarFixture } from './extension-fixture.mjs';
const main = resolve(process.env.TRUEFAV_BUILD || 'dist');
const companion = resolve('dist-new-tab');
const local = JSON.parse(await readFile(main + '/manifest.json', 'utf8'));
const other = JSON.parse(await readFile(companion + '/manifest.json', 'utf8'));
assert.ok(!local.chrome_url_overrides);
const release = JSON.parse(await readFile('scripts/new-tab.json', 'utf8'));
assert.equal(other.version, release.version);
assert.equal(other.name, release.name);
assert.equal(other.default_locale, 'ja');
for (const [lang, text] of Object.entries(release.descriptions)) {
  const file = companion + '/_locales/' + lang + '/messages.json';
  assert.equal(JSON.parse(await readFile(file, 'utf8')).summary.message, text);
}
assert.deepEqual(other.chrome_url_overrides, { newtab: 'new-tab.html' });
assert.ok(!other.permissions && !other.host_permissions && !other.content_scripts);
assert.ok(!other.optional_permissions && !other.optional_host_permissions);
assert.ok(local.optional_permissions.includes('search') && !local.permissions.includes('search'));
const suggestionsKey = 'truefav:new-tab:suggestions';
const { context: ctx, worker, open, close } = await launchSidebarFixture(main, { width: 1160, height: 760 });
try {
  const errors = [];
  ctx.on('weberror', (e) => errors.push(e.error().message));
  await ctx.route(/^https?:/, (route) => {
    errors.push('unexpected request');
    return route.abort();
  });
  const library = await ctx.newPage();
  await library.goto(new URL('/index.html', worker.url()).href);
  await library.locator('.empty-state').waitFor();
  const session = await ctx.browser().newBrowserCDPSession();
  const { id } = await session.send('Extensions.loadUnpacked', { path: companion });
  assert.equal(id, 'ankmedfilgmajalmkfegjchpecmkneja');
  assert.deepEqual(local.externally_connectable.ids, ['*']);
  const tab = await ctx.newPage();
  await tab.goto('chrome://newtab/');
  const status = tab.locator('p[role=status]');
  await status.waitFor();
  console.log('NTP', await tab.evaluate(() => location.origin), await status.innerText());
  await status.filter({ hasText: 'オンにします' }).waitFor({ timeout: 3500 });
  const page = 'https://sample.example/forest';
  const mainId = new URL(worker.url()).hostname;
  // 必ず専用拡張の画面から送る。本体側で送信元と表示中のタブを確認している。
  const send = (message) =>
    tab.evaluate(({ mainId, message }) => chrome.runtime.sendMessage(mainId, message), { mainId, message });
  const mode = () => send('truefav.new-tab.mode');
  const suggest = () => send({ type: 'truefav.new-tab.suggest', text: '散歩' });
  const setSuggestions = (enabled) =>
    library.evaluate(({ key, enabled }) => chrome.storage.local.set({ [key]: enabled }), {
      key: suggestionsKey,
      enabled,
    });
  const input = tab.locator('input[type=search]');
  const result = tab.locator('button.quick-result');
  assert.deepEqual(await mode(), { web: false, suggestions: false });
  assert.equal(await library.evaluate(() => chrome.permissions.contains({ permissions: ['search'] })), false);
  await library.bringToFront();
  await library.getByRole('button', { name: 'URLを追加', exact: true }).click();
  const form = library.locator('#bookmark-form');
  await form.locator('input[type=url]').fill(page);
  await form.getByLabel('タイトル', { exact: true }).fill('朝の散歩');
  await library.getByRole('dialog').getByRole('button', { name: '保存する', exact: true }).click();
  await form.waitFor({ state: 'detached' });
  const site = await ctx.newPage();
  const panel = await open(site);
  await panel.locator('.pin-link').click();
  await panel.locator('.pin-link[aria-pressed=true]').waitFor();
  await tab.bringToFront();
  await tab.reload();
  await status.filter({ hasText: 'オンにします' }).waitFor();
  assert.equal(await tab.locator('a').count(), 0);
  assert.deepEqual(await suggest(), [], 'リンクがあっても候補表示は初期オフ');
  await library.bringToFront();
  await library.locator('.settings-button').click();
  await library.locator('#settings-tab-general').click();
  const pins = library.locator('input[name="truefav:new-tab:pins"]');
  assert.equal(await pins.count(), 0, '固定リンクの共有設定は詳細設定だけに置く');
  await library.locator('#settings-tab-advanced').click();
  await library.locator('.side-panel-preferences > summary').click();
  await pins.and(library.locator(':enabled')).waitFor();
  assert.equal(await pins.isChecked(), false);
  await pins.check();
  await library.waitForFunction(
    async () => (await chrome.storage.local.get('truefav:new-tab:pins'))['truefav:new-tab:pins'],
  );
  await library.keyboard.press('Escape');
  await tab.bringToFront();
  await tab.locator('a[href="' + page + '"]').waitFor();
  if (process.env.TRUEFAV_SCREENSHOTS)
    await tab.screenshot({ path: process.env.TRUEFAV_SCREENSHOTS + '/new-tab.png' });
  assert.deepEqual(await mode(), { web: false, suggestions: false });
  assert.deepEqual(await suggest(), [], '固定リンクを許可しても検索候補は渡さない');
  await input.fill('散歩');
  await tab.locator('button.search').click();
  await library.waitForFunction(() => document.querySelector('input[type=search]')?.value === '散歩');
  // 別タブから戻った時点のフレームで、同じリンクを固定解除する。
  const restored = await open(site);
  await restored.locator('.pin-link[aria-pressed=true]').click();
  await restored.locator('.pin-link[aria-pressed=false]').waitFor();
  await tab.bringToFront();
  await status.filter({ hasText: 'ここに表示' }).waitFor();
  assert.equal(await tab.locator('a').count(), 0);

  // 本体の候補表示だけを許可する。Web検索を選ばない限り、直接依頼しても実行しない。
  await setSuggestions(true);
  await tab.reload();
  await status.filter({ hasText: 'ここに表示' }).waitFor();
  assert.deepEqual(await mode(), { web: false, suggestions: true });
  assert.deepEqual(await suggest(), [{ title: '朝の散歩', url: page }], '候補はタイトルとURLのみ');
  assert.equal(await send({ type: 'truefav.new-tab.run', action: 'web', text: '散歩' }), false);
  assert.equal(await send({ type: 'truefav.new-tab.run', action: 'url', text: page }), false);
  await input.fill('散歩');
  await result.waitFor();
  assert.match(await result.innerText(), /朝の散歩/);
  await setSuggestions(false);
  await result.waitFor({ state: 'hidden' });
  assert.deepEqual(await mode(), { web: false, suggestions: false });
  assert.deepEqual(await suggest(), [], '解除後は開いていたタブにも検索候補を渡さない');

  // 実サイトには接続せず、このタブでの例示URLへの移動だけを受け付ける。
  let visits = 0;
  await tab.route(page, (route) => {
    const request = route.request();
    if (!request.isNavigationRequest() || request.frame() !== tab.mainFrame()) return route.fallback();
    visits++;
    return route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Saved link</title><link rel="icon" href="data:,">',
    });
  });
  await setSuggestions(true);
  for (const keyboard of ['click', 'ArrowDown', 'Tab']) {
    await tab.goto('chrome://newtab/');
    await status.filter({ hasText: 'ここに表示' }).waitFor();
    await input.fill('散歩');
    await result.waitFor();
    if (keyboard !== 'click') {
      await input.press(keyboard);
      if (keyboard === 'Tab') {
        assert.equal(await result.getAttribute('aria-selected'), 'true');
        await input.press('Shift+Tab');
        assert.equal(await input.getAttribute('aria-activedescendant'), null);
        await input.press('Tab');
        await input.press('Tab');
        await tab.locator('button.search:focus').waitFor();
        await tab.keyboard.press('Shift+Tab');
        await tab.locator('input[type=search]:focus').waitFor();
        await input.press('Tab');
        assert.equal(await result.getAttribute('aria-selected'), 'true');
      }
      await tab.keyboard.press('Enter');
    } else {
      await result.click();
    }
    await tab.waitForURL(page);
    assert.equal(await tab.title(), 'Saved link');
  }
  assert.equal(visits, 3);
  assert.equal(await library.evaluate(() => chrome.permissions.contains({ permissions: ['search'] })), false);
  assert.deepEqual(errors, []);
  console.log('PASS optional new tab, pins, library search, opt-in suggestions, mouse and keyboard, offline');
} finally {
  await close();
}
