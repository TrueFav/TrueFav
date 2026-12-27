// 一時プロファイルと手元のビルドで、公式Web版からストア版への起動を試す。
// Web側はオフラインでローカルファイルだけを返す。常用中の拡張や保存データは使わない。
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const site = 'https://truefav.github.io';
const other = 'https://other.invalid';
const id = 'fccbmenenimjnpoimmbdpjmdbelmikeo';
const library = 'chrome-extension://' + id + '/index.html';
const preference = 'truefav:preferred-library';
const detect = 'truefav.detect.v1';
const open = 'truefav.open-library.v1';
const viewport = { width: 1366, height: 900 };
const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const html = (await readFile(resolve(root, 'index.html'), 'utf8')).replace(/<link rel="manifest"[^>]*>/, '');
const errors = [];
const cards = (page) => page.locator('.post-grid .note-card').filter({ hasText: '水辺を散歩する' });
const choice = (page) => page.evaluate((key) => localStorage.getItem(key), preference);
const libraries = (context) => context.pages().filter((page) => page.url() === library);
const selected = (ext) => ext.evaluate(async () => (await chrome.tabs.getCurrent()).active);

async function webFixture(context) {
  await context.setOffline(true);
  context.setDefaultTimeout(12000);
  context.on('weberror', (error) => errors.push(error.error().message));
  await context.route(/^https?:/, (route) => {
    const req = route.request();
    const { origin, pathname } = new URL(req.url());
    if (req.method() === 'GET') {
      if (origin === site) {
        if (pathname === '/' || pathname === '/index.html')
          return route.fulfill({ contentType: 'text/html', body: html });
        if (pathname === '/handoff.html')
          return route.fulfill({ contentType: 'text/html', path: resolve(root, 'handoff.html') });
        if (pathname === '/instagram-demo.mp4')
          return route.fulfill({ path: resolve(root, 'instagram-demo.mp4') });
        if (/^\/(?:assets|icons)\/[\w-]+\.(?:js|css|png)$/.test(pathname))
          return route.fulfill({ path: resolve(root, pathname.slice(1)) });
      }
      if (
        [site, other, site + ':8443', site.replace('https:', 'http:')].includes(origin) &&
        req.isNavigationRequest()
      )
        return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Fixture</title>' });
    }
    errors.push('想定外の通信 ' + req.method() + ' ' + origin);
    return route.abort();
  });
  const page = await context.newPage();
  await page.goto(site + '/');
  return page;
}

async function shot(page, name) {
  await page.screenshot({ path: 'test-results/launcher-' + name + '.png', animations: 'disabled' });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name);
}

async function saveWebNote(page) {
  await page.locator('.heading-actions .add-note').click();
  await page.locator('#note-form textarea[name=memo]').fill('水辺を散歩する');
  await page.locator('dialog[open]').getByRole('button', { name: '保存する', exact: true }).click();
  await cards(page).waitFor();
}

// 実際の解放は browser-handoff-check の担当。ここでは空の一時プロファイルで
// 引き継ぎ済みのWeb版だけが残り、拡張が起動できない場合の復旧経路を検査する。
async function checkRecovery(web) {
  await web.evaluate(async (key) => {
    localStorage.setItem(key, 'extension');
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open('truefav');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      const tx = db.transaction('meta', 'readwrite');
      tx.objectStore('meta').put(Date.now(), 'truefav:last-handoff-cleanup');
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }, preference);
  await web.reload();
  const options = web.locator('#launcher-recovery');
  await options.waitFor();
  const notice = web.locator('#launcher-unavailable');
  assert.match(await notice.innerText(), /以前の引き継ぎ/);
  assert.match(await notice.innerText(), /バックアップ/);
  await web.setViewportSize({ width: 320, height: 760 });
  await shot(web, 'recovery');
  await web.setViewportSize(viewport);
  for (const [name, tab] of [
    ['保存先と同期', 'storage'],
    ['バックアップとデータ管理', 'data'],
  ]) {
    await options.getByRole('button', { name, exact: true }).click();
    await web.locator('#settings-tab-' + tab + '[aria-selected=true]').waitFor();
    await web.keyboard.press('Escape');
  }
  await web.locator('#launcher-retry-extension').click();
  await options.waitFor();
  assert.equal(await choice(web), 'extension');
  await web.locator('#launcher-fallback-web').click();
  await notice.waitFor({ state: 'hidden' });
  await web.locator('.empty-state').waitFor();
  assert.equal(await choice(web), 'web');
  console.log(
    'PASS: web-only cleanup recovery, unavailable extension, cloud and backup settings, explicit preference change.',
  );
}

