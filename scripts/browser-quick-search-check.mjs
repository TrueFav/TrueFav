// 一時プロファイルで拡張本体のショートカット、検索窓、tf の連携を確認する。
// Chromeの検索エンジンは呼ばない。表示するページも試験用のHTMLだけに限定する。
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { launchFixture } from './extension-fixture.mjs';
import { sampleRecord } from './sample-library.mjs';

const temp = await mkdtemp(join(tmpdir(), 'truefav-quick-search-'));
const dir = join(temp, 'extension');
const home = 'https://walk.example/guide';
const saved = 'https://books.example/forest';
const newer = 'https://shelf.example/river';
const direct = 'https://walk.example/map';
const noteTitle = '冬の星座早見表';
const post = { ...sampleRecord(1), text: '河原で流星群を観測しました。' };
const historyKey = 'truefav:quick-search:history';
const tabKey = 'truefav:quick-search:tabs';
const webKey = 'truefav:quick-search:web';
const suggestionsKey = 'truefav:new-tab:suggestions';
const errors = [];
let context;

// 試験コピーのワーカーで本体の初期化に先立って実行する。
function installHooks() {
  const api = self.browser?.runtime?.id ? self.browser : chrome;
  const test = { searches: [], hints: [] };
  self.quickFixture = test;
  const search = async (query) => {
    test.searches.push(query);
  };
  for (const engine of new Set([chrome.search, api.search])) {
    engine.query = search;
    if (engine.query !== search) throw Error('Search mock unavailable');
  }
  api.omnibox.setDefaultSuggestion = ({ description }) => test.hints.push(description);
  function capture(event, key) {
    const add = event.addListener.bind(event);
    event.addListener = (listener) => {
      test[key] = listener;
      add(listener);
    };
  }
  capture(api.commands.onCommand, 'command');
  capture(api.omnibox.onInputChanged, 'changed');
  capture(api.omnibox.onInputEntered, 'entered');
}

