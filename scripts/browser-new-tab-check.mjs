import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { launchSidebarFixture } from './extension-fixture.mjs';
const main = resolve(process.env.TRUEFAV_BUILD || 'dist');
const companion = resolve(process.env.TRUEFAV_NEW_TAB_BUILD || 'dist-new-tab');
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
// New Tab 単独で更新しても本体の設定を優先する。0.20.1〜0.20.4 との組み合わせも試せる。
const defaultsOn = !/^0\.20\.[1-4]$/.test(local.version);
assert.equal(local.permissions.includes('search'), defaultsOn);
assert.equal(local.optional_permissions.includes('search'), !defaultsOn);
const suggestionsKey = 'truefav:new-tab:suggestions';
const supportsHistory = local.optional_permissions.includes('history');
assert.ok(!local.permissions.includes('history'));
const {
  context: ctx,
  worker,
  open,
  close,
} = await launchSidebarFixture(main, { width: 1160, height: 760 }, { history: supportsHistory });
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
  // ページ内の初期選択と Tab 順を別々に確認する。アドレスバー自体はページの外にある。
  const active = (locator) => locator.evaluate((el) => document.activeElement === el);
  assert.ok(await active(input));
  // blur() だけでは Tab の起点が検索欄に残るので、先頭の見出しから移動する。
  await tab.locator('h1').click();
  await tab.keyboard.press('Tab');
  assert.ok(await active(input), 'ページ内で最初の Tab 移動先は検索欄');
  await tab.keyboard.press('Tab');
  assert.ok(await active(tab.locator('button.search')));
  await tab.keyboard.press('Tab');
  const openLibrary = tab.locator('button.open');
  assert.ok(await active(openLibrary));
  await library.bringToFront();
  await tab.bringToFront();
  assert.ok(await active(openLibrary), 'タブに戻っても選択中のボタンを維持');
  assert.deepEqual(await mode(), { web: defaultsOn, suggestions: defaultsOn });
  const hints = tab.locator('#search-keys kbd');
  assert.deepEqual(await hints.allTextContents(), defaultsOn ? ['Enter', 'Shift+Enter'] : ['Enter']);
  await tab.setViewportSize({ width: 320, height: 620 });
  assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await tab.setViewportSize({ width: 1160, height: 760 });
  const hasSearch = () => library.evaluate(() => chrome.permissions.contains({ permissions: ['search'] }));
  assert.equal(await hasSearch(), defaultsOn);
  assert.equal(await library.evaluate(() => chrome.permissions.contains({ permissions: ['tabs'] })), false);
  await library.bringToFront();
  const welcome = library.locator('.empty-state .onboarding-welcome');
  if (await welcome.count()) {
    await welcome.locator('.onboarding-skip').click();
    await welcome.locator('.onboarding-goals').waitFor({ state: 'hidden' });
    await library.locator('.empty-state .first-url').click();
  } else await library.getByRole('button', { name: 'URLを追加', exact: true }).click();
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
  if (defaultsOn) {
    assert.deepEqual(await suggest(), [{ title: '朝の散歩', url: page }]);
    await input.fill('散歩');
    await tab.locator('.quick-primary[data-intent=web]').waitFor();
    await result.filter({ hasText: '朝の散歩' }).waitFor();
    await input.press('Shift+Enter');
    await library.waitForFunction(() => document.querySelector('input[type=search]')?.value === '散歩');
    await library.locator('input[type=search]').first().fill('');
  } else assert.deepEqual(await suggest(), [], '旧版の設定を上書きしない');
  await library.bringToFront();
  await library.locator('.settings-button').click();
  await library.locator('#settings-tab-general').click();
  const pins = library.locator('input[name="truefav:new-tab:pins"]');
  assert.equal(await pins.count(), 0, '固定リンクの共有設定は詳細設定だけに置く');
  await library.locator('#settings-tab-advanced').click();
  assert.equal(
    await library
      .locator('.side-panel-preferences #new-tab-home-settings, .quick-search-settings #quick-search-new-tab')
      .count(),
    0,
  );
  await library.locator('.new-tab-preferences > summary').click();
  if (defaultsOn) {
    await library.locator('.quick-search-settings > summary').click();
    for (const id of ['quick-search-web', 'quick-search-new-tab']) {
      await library.locator('#' + id + ':enabled:checked').uncheck();
      await library.locator('#' + id + ':enabled:not(:checked)').waitFor();
    }
    await library.locator('.quick-search-settings > summary').click();
  }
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
  assert.deepEqual(await hints.allTextContents(), ['Enter']);
  if (defaultsOn) {
    // 別画面で設定を変えても、端末内で検索中だった語をWebに送らない。
    await input.fill('手元だけのメモ');
    await library.evaluate(() => chrome.storage.local.set({ 'truefav:quick-search:web': true }));
    await tab.locator('#search-keys .web-key').waitFor();
    assert.equal(await input.inputValue(), '');
    await library.evaluate(() => chrome.storage.local.set({ 'truefav:quick-search:web': false }));
    await tab.locator('#search-keys .web-key').waitFor({ state: 'hidden' });
  }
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

  // 一覧でピン留めしたURLなしのメモを、本文や内部URLを渡さずに開く。
  await library.bringToFront();
  await library.locator('input[type=search]').first().fill('');
  await library.locator('.heading-actions .add-note').click();
  const noteForm = library.locator('#note-form');
  const body = noteForm.locator('textarea[name=memo]');
  await noteForm.locator('input[name=title]').fill('観測会の支度');
  const privateNote = 'この本文は渡さない\n- [ ] 望遠鏡を予約する\n- [x] 天気を調べる';
  await body.fill(privateNote);
  await library.locator('button[form=note-form]').click();
  await noteForm.waitFor({ state: 'detached' });
  const pin = library.locator('.note-card .card-pin');
  await pin.click();
  await library.locator('.note-card .card-pin[aria-pressed=true]').waitFor();
  await tab.bringToFront();
  const tile = tab.locator('button.pinned-note');
  await tile.waitFor();
  assert.match(await tile.innerText(), /観測会の支度/);
  const cards = await send({ type: 'truefav.new-tab.cards' });
  const token = cards.links[0].note;
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(cards), /この本文|望遠鏡|天気|notes\.truefav|web-/);
  assert.equal((await send('truefav.new-tab.pins').catch(() => undefined)) == null, true);
  // 本体0.24.0以降と組み合わせたときだけホームの項目を個別に許可する。
  if (!local.version.startsWith('0.') || Number(local.version.split('.')[1]) >= 24) {
    const home = () => send('truefav.new-tab.home');
    await input.clear();
    const settings = tab.locator('.home-settings');
    assert.deepEqual(await home(), { searchOnly: false, blocks: [{ section: 'pins' }] });
    assert.equal(await send({ type: 'truefav.new-tab.today', section: 'tasks' }), false);
    await settings.click();
    await library.locator('#new-tab-home-settings:focus').waitFor();
    const option = (key) => library.locator('input[name="truefav:new-tab:home:' + key + '"]');
    const row = library.locator('.new-tab-layout-row[data-block=journal]');
    await row.locator('button').first().click();
    await library.locator('.new-tab-layout-row[data-block=journal]:first-of-type').waitFor();
    const sections = ['journal', 'later', 'resume', 'tasks', 'reminders', 'discover', 'week'];
    for (const name of sections) await option(name).check();
    if (process.env.TRUEFAV_SCREENSHOTS) {
      await row.scrollIntoViewIfNeeded();
      await library.screenshot({ path: process.env.TRUEFAV_SCREENSHOTS + '/new-tab-settings.png' });
    }
    await library.keyboard.press('Escape');
    await tab.bringToFront();
    // 表示順と許可は本体に保存され、新しいタブを開き直しても同じになる。
    await tab.reload();
    const daily = tab.locator('.home-tile[data-section=journal]');
    await daily.waitFor();
    assert.equal(await tab.locator('.home-tile').count(), sections.length);
    const report = await home();
    assert.equal(await tab.locator('button.more').isVisible(), false);
    assert.deepEqual(report.blocks.slice(0, 2), [
      { section: 'journal', count: 0, labels: [] },
      { section: 'pins' },
    ]);
    assert.doesNotMatch(JSON.stringify(report), /この本文|観測会|天気|notes\.truefav|web-|https?:/);
    const task = tab.locator('.home-tile[data-section=tasks] .home-label');
    assert.equal(await task.innerText(), '望遠鏡を予約する');
    await tab.setViewportSize({ width: 320, height: 650 });
    assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await tab.setViewportSize({ width: 1160, height: 760 });
    if (process.env.TRUEFAV_SCREENSHOTS)
      await tab.screenshot({ path: process.env.TRUEFAV_SCREENSHOTS + '/new-tab-home.png', fullPage: true });
    // 表示中の設定解除も即座に反映する。タブ切り替え直後のように初回は応答がない場合も試す。
    await tab.evaluate(() => {
      const send = chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage = (id, message, ...args) => {
        if (message === 'truefav.new-tab.home') {
          chrome.runtime.sendMessage = send;
          return Promise.resolve(undefined);
        }
        return send(id, message, ...args);
      };
    });
    await library.evaluate(() => chrome.storage.local.set({ 'truefav:new-tab:home:tasks': false }));
    await tab.locator('.home-tile[data-section=tasks]').waitFor({ state: 'detached' });
    await daily.waitFor();
    assert.doesNotMatch(JSON.stringify(await home()), /望遠鏡/);
    await daily.click();
    await library.locator('dialog[open] textarea').first().waitFor();
    await library.keyboard.press('Escape');
    await tab.bringToFront();
    await settings.click();
    await option('search-only').check();
    await option('journal').and(library.locator(':disabled')).waitFor();
    await library.keyboard.press('Escape');
    await tab.bringToFront();
    await tab.reload();
    await tab.locator('.home-layout:empty').waitFor({ state: 'attached' });
    assert.deepEqual(await home(), { searchOnly: true, blocks: [] });
    assert.deepEqual((await send({ type: 'truefav.new-tab.cards' })).links, []);
    assert.equal(await send({ type: 'truefav.new-tab.note', note: token }), false);
    await settings.click();
    await option('search-only').uncheck();
    for (const name of sections) await option(name).uncheck();
    await library.keyboard.press('Escape');
    await tab.bringToFront();
    await tile.waitFor();
    assert.equal(await tab.locator('.home-tile').count(), 0);
  }
  await tile.click();
  await noteForm.waitFor();
  assert.equal(await body.inputValue(), privateNote);
  await library.keyboard.press('Escape');
  await noteForm.waitFor({ state: 'detached' });
  await library.evaluate(() => chrome.storage.local.remove('truefav:new-tab:unified-pins'));
  await tab.bringToFront();
  await status.filter({ hasText: 'ピン留めを表示するには' }).waitFor();
  assert.equal(await send({ type: 'truefav.new-tab.note', note: token }), false);
  assert.deepEqual((await send({ type: 'truefav.new-tab.cards' })).links, []);
  await library.bringToFront();
  await library.locator('.settings-button').click();
  await library.locator('#settings-tab-advanced').click();
  await library.locator('.new-tab-preferences > summary').click();
  const consent = library.locator('input[name="truefav:new-tab:unified-pins"]');
  await pins.and(library.locator(':enabled')).waitFor();
  assert.equal(await consent.count(), 0);
  assert.equal(await pins.isChecked(), false);
  await pins.check();
  await library.keyboard.press('Escape');
  await tab.bringToFront();
  await tile.waitFor();
  const sidebar = await open(site);
  const sidebarNote = sidebar.locator('button.panel-item').filter({ hasText: '観測会の支度' });
  await sidebarNote.waitFor();
  assert.equal(await sidebar.locator('a[href*="truefav.invalid"]').count(), 0);
  await library.evaluate(() => chrome.storage.local.set({ 'truefav:side-panel:show-pins': false }));
  await sidebarNote.waitFor({ state: 'detached' });
  await library.evaluate(() => chrome.storage.local.set({ 'truefav:side-panel:show-pins': true }));
  await sidebarNote.waitFor();
  await sidebarNote.click();
  await noteForm.waitFor();
  assert.equal(await body.inputValue(), privateNote);
  await noteForm.locator('input[name=title]').fill('');
  await library.locator('button[form=note-form]').click();
  await noteForm.waitFor({ state: 'detached' });
  await library.locator('.note-card .page-title').waitFor({ state: 'detached' });
  await tab.bringToFront();
  await tile.filter({ hasNot: tab.locator('strong') }).waitFor();
  assert.equal(await tile.innerText(), 'メモ');
  const untitled = await send({ type: 'truefav.new-tab.cards' });
  assert.deepEqual(untitled.links, [{ title: '', note: token }]);
  await tile.click();
  await noteForm.waitFor();
  assert.equal(await noteForm.locator('input[name=title]').inputValue(), '');
  assert.equal(await body.inputValue(), privateNote);
  await library.keyboard.press('Escape');
  await noteForm.waitFor({ state: 'detached' });
  await pin.click();
  await library.locator('.note-card .card-pin[aria-pressed=false]').waitFor();
  await tab.bringToFront();
  await status.filter({ hasText: 'ここに表示' }).waitFor();
  assert.equal(await send({ type: 'truefav.new-tab.note', note: token }), false);
  console.log('PASS unified note pin, new tab consent, sidebar visibility and stale item checks');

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
  if (supportsHistory) {
    // 一時プロファイルで架空のページだけを開く。本体にも新しいタブにも保存しない。
    const origin = 'https://archive.example/';
    await tab.route(origin + '*', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>Travel journal</title><link rel="icon" href="data:,">',
      }),
    );
    for (let i = 1; i <= 7; i++) await tab.goto(origin + i);
    await tab.goto('chrome://newtab/');
    await status.filter({ hasText: 'ここに表示' }).waitFor();
    const setHistory = (enabled) =>
      library.evaluate((flag) => chrome.storage.local.set({ 'truefav:quick-search:history': flag }), enabled);
    const recent = { type: 'truefav.new-tab.suggest', text: '', recent: true, includeTabs: true };
    const modern = { ...recent, includeHistory: true };
    assert.deepEqual(await send(modern), [], '本体に権限があっても利用設定がオフなら履歴は渡さない');

    await setHistory(true);
    await result.nth(4).waitFor();
    assert.equal(await result.count(), 5);
    assert.equal(await result.first().getAttribute('title'), origin + '7');
    const searchOnly = (enabled) =>
      library.evaluate(
        (flag) => chrome.storage.local.set({ 'truefav:new-tab:home:search-only': flag }),
        enabled,
      );
    await searchOnly(true);
    await result.first().waitFor({ state: 'detached' });
    assert.deepEqual(await send(modern), []);
    assert.equal((await send({ ...modern, text: 'archive.example', recent: false })).length, 6);
    await searchOnly(false);
    await result.nth(4).waitFor();
    assert.deepEqual(await send(recent), [], '旧版の未入力の候補に履歴を渡さない');
    assert.deepEqual(
      await send({ type: recent.type, text: 'archive.example', includeTabs: true }),
      [],
      '旧版の入力候補にも履歴を渡さない',
    );
    await input.fill('archive.example');
    await tab.locator('.quick-history').nth(5).waitFor();
    assert.equal(await result.count(), 6);
    assert.equal(await result.first().getAttribute('title'), origin + '7');
    await input.press('Tab');
    await input.press('Enter');
    await tab.waitForURL(origin + '7');

    // 本体側のどちらの設定を切っても、開いていた新しいタブから履歴が消える。
    await tab.goto('chrome://newtab/');
    await result.nth(4).waitFor();
    await setHistory(false);
    await result.first().waitFor({ state: 'detached' });
    assert.deepEqual(await send(modern), []);
    assert.deepEqual(await suggest(), [{ title: '朝の散歩', url: page }]);
    await setHistory(true);
    await result.nth(4).waitFor();
    await setSuggestions(false);
    await result.first().waitFor({ state: 'detached' });
    assert.deepEqual(await send(modern), []);
    console.log('PASS New Tab history, legacy clients, opt-out, Tab and Enter');
  }
  assert.equal(await hasSearch(), defaultsOn);
  assert.deepEqual(errors, []);
  console.log('PASS New Tab, default mode, pins, library search, suggestions, mouse and keyboard, offline');
} finally {
  await close();
}