// 生のメッセージも試す。許される返事は真偽値だけで、カードや設定を返さない。
async function send(source, message) {
  return source.evaluate(
    async ([id, message]) => {
      if (!window.chrome?.runtime?.sendMessage) return false;
      try {
        return (await chrome.runtime.sendMessage(id, message)) ?? false;
      } catch {
        return false;
      }
    },
    [id, message],
  );
}

async function checkOrigins(context, web) {
  const deny = async (source) => {
    assert.equal(await send(source, detect), false, source.url());
    assert.equal(await send(source, open), false, source.url());
    assert.equal(libraries(context).length, 0);
  };
  for (const url of [
    other,
    site.replace('https:', 'http:'),
    site + ':8443/',
    site + '/guide/',
    site + '/?demo=1',
    site + '/#unknown',
    site + '/index.html?extra=fixture#choose-library',
    site + '/index.html#choose-library?extra=fixture',
    site + '/index.html#choose-library-extra',
  ]) {
    await web.goto('about:blank');
    await web.goto(url);
    await deny(web);
  }
  for (const parent of [other, site + '/guide/']) {
    await web.goto(parent);
    const child = web.waitForEvent('framenavigated', (frame) => frame.url() === site + '/');
    await web.evaluate((url) => {
      const frame = document.createElement('iframe');
      frame.src = url;
      document.body.append(frame);
    }, site);
    const frame = await child;
    await frame.waitForLoadState();
    await deny(frame);
    assert.equal(await frame.locator('#launcher-choice').count(), 0);
  }
  await web.goto(site + '/index.html');
  await cards(web).waitFor();
  assert.equal(await send(web, detect), true);
  const spare = await context.newPage();
  await spare.bringToFront();
  await deny(web);
  await spare.close();
  await web.bringToFront();
  for (const message of ['truefav.list-cards', { type: open, url: other }, [open], open + ' '])
    assert.equal(await send(web, message), false);
  assert.equal(libraries(context).length, 0);
  console.log(
    'PASS: wrong origin, port, path, query, fragment, nested frames, inactive tab and unknown messages',
  );
}

// 両方の設定値から実際のリンクを開き、設定用URLは自動で切り替わらないことを確認する。
async function checkManageLink(context, ext) {
  await ext.bringToFront();
  await ext.locator('.settings-button').click();
  const manage = ext.locator('#launcher-manage');
  assert.equal(await manage.getAttribute('href'), site + '/index.html#choose-library');
  for (const target of ['web', 'extension']) {
    await ext.bringToFront();
    const [tab] = await Promise.all([context.waitForEvent('page'), manage.click()]);
    await tab.locator('#launcher-choice').waitFor();
    assert.equal(await selected(ext), false);
    assert.equal(await choice(tab), target === 'web' ? 'extension' : 'web');
    await tab.locator('#launcher-' + target).click();
    if (target === 'web') await cards(tab).waitFor();
    else await tab.locator('#launcher-opened').waitFor();
    assert.equal(await selected(ext), target === 'extension');
    assert.equal(await choice(tab), target);
    assert.equal(libraries(context).length, 1);
    await tab.close();
  }
  await ext.bringToFront();
  await ext.keyboard.press('Escape');
  console.log('PASS: switch from extension settings to web and back through the management link');
}