try {
  await cp(resolve(process.env.TRUEFAV_BUILD || 'dist'), dir, { recursive: true });
  const file = join(dir, 'manifest.json');
  const manifest = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(manifest.omnibox.keyword, 'tf');
  assert.equal(manifest.commands['quick-search'].suggested_key.default, 'Alt+Shift+F');
  assert.ok(manifest.permissions.includes('search') && !manifest.optional_permissions.includes('search'));
  // タブ閲覧は試験コピーでのみ許可。利用者が設定をオンにするまではタブを候補に含めない。
  assert.ok(manifest.optional_permissions.includes('tabs') && !manifest.permissions.includes('tabs'));
  assert.ok(manifest.optional_permissions.includes('history') && !manifest.permissions.includes('history'));
  manifest.optional_permissions = manifest.optional_permissions.filter(
    (key) => key !== 'tabs' && key !== 'history',
  );
  manifest.permissions.push('tabs', 'history');
  manifest.host_permissions = [new URL(home).origin + '/*'];
  await writeFile(file, JSON.stringify(manifest));
  const path = join(dir, manifest.background.service_worker);
  await writeFile(path, '(' + installHooks.toString() + ')();\n' + (await readFile(path, 'utf8')));
  context = await launchFixture(join(temp, 'profile'), dir, { width: 1160, height: 760 });
  context.setDefaultTimeout(6000);
  context.on('weberror', (event) => errors.push(event.error().message));
  await context.setOffline(true);
  await context.route(/^https?:/, (route) => {
    const request = route.request();
    if (request.isNavigationRequest() && [home, saved, direct].includes(request.url())) {
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: '<!doctype html><title>街歩きの手帖</title><link rel="icon" href="data:,"><style>body{background:#eff2ef;margin:8%;color:#234;font:18px sans-serif}</style><h1>街歩きの手帖</h1><p>川沿いの遊歩道を抜けて、森の中の小さな古書店へ。</p><button>散歩のしおり</button>',
      });
    }
    errors.push(request.url());
    return route.abort();
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const library = await context.newPage();
  // 試験用コピーでは実際の履歴を参照し、権限ダイアログだけを模擬する。
  await library.addInitScript(() => {
    const api = window.browser?.runtime?.id ? window.browser : chrome;
    const manifest = api.runtime.getManifest();
    api.runtime.getManifest = () => ({
      ...manifest,
      optional_permissions: [...manifest.optional_permissions, 'history'],
    });
  });
  await library.goto(new URL('/index.html', worker.url()).href);
  await library.locator('.empty-state').waitFor();
  await library.locator('.onboarding-skip').click();
  await library.locator('.onboarding-goals').waitFor({ state: 'hidden' });
  // Xでの保存だけを架空の既存カードで再現し、実サイトには接続しない。
  await library.evaluate(
    (entry) =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open('truefav');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('posts', 'readwrite');
          tx.onabort = () => reject(tx.error);
          tx.oncomplete = () => resolve();
          tx.objectStore('posts').add(entry);
          db.close();
        };
      }),
    post,
  );
  await library.reload();
  await library.locator('.post-grid .post-card').filter({ hasText: post.text }).waitFor();
  await library.locator('.heading-actions .add-note').click();
  const note = library.locator('#note-form');
  await note.locator('input[name=title]').fill(noteTitle);
  await note.locator('textarea[name=memo]').fill('観察場所の候補');
  await library.locator('button[form=note-form]').click();
  await note.waitFor({ state: 'detached' });
  await library.getByRole('button', { name: 'URLを追加', exact: true }).click();
  const form = library.locator('#bookmark-form');
  await form.locator('input[type=url]').fill(saved);
  await form.getByLabel('タイトル', { exact: true }).fill('森の古書店 & カフェ');
  await form.locator('input[name=tags]').fill('散歩');
  await library.getByRole('dialog').getByRole('button', { name: '保存する', exact: true }).click();
  await form.waitFor({ state: 'detached' });
  await library.getByRole('button', { name: 'URLを追加', exact: true }).click();
  await form.locator('input[type=url]').fill(newer);
  await form.getByLabel('タイトル', { exact: true }).fill('森の図書館');
  await library.getByRole('dialog').getByRole('button', { name: '保存する', exact: true }).click();
  await form.waitFor({ state: 'detached' });
  const site = await context.newPage();
  await site.goto(home);
  const searches = () => worker.evaluate(() => self.quickFixture.searches);
  const closed = () => site.locator('html > div').waitFor({ state: 'detached' });
  // キーを押した瞬間に拡張のフレームが消えると、Chromiumがそのフレームへ送った
  // キーの応答を返さないことがある。消えたのを確認してから元ページでキーを離す。
  async function closeWithKey(key, shift = false) {
    const frame = site.frame({ url: /\/page-panel\.html$/ });
    assert.ok(frame);
    if (shift) await site.keyboard.down('Shift');
    const removed = site.waitForEvent('framedetached', { predicate: (f) => f === frame });
    await Promise.race([site.keyboard.down(key), removed]);
    await removed;
    await closed();
    await site.keyboard.up(key);
    if (shift) await site.keyboard.up('Shift');
  }
  const lookup = (text) =>
    library.waitForFunction((query) => document.querySelector('input[type=search]')?.value === query, text);
  async function open() {
    await site.bringToFront();
    await closed();
    await site.locator('button').focus();
    await worker.evaluate(async (url) => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (tab?.url !== url) throw Error('Expected fixture tab');
      self.quickFixture.command('quick-search', tab);
    }, home);
    const url = /\/page-panel\.html$/;
    const frame =
      site.frame({ url }) ??
      (await site.waitForEvent('framenavigated', { predicate: (f) => url.test(f.url()) }));
    const input = frame.locator('main#panel .quick-input[type=search]');
    await input.waitFor();
    await frame.locator('.quick-input:focus').waitFor();
    return {
      input,
      primary: frame.locator('button.quick-primary'),
      result: frame.locator('button.quick-result'),
    };
  }
  async function openTab(url, action) {
    const [tab] = await Promise.all([context.waitForEvent('page'), action()]);
    await tab.waitForURL(url);
    await tab.close();
    await site.bringToFront();
  }
  async function waitForWorker(predicate) {
    for (let i = 0; i < 60; i++) {
      if (await worker.evaluate(predicate)) return;
      await delay(50);
    }
    assert.fail('Worker did not finish: ' + predicate.toString());
  }

  // 初回インストールのイベントから有効になる。許可が付いているだけのタブ閲覧は初期オフ。
  assert.deepEqual(
    await worker.evaluate((keys) => chrome.storage.local.get(keys), [webKey, suggestionsKey, tabKey]),
    { [webKey]: true, [suggestionsKey]: true },
  );
  const local = await open();
  assert.equal(await local.result.count(), 0);
  await local.input.fill('としょかん');
  await local.result.filter({ hasText: '森の図書館' }).waitFor();
  await local.input.fill('かふぇ');
  await local.result.filter({ hasText: '森の古書店' }).waitFor();
  await local.input.fill('コショテン');
  await local.result.filter({ hasText: '森の古書店' }).waitFor();
  assert.deepEqual(await searches(), []);
  await local.input.fill('古書');
  await local.result.filter({ hasText: '森の古書店' }).waitFor();
  assert.equal(await local.primary.getAttribute('data-intent'), 'web');
  await local.input.press('Alt+Enter');
  assert.deepEqual(await searches(), [], '未選択のAlt+EnterをWeb検索にしない');
  if (process.env.TRUEFAV_SCREENSHOTS)
    await site.screenshot({
      path: join(process.env.TRUEFAV_SCREENSHOTS, 'quick-search.png'),
      animations: 'disabled',
    });
  await closeWithKey('Enter', true);
  await lookup('古書');
  await closed();
  assert.deepEqual(await searches(), []);

  // クリックとAlt+Enterの両方で外部サイトを開かずに、同じ保存カードを読む。
  const detail = library.locator('dialog.card-detail[open]');
  for (const byKey of [true, false]) {
    const result = await open();
    await result.input.fill('古書');
    await result.result.waitFor();
    if (byKey) {
      await result.input.press('ArrowDown');
      await site.keyboard.down('Alt');
      await closeWithKey('Enter');
      await site.keyboard.up('Alt');
    } else {
      await result.result.locator('..').locator('.quick-detail').click();
    }
    await detail.locator('.detail-title').filter({ hasText: '森の古書店' }).waitFor();
    assert.equal(library.url(), new URL('/index.html', worker.url()).href);
    assert.ok(!context.pages().some((p) => p.url() === saved));
    await library.keyboard.press('Escape');
    await detail.waitFor({ state: 'hidden' });
    await lookup('古書');
    assert.deepEqual(await searches(), []);
  }
  console.log('PASS クイック検索の詳細ボタンとAlt+Enter、元の検索条件と外部への非送信');

  // サイドバーは初期の「ブックマーク」のまま。固定していないメモも一覧の詳細で読む。
  for (const action of ['Enter', 'Alt+Enter', 'click']) {
    const memo = await open();
    await memo.input.fill('星座早見');
    await memo.result.filter({ hasText: noteTitle }).waitFor();
    assert.equal(await memo.result.count(), 1);
    assert.doesNotMatch((await memo.result.getAttribute('title')) ?? '', /truefav\.invalid/);
    assert.doesNotMatch(await memo.result.innerText(), /truefav\.invalid/);
    if (action === 'click') await memo.result.click();
    else {
      await memo.input.press('Tab');
      if (action === 'Alt+Enter') await site.keyboard.down('Alt');
      await closeWithKey('Enter');
      if (action === 'Alt+Enter') await site.keyboard.up('Alt');
    }
    await detail.locator('.detail-title').filter({ hasText: noteTitle }).waitFor();
    await detail.locator('.detail-read').filter({ hasText: '観察場所の候補' }).waitFor();
    await library.keyboard.press('Escape');
    await detail.waitFor({ state: 'hidden' });
  }

  // 投稿者名、タグ、URLには含まれない本文だけの語で一致した投稿を確認する。
  const tweet = await open();
  await tweet.input.fill('流星群');
  await tweet.result.filter({ hasText: '流星群' }).waitFor();
  assert.equal(await tweet.result.getAttribute('title'), post.url);
  assert.ok((await tweet.result.innerText()).includes(post.author.name));
  await tweet.result.locator('..').locator('.quick-detail').click();
  await detail.locator('.detail-original').filter({ hasText: post.text }).waitFor();
  assert.equal(await detail.locator('.detail-external').getAttribute('href'), post.url);
  await library.keyboard.press('Escape');
  await detail.waitFor({ state: 'hidden' });
  await lookup('古書');
  assert.deepEqual(await searches(), []);
  console.log('PASS クイック検索で未固定のメモのタイトルとXの投稿本文から詳細を開く');

  // Chromeのタブ権限の確認画面だけを模擬する。最初は拒否、その後に許可する。
  await library.bringToFront();
  await library.evaluate(() => {
    const api = window.browser?.runtime?.id ? window.browser : chrome;
    window.requests = [];
    api.permissions.request = async (permission) => {
      window.requests.push(permission);
      return window.requests.length % 2 === 0;
    };
  });
  await library.locator('.settings-button').click();
  await library.locator('#settings-tab-advanced').click();
  await library.locator('.quick-search-settings > summary').click();
  const tabToggle = library.locator('#quick-search-tabs:enabled');
  assert.equal(await tabToggle.isChecked(), false);
  const [shortcuts] = await Promise.all([
    context.waitForEvent('page'),
    library.locator('#quick-search-shortcuts').click(),
  ]);
  await shortcuts.waitForURL('chrome://extensions/shortcuts');
  await shortcuts.close();
  await library.bringToFront();
  const toggle = library.locator('#quick-search-web:enabled');
  await toggle.waitFor();
  assert.equal(await toggle.isChecked(), true);
  assert.equal(await library.locator('#quick-search-new-tab').isChecked(), true);
  const historyToggle = library.locator('#quick-search-history:enabled');
  assert.equal(await historyToggle.isChecked(), false);
  await toggle.click();
  await library.locator('#quick-search-web:enabled:not(:checked)').waitFor();
  assert.equal(
    await worker.evaluate(async (key) => (await chrome.storage.local.get(key))[key], webKey),
    false,
  );
  assert.ok(await worker.evaluate(() => chrome.permissions.contains({ permissions: ['search'] })));
  await toggle.click();
  await library.locator('#quick-search-web:enabled:checked').waitFor();
  assert.deepEqual(await library.evaluate(() => window.requests), []);
  assert.equal(
    await worker.evaluate(async (key) => (await chrome.storage.local.get(key))[key], webKey),
    true,
  );
  await tabToggle.click();
  await library.locator('.quick-search-settings [role=status]:not(:empty)').waitFor();
  assert.equal(await tabToggle.isChecked(), false);
  await tabToggle.click();
  await library.locator('#quick-search-tabs:enabled:checked').waitFor();
  assert.deepEqual(await library.evaluate(() => window.requests.slice(-2)), [
    { permissions: ['tabs'] },
    { permissions: ['tabs'] },
  ]);
  await historyToggle.click();
  await library.locator('#quick-search-history:enabled:not(:checked)').waitFor();
  await historyToggle.click();
  await library.locator('#quick-search-history:enabled:checked').waitFor();
  assert.deepEqual(await library.evaluate(() => window.requests.slice(-2)), [
    { permissions: ['history'] },
    { permissions: ['history'] },
  ]);
  await worker.evaluate((key) => chrome.storage.local.set({ [key]: false }), tabKey);
  await library.keyboard.press('Escape');

  const choice = await open();
  await choice.input.fill('散歩');
  await choice.result.filter({ hasText: '森の古書店' }).waitFor();
  assert.equal(await choice.primary.getAttribute('data-intent'), 'web');
  await site.keyboard.press('ArrowDown');
  await openTab(saved, () => closeWithKey('Enter'));
  // 未入力の Enter だけでは移動しない。Tab で選んだ履歴だけを開く。
  const recent = await open();
  const latest = recent.result.first();
  await latest.waitFor();
  assert.equal(await latest.getAttribute('title'), saved);
  assert.equal(await recent.primary.count(), 0);
  assert.equal(await recent.input.getAttribute('aria-activedescendant'), null);
  await recent.input.press('Enter');
  assert.equal(await recent.input.inputValue(), '');
  await recent.input.press('Tab');
  assert.equal(await latest.getAttribute('aria-selected'), 'true');
  await openTab(saved, () => closeWithKey('Enter'));
  const url = await open();
  await url.input.fill('walk.example/map');
  assert.equal(await url.primary.getAttribute('data-intent'), 'url');
  await openTab(direct, () => closeWithKey('Enter'));
  // Chromeの履歴にだけあるURLを絞り込み、TabとEnterで開く。
  const browserOnly = await open();
  await browserOnly.input.fill('walk.example/map');
  await browserOnly.result.filter({ hasText: '閲覧履歴' }).waitFor();
  assert.equal(await browserOnly.result.getAttribute('title'), direct);
  await browserOnly.input.press('Tab');
  await openTab(direct, () => closeWithKey('Enter'));
  const internal = await open();
  await internal.input.fill('森の古書店');
  await internal.result.waitFor();
  await closeWithKey('Enter', true);
  await lookup('森の古書店');
  const dismiss = await open();
  await dismiss.input.fill('夜景');
  await dismiss.input.dispatchEvent('compositionstart');
  await site.keyboard.press('Enter');
  await dismiss.input.dispatchEvent('compositionend');
  assert.equal(await dismiss.input.inputValue(), '夜景');
  await closeWithKey('Escape');
  await site.locator('button:focus').waitFor();
  assert.deepEqual(await searches(), [], '選択・直接移動・一覧検索・変換中・取消でWeb検索しない');
  const web = await open();
  await web.input.fill('近くの古書店');
  assert.equal(await web.primary.getAttribute('data-intent'), 'web');
  assert.deepEqual(await searches(), [], '入力だけで検索語を送信しない');
  await closeWithKey('Enter');
  const first = { text: '近くの古書店', disposition: 'NEW_TAB' };
  assert.deepEqual(await searches(), [first]);

  // 拡張自身の一覧など、ページ内に出せないときは小窓を出し、通常ウィンドウで結果を開く。
  async function fallback() {
    await library.bringToFront();
    const [popup] = await Promise.all([
      context.waitForEvent('page'),
      worker.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        self.quickFixture.command('quick-search', tab);
      }),
    ]);
    await popup.waitForURL(/\/quick-search\.html$/);
    await popup.locator('input:focus').waitFor();
    return popup;
  }
  for (const text of ['walk.example/map', '古書']) {
    const popup = await fallback();
    await popup.locator('input').fill(text);
    if (text === '古書') {
      await popup.locator('.quick-result').waitFor();
      await popup.keyboard.press('ArrowDown');
    }
    await Promise.all([
      popup.waitForEvent('close'),
      openTab(text === '古書' ? saved : direct, () => popup.keyboard.press('Enter')),
    ]);
  }
  assert.deepEqual(await searches(), [first]);

  // tf による候補選択と、候補を選ばず確定した場合を区別する。
  const suggest = (text) =>
    worker.evaluate(
      (query) =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('No tf suggestions callback')), 3500);
          self.quickFixture.changed(query, (rows) => {
            clearTimeout(timer);
            resolve(rows);
          });
        }),
      text,
    );
  const enter = (text) =>
    worker.evaluate((query) => self.quickFixture.entered(query, 'newForegroundTab'), text);
  assert.deepEqual(await suggest('星座早見'), [], 'tf にメモの候補を渡さない');
  assert.deepEqual(
    (await suggest('森の')).map((row) => row.content),
    [newer, saved],
  );
  const rows = await suggest('古書');
  assert.deepEqual(
    rows.map((row) => row.content),
    [saved],
  );
  assert.match(rows[0].description, /森の古書店 &amp; カフェ/);
  assert.doesNotMatch(rows[0].description, /散歩/, 'タグは候補の説明に含めない');
  await openTab(saved, () => enter(rows[0].content));
  const phrase = '図書館の開館時間';
  assert.deepEqual(await suggest(phrase), []);
  await waitForWorker(() => /web/i.test(self.quickFixture.hints.at(-1)));
  assert.deepEqual(await searches(), [first]);
  await enter(phrase);
  await waitForWorker(() => self.quickFixture.searches.length >= 2);
  const second = { text: phrase, disposition: 'NEW_TAB' };
  assert.deepEqual(await searches(), [first, second]);
  await worker.evaluate((key) => chrome.storage.local.set({ [key]: false }), webKey);
  const disabled = await open();
  await disabled.input.fill('端末だけ');
  assert.equal(await disabled.primary.getAttribute('data-intent'), 'lookup');
  await closeWithKey('Enter');
  await lookup('端末だけ');
  assert.deepEqual(await searches(), [first, second]);
  await site.bringToFront();
  await suggest('川沿いの散歩道');
  await enter('川沿いの散歩道');
  await lookup('川沿いの散歩道');
  assert.deepEqual(await searches(), [first, second]);
  // 実際の専用拡張から、候補を明示的にオフにしてもURL表示・検索ができる。
  const session = await context.browser().newBrowserCDPSession();
  const { id } = await session.send('Extensions.loadUnpacked', { path: resolve('dist-new-tab') });
  assert.equal(id, 'ankmedfilgmajalmkfegjchpecmkneja');
  await worker.evaluate((values) => chrome.storage.local.set(values), {
    [webKey]: true,
    [suggestionsKey]: false,
  });
  const newtab = await context.newPage();
  await newtab.goto('chrome://newtab/');
  const field = newtab.locator('input[type=search]:enabled');
  await newtab.locator('p[role=status]:not(:empty)').waitFor();
  await field.fill('古書');
  await newtab.locator('.quick-primary[data-intent=web]').waitFor();
  assert.equal(await newtab.locator('.quick-result').count(), 0);
  assert.deepEqual(
    await newtab.evaluate(
      (id) =>
        chrome.runtime.sendMessage(id, {
          type: 'truefav.new-tab.suggest',
          text: '',
          recent: true,
        }),
      new URL(worker.url()).hostname,
    ),
    [],
  );
  assert.deepEqual(await searches(), [first, second]);
  const current = await newtab.evaluate(async () => (await chrome.tabs.getCurrent()).id);
  await field.press('Enter');
  await waitForWorker(() => self.quickFixture.searches.length === 3);
  const third = { text: '古書', tabId: current };
  assert.deepEqual(await searches(), [first, second, third]);
  await field.fill('walk.example/map');
  await newtab.locator('.quick-primary[data-intent=url]').waitFor();
  await field.press('Enter');
  await newtab.waitForURL(direct);
  assert.deepEqual(await searches(), [first, second, third]);
  // 同じURLのカードがあっても、選択時に開いているタブをそのまま再利用する。
  const target = await context.newPage();
  await target.goto(saved);
  await target.evaluate(() => {
    document.title = '森の古書店 · 既存タブ';
    window.preserved = 4321;
  });
  await worker.evaluate((key) => chrome.storage.local.set({ [key]: true }), tabKey);
  const count = context.pages().length;
  const targetId = await worker.evaluate(
    async (url) => (await chrome.tabs.query({ windowType: 'normal' })).find((t) => t.url === url).id,
    saved,
  );
  console.log('PASS ショートカット設定、Web検索、URL、IME、tf、New Tab');
  const switched = async () => {
    await worker.evaluate((id) => {
      self.quickFixture.expectedId = id;
    }, targetId);
    await waitForWorker(
      async () =>
        (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id ===
        self.quickFixture.expectedId,
    );
    assert.equal(context.pages().length, count);
    assert.equal(await target.evaluate(() => window.preserved), 4321);
    assert.deepEqual(await searches(), [first, second, third]);
  };
  // 保存リンクと同じURLを開いていれば、履歴でも新しいタブを増やさずそのまま戻る。
  const switchedRecent = await open();
  await switchedRecent.result.first().filter({ hasText: 'タブに切り替え' }).waitFor();
  assert.equal(await switchedRecent.result.first().getAttribute('title'), saved);
  assert.equal(await switchedRecent.input.inputValue(), '');
  assert.match(await switchedRecent.result.first().innerText(), /タブに切り替え/);
  await switchedRecent.input.press('Tab');
  await closeWithKey('Enter');
  await switched();
  const existing = await open();
  await existing.input.fill('古書');
  await existing.result.filter({ hasText: 'タブに切り替え' }).waitFor();
  assert.equal(await existing.result.count(), 1);
  assert.equal(await existing.result.locator('..').locator('.quick-detail').count(), 1);
  if (process.env.TRUEFAV_SCREENSHOTS)
    await site.screenshot({ path: join(process.env.TRUEFAV_SCREENSHOTS, 'quick-tabs.png') });
  await site.keyboard.press('Tab');
  assert.equal(await existing.result.getAttribute('aria-selected'), 'true');
  await site.keyboard.press('Shift+Tab');
  assert.equal(await existing.input.getAttribute('aria-activedescendant'), null);
  await site.keyboard.press('Tab');
  await closeWithKey('Enter');
  await switched();
  console.log('PASS 検索窓から既存タブへ移動');
  await site.bringToFront();
  const tabRows = await suggest('古書');
  assert.equal(tabRows.length, 1);
  assert.match(tabRows[0].description, /Switch to tab|タブに切り替え/);
  await enter(tabRows[0].content);
  await switched();
  console.log('PASS tfから既存タブへ移動');
  await newtab.bringToFront();
  await newtab.goto('chrome://newtab/');
  await newtab.locator('p[role=status]:not(:empty)').waitFor();
  await field.fill('古書');
  const mainId = new URL(worker.url()).hostname;
  const askTabs = () =>
    newtab.evaluate(
      (id) =>
        chrome.runtime.sendMessage(id, { type: 'truefav.new-tab.suggest', text: '古書', includeTabs: true }),
      mainId,
    );
  assert.deepEqual(await askTabs(), []);
  // Chromeがタブの切り替え中で本体が応答しない場合も、操作や検索語を再送せず回復する。
  await newtab.evaluate(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    const missing = new Set(['truefav.new-tab.mode', 'truefav.new-tab.suggest']);
    chrome.runtime.sendMessage = (id, message, ...rest) => {
      const key = message?.recent ? message.type : message;
      if (missing.delete(key)) {
        if (!missing.size) chrome.runtime.sendMessage = send;
        return Promise.resolve(undefined);
      }
      return send(id, message, ...rest);
    };
  });
  await worker.evaluate((key) => chrome.storage.local.set({ [key]: true }), suggestionsKey);
  await newtab.waitForFunction(() => document.querySelector('input[type=search]').value === '');
  await newtab.locator('.quick-recent').filter({ hasText: '閲覧履歴' }).waitFor();
  const candidate = newtab.locator('.quick-tab');
  assert.deepEqual(
    await newtab.evaluate(
      (id) =>
        chrome.runtime.sendMessage(id, {
          type: 'truefav.new-tab.suggest',
          text: 'walk.example/map',
          includeTabs: true,
        }),
      mainId,
    ),
    [],
  );
  await field.fill('森の古書店');
  await candidate.waitFor();
  const tabSuggestions = await askTabs();
  assert.equal(tabSuggestions.length, 1);
  assert.equal('detail' in tabSuggestions[0], false, '専用拡張に詳細用の識別情報は渡さない');
  assert.deepEqual(
    await newtab.evaluate(
      (id) => chrome.runtime.sendMessage(id, { type: 'truefav.new-tab.suggest', text: '星座早見' }),
      mainId,
    ),
    [],
    '専用拡張の入力候補にメモを渡さない',
  );
  assert.equal(await newtab.locator('.quick-detail').count(), 0);
  await candidate.click();
  await switched();
  console.log('PASS New Tabから既存タブへ移動');
  // タブが候補の表示後に別URLに移った場合、古いURLの開き直しもWeb検索もしない。
  const stale = await open();
  await stale.input.fill('古書');
  await stale.result.filter({ hasText: 'タブに切り替え' }).waitFor();
  await target.goto(direct);
  await stale.result.click();

  await site
    .frame({ url: /\/page-panel\.html$/ })
    .locator('.quick-error:not(:empty)')
    .waitFor();
  assert.equal(context.pages().length, count);
  assert.equal(target.url(), direct);
  assert.deepEqual(await searches(), [first, second, third]);
  await site
    .frame({ url: /\/page-panel\.html$/ })
    .locator('.quick-close')
    .click();
  await closed();
  console.log('PASS 既にページが変わっていたら切り替えない');
  await target.goto(saved);
  const otherWindow = await worker.evaluate(
    async (tabId) => (await chrome.windows.create({ tabId, type: 'normal', focused: false })).id,
    targetId,
  );
  await site.bringToFront();
  const remote = await open();
  await remote.input.fill('books.example');
  await remote.result.filter({ hasText: 'タブに切り替え' }).click();
  await waitForWorker(
    async () =>
      (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id ===
      self.quickFixture.expectedId,
  );
  assert.equal(await worker.evaluate(async () => (await chrome.windows.getLastFocused()).id), otherWindow);
  assert.equal(context.pages().length, count);
  assert.deepEqual(await searches(), [first, second, third]);
  console.log('PASS 別ウィンドウにあるタブとウィンドウをアクティブ化');
  await target.close();
  await newtab.bringToFront();
  assert.deepEqual(
    (await suggest('森の')).map((row) => row.content),
    [newer, saved],
  );
  assert.deepEqual(await suggest('walk.example/map'), []);
  await newtab.goto('chrome://newtab/');
  await field.waitFor();
  assert.deepEqual(
    await newtab.evaluate(
      (id) =>
        chrome.runtime.sendMessage(id, {
          type: 'truefav.new-tab.suggest',
          text: '',
          recent: true,
          includeTabs: true,
        }),
      mainId,
    ),
    [],
  );
  const visible = await open();
  await visible.input.fill('walk.example/map');
  await visible.result.filter({ hasText: '閲覧履歴' }).waitFor();
  await worker.evaluate((key) => chrome.storage.local.set({ [key]: false }), historyKey);
  await visible.result.waitFor({ state: 'detached' });
  await visible.input.fill('古書');
  await visible.result.filter({ hasText: '森の古書店' }).waitFor();
  await closeWithKey('Escape');
  assert.deepEqual(await searches(), [first, second, third]);
  console.log('PASS 履歴は対応するNew Tabにだけ渡し、tfでは除外。オフでも保存カードは検索できる');
  assert.deepEqual(errors, []);
  console.log('PASS クイック検索、設定の拒否と許可、候補、URL、Shift+Enter、Esc、IME、tf、検索語の送信範囲');
} catch (error) {
  console.error(error);
  throw error;
} finally {
  try {
    await context?.close();
  } finally {
    await rm(temp, { force: true, recursive: true });
  }
}