async function checkSpecialLinks(web, ext) {
  // 開いた後に同じタブへ共有URLが届いた場合も、入力されたURLを失わない。
  const shared = 'https://trips.example/next';
  await web.evaluate((url) => {
    location.hash = 'share=' + encodeURIComponent(url);
  }, shared);
  const address = web.locator('#bookmark-form input[type=url]');
  await address.waitFor();
  assert.equal(await address.inputValue(), shared);
  assert.equal(await selected(ext), false);
  assert.equal(await choice(web), 'extension');
  for (const [path, selector] of [
    ['/?demo=1', '.post-grid .post-card'],
    ['/index.html#phone-setup', '#settings-tab-social[aria-selected=true]'],
    ['/index.html#share=' + encodeURIComponent('https://trips.example/night'), '#bookmark-form'],
    ['/index.html?error=access_denied&state=fixture', '#settings-tab-storage[aria-selected=true]'],
    ['/index.html#error=access_denied&state=fixture', '#settings-tab-storage[aria-selected=true]'],
    ['/handoff.html', '.handoff-card'],
    ['/?ref=fixture', '.post-grid .note-card'],
  ]) {
    // 直前のフラグメント変更だけで済ませず、ブックマークを開くのと同じく起動から試す。
    await web.goto('about:blank');
    await web.goto(site + path);
    await web.locator(selector).first().waitFor();
    assert.equal(
      await web.locator('#launcher-opened, #launcher-choice, #launcher-unavailable').count(),
      0,
      path,
    );
    assert.equal(await selected(ext), false, path);
    assert.equal(await choice(web), 'extension');
  }
  console.log(
    'PASS: demo, phone setup, shared URL, OAuth callbacks, handoff and decorated URL stay on the web',
  );
}

// 休止後にも、同じタブで保存済みのメモを確認する。デモの一覧などで代用しない。
async function checkRestore(context, worker, web, ext) {
  await ext.locator('.heading-actions .add-note').click();
  await ext.locator('#note-form textarea[name=memo]').fill('拡張だけのメモ');
  await ext.locator('dialog[open]').getByRole('button', { name: '保存する', exact: true }).click();
  const saved = ext.locator('.post-grid .note-card').filter({ hasText: '拡張だけのメモ' });
  await saved.waitFor();
  const tab = await ext.evaluate(() => chrome.tabs.getCurrent());
  await web.bringToFront();
  const sleeping = await worker.evaluate((id) => chrome.tabs.discard(id), tab.id);
  assert.ok(sleeping.discarded);
  assert.equal(await send(web, open), true);
  await ext.waitForFunction(() => document.wasDiscarded);
  await saved.waitFor();
  const revived = await ext.evaluate(() => chrome.tabs.getCurrent());
  assert.equal(revived.id, sleeping.id);
  assert.ok(revived.active && !revived.discarded);
  assert.equal(libraries(context).length, 1);
  console.log('PASS: real discarded library returns to the same tab with the saved note');
}

async function checkWindows(context, worker, web, ext) {
  const [second, another] = await Promise.all([
    context.waitForEvent('page'),
    worker.evaluate((url) => chrome.windows.create({ url }), library),
  ]);
  await second.waitForURL(library);
  const [source] = await Promise.all([
    context.waitForEvent('page'),
    worker.evaluate((windowId) => chrome.tabs.create({ windowId, url: 'about:blank' }), another.id),
  ]);
  await source.goto(site);
  await cards(source).waitFor();
  // 2つのウィンドウに各1枚ずつ一覧を置き、起動元から離れないことを両方向で確認。
  for (const [from, target] of [
    [web, ext],
    [source, second],
  ]) {
    await from.bringToFront();
    assert.equal(await selected(target), false);
    assert.equal(await send(from, open), true);
    assert.equal(await selected(target), true);
    assert.equal(libraries(context).length, 2);
  }
  // 起動元に一覧がない場合は、別ウィンドウに残った一覧を再利用する。
  await second.close();
  await web.bringToFront();
  await source.bringToFront();
  assert.equal(await selected(ext), false);
  assert.equal(await send(source, open), true);
  assert.equal(await selected(ext), true);
  await ext.waitForFunction(async () => (await chrome.windows.getCurrent()).focused);
  assert.equal(libraries(context).length, 1);
  await source.close();
  console.log('PASS: prefer the sending window in both directions, reuse the only library across windows');
}

// 一時プロファイルだけで動かす操作用の拡張。TrueFav本体の権限は変えない。
async function checkToggle(context, web) {
  const path = await mkdtemp(resolve(tmpdir(), 'truefav-launcher-'));
  const manifest = resolve(path, 'manifest.json');
  const background = resolve(path, 'toggle.js');
  try {
    await writeFile(
      manifest,
      JSON.stringify({
        name: 'TrueFav test only',
        version: '1',
        manifest_version: 3,
        permissions: ['management'],
        background: { service_worker: 'toggle.js' },
      }),
    );
    await writeFile(background, 'chrome.runtime.onInstalled.addListener(() => {});');
    const session = await context.browser().newBrowserCDPSession();
    const [helper] = await Promise.all([
      context.waitForEvent('serviceworker', (worker) => worker.url().endsWith('/toggle.js')),
      session.send('Extensions.loadUnpacked', { path }),
    ]);
    const toggle = async (enabled) => {
      const current = await helper.evaluate(
        async ([id, enabled]) => {
          await chrome.management.setEnabled(id, enabled);
          return (await chrome.management.get(id)).enabled;
        },
        [id, enabled],
      );
      assert.equal(current, enabled);
    };
    await web.bringToFront();
    await web.evaluate((key) => localStorage.setItem(key, 'extension'), preference);
    await toggle(false);
    await web.reload();
    await cards(web).waitFor();
    assert.match(await web.locator('#launcher-unavailable').innerText(), /再読み込み/);
    assert.equal(await choice(web), 'extension');
    assert.equal(await send(web, detect), false);
    assert.equal(libraries(context).length, 0);
    await toggle(true);
    const [ext] = await Promise.all([context.waitForEvent('page'), web.reload()]);
    await ext.waitForURL(library);
    await web.locator('#launcher-opened').waitFor();
    assert.equal(libraries(context).length, 1);
    await ext.locator('.post-grid .note-card').filter({ hasText: '拡張だけのメモ' }).waitFor();
    assert.equal(await cards(ext).count(), 0);
    assert.equal(await choice(web), 'extension');
    console.log('PASS: disable and re-enable the extension, both libraries and preference retained');
  } finally {
    await unlink(background);
    await unlink(manifest);
    await rmdir(path);
  }
}

const build = resolve(process.env.TRUEFAV_BUILD || 'dist');
const context = await launchFixture('', build, viewport);
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  assert.equal(new URL(worker.url()).host, id, 'ストアの公開鍵を設定したビルドを指定してください。');
  const web = await webFixture(context);
  const prompt = web.locator('#launcher-choice');
  const opened = web.locator('#launcher-opened');
  await prompt.waitFor();
  assert.match(await prompt.innerText(), /右クリック/);
  assert.equal(libraries(context).length, 0);
  await shot(web, 'empty');
  await web.locator('#launcher-web').click();
  await web.locator('.empty-state').waitFor();
  assert.equal(await choice(web), 'web');
  await shot(web, 'switch-library');
  const [other] = await Promise.all([
    context.waitForEvent('page'),
    web.locator('.empty-existing button').click(),
  ]);
  await other.waitForURL(library);
  const webLink = other.locator('.empty-existing a');
  assert.equal(await webLink.getAttribute('rel'), 'noopener noreferrer');
  const [once] = await Promise.all([context.waitForEvent('page'), webLink.click()]);
  await once.locator('.empty-state').waitFor();
  assert.equal(await choice(once), 'web');
  assert.equal(await once.locator('#launcher-choice, #launcher-opened').count(), 0);
  assert.equal(await once.evaluate(() => window.opener), null);
  await once.close();
  await other.close();
  await web.bringToFront();
  await saveWebNote(web);
  if (await web.locator('meta[name="truefav-google-client"]').getAttribute('content')) {
    const hint = web.locator('.onboarding-hint');
    await hint.waitFor();
    assert.match(await hint.innerText(), /Web版/);
    await hint.locator('[data-step=search]').click();
    assert.equal(await web.evaluate(() => document.activeElement?.tagName), 'INPUT');
    await web.reload();
    await hint.locator('[data-step=sync]').click();
    await web.locator('#settings-tab-storage[aria-selected=true]').waitFor();
    assert.ok(await web.locator('dialog .handoff-actions button').isVisible());
    await web.keyboard.press('Escape');
    await hint.waitFor({ state: 'hidden' });
  }
  await web.reload();
  await cards(web).waitFor();
  assert.ok(await prompt.isHidden());
  await web.locator('.settings-button').click();
  await web.locator('#launcher-settings').waitFor();
  assert.equal(await web.locator('#launcher-store').count(), 0);
  await shot(web, 'web-settings');
  await web.keyboard.press('Escape');
  await checkOrigins(context, web);

  // Web版を先に使っていた状態で、初めて拡張を検出したときの案内も確認する。
  await web.evaluate((key) => localStorage.removeItem(key), preference);
  await web.reload();
  await prompt.waitFor();
  await web.locator('#launcher-handoff-note').waitFor();
  assert.match(await web.locator('#launcher-handoff-note').innerText(), /Web版から引き継ぐ/);
  assert.doesNotMatch(await prompt.innerText(), /水辺を散歩する/);
  await shot(web, 'existing');
  await web.setViewportSize({ width: 320, height: 760 });
  await shot(web, 'narrow');
  await web.setViewportSize(viewport);
  // 拡張で開いたサンプルの一覧は、通常のライブラリの代わりに使わない。
  const demo = await context.newPage();
  await demo.goto(library + '?demo=1');
  await demo.locator('.post-grid .post-card').first().waitFor();
  await web.bringToFront();
  const [ext] = await Promise.all([context.waitForEvent('page'), web.locator('#launcher-extension').click()]);
  await ext.waitForURL(library);
  await ext.locator('.empty-state').waitFor();
  await opened.waitFor();
  assert.equal(await selected(ext), true);
  assert.equal(demo.url(), library + '?demo=1');
  await demo.close();
  assert.equal(await choice(web), 'extension');
  await shot(web, 'opened');
  await checkManageLink(context, ext);
  // 拡張版が既定のときも、元のWeb版を別タブで読める。既定やカードは変更しない。
  await ext.bringToFront();
  const [original] = await Promise.all([
    context.waitForEvent('page'),
    ext.locator('.empty-existing a').click(),
  ]);
  await cards(original).waitFor();
  assert.equal(await choice(original), 'extension');
  assert.equal(await cards(ext).count(), 0);
  await original.close();
  await ext.locator('.heading-actions .add-note').click();
  const draft = ext.locator('#note-form textarea[name=memo]');
  await draft.fill('入力を続ける');
  await web.bringToFront();
  await web.locator('#launcher-web-once').click();
  await cards(web).waitFor();
  assert.equal(await choice(web), 'extension');
  for (const path of ['/', '/index.html']) {
    await web.bringToFront();
    assert.equal(await selected(ext), false);
    await web.goto(site + path);
    await opened.waitFor();
    assert.equal(libraries(context).length, 1);
    assert.equal(await selected(ext), true);
    assert.equal(await draft.inputValue(), '入力を続ける');
  }
  console.log(
    'PASS: saved choice, handoff hint, separate libraries, one-time web use, automatic focus with draft',
  );
  await web.bringToFront();
  await checkSpecialLinks(web, ext);
  // 同じ設定・保存領域・拡張が残っていても、スマホと判定した場合はWeb版のまま。
  const phone = await context.newPage();
  await phone.setViewportSize({ width: 390, height: 844 });
  await phone.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgentData', { value: { mobile: true } });
  });
  await phone.goto(site);
  await cards(phone).waitFor();
  assert.equal(await choice(phone), 'extension');
  assert.equal(await selected(ext), false);
  assert.equal(await phone.locator('#launcher-choice, #launcher-opened, #launcher-unavailable').count(), 0);
  await phone.close();
  await web.bringToFront();
  console.log('PASS: simulated mobile client stays on the web despite saved desktop preference');
  await web.goto(site + '/index.html#choose-library');
  await prompt.waitFor();
  await web.locator('#launcher-web').click();
  await cards(web).waitFor();
  await web.reload();
  await cards(web).waitFor();
  assert.equal(await selected(ext), false);
  assert.equal(await choice(web), 'web');
  assert.equal(await draft.inputValue(), '入力を続ける');
  await web.locator('.settings-button').click();
  await web.locator('#launcher-settings').click();
  await prompt.waitFor();
  await web.locator('#launcher-extension').click();
  await ext.waitForFunction(async () => (await chrome.tabs.getCurrent()).active);
  await web.waitForFunction((key) => localStorage.getItem(key) === 'extension', preference);
  assert.equal(await draft.inputValue(), '入力を続ける');
  await web.bringToFront();
  await web.reload();
  await opened.waitFor();
  await web.bringToFront();
  await web.locator('#launcher-web').click();
  await cards(web).waitFor();
  assert.equal(await choice(web), 'web');
  assert.equal(await draft.inputValue(), '入力を続ける');
  await ext.close();
  await web.bringToFront();
  const results = await web.evaluate(
    ([id, command]) => Promise.all(Array.from({ length: 24 }, () => chrome.runtime.sendMessage(id, command))),
    [id, open],
  );
  assert.ok(results.includes(true));
  assert.ok(results.every((result) => result == null || typeof result === 'boolean'));
  assert.equal(libraries(context).length, 1);
  console.log('PASS: switch back to web and coalesce 24 concurrent open commands');
} finally {
  await context.close();
}

// 休止試験用の起動設定では、HTTP が HTTPS に自動変換される場合がある。
// 送信元の検査は上の通常の設定で実行し、ここからは新規プロファイルで復帰動作を試す。
const restored = await launchFixture('', build, viewport, { testDiscard: true });
try {
  const worker = restored.serviceWorkers()[0] ?? (await restored.waitForEvent('serviceworker'));
  const web = await webFixture(restored);
  await web.locator('#launcher-web').click();
  await saveWebNote(web);
  const [ext, opened] = await Promise.all([restored.waitForEvent('page'), send(web, open)]);
  assert.equal(opened, true);
  await ext.waitForURL(library);
  await checkRestore(restored, worker, web, ext);
  await checkWindows(restored, worker, web, ext);
  await checkToggle(restored, web);
} finally {
  await restored.close();
}

const absent = await chromium.launchPersistentContext('', {
  headless: true,
  locale: 'ja-JP',
  viewport,
  executablePath: process.env.TRUEFAV_CHROME,
});
try {
  const web = await webFixture(absent);
  await web.locator('.empty-state').waitFor();
  assert.equal(await web.locator('#launcher-choice, #launcher-unavailable, #launcher-opened').count(), 0);
  await web.locator('.empty-restore > summary').click();
  const guidance = await web.locator('.empty-transfer').innerText();
  if (await web.locator('meta[name="truefav-google-client"]').getAttribute('content')) {
    assert.match(guidance, /おすすめ/);
    assert.match(guidance, /Google Drive|Dropbox/);
    assert.match(guidance, /スマホ/);
    assert.match(guidance, /同期済み/);
  }
  await web.locator('.settings-button').click();
  const store = web.locator('#launcher-store');
  await store.waitFor();
  assert.equal(
    await store.getAttribute('href'),
    'https://chromewebstore.google.com/detail/truefav/' +
      id +
      '?hl=ja&utm_source=truefav_web&utm_medium=referral&utm_campaign=chrome_extension',
  );
  assert.equal(await store.getAttribute('target'), '_blank');
  assert.match(await store.getAttribute('rel'), /noreferrer/);
  await web.keyboard.press('Escape');
  await checkRecovery(web);
  await saveWebNote(web);
  await web.evaluate((key) => localStorage.setItem(key, 'extension'), preference);
  await web.reload();
  await cards(web).waitFor();
  await web.locator('#launcher-unavailable').waitFor();
  assert.equal(await web.locator('#launcher-recovery').count(), 0);
  await shot(web, 'unavailable');
  assert.equal(libraries(absent).length, 0);
  await web.locator('#launcher-fallback-web').click();
  await web.reload();
  await cards(web).waitFor();
  assert.equal(await choice(web), 'web');
  assert.equal(await web.locator('#launcher-unavailable').count(), 0);
  console.log('PASS: no extension, simulated removal, retained web note and actionable notice');

  // 拡張の応答が途切れても、一覧を表示せず待ち続けたり保存した選択を消したりしない。
  const delayed = await absent.newPage();
  await delayed.addInitScript(() => {
    Object.defineProperty(window.chrome, 'runtime', {
      value: { sendMessage: () => new Promise(() => {}) },
    });
  });
  await web.evaluate((key) => localStorage.setItem(key, 'extension'), preference);
  await delayed.goto(site + '/index.html');
  await delayed.locator('#launcher-checking').waitFor();
  await delayed.locator('#launcher-unavailable').waitFor();
  await cards(delayed).waitFor();
  assert.equal(await delayed.locator('#launcher-checking').count(), 0);
  assert.equal(await choice(delayed), 'extension');
  await delayed.close();
  console.log('PASS: stalled extension falls back to the web app without changing the preference');
} finally {
  await absent.close();
}
assert.deepEqual(errors, []);
