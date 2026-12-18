// 一時プロファイルと手元のビルドで、公式Web版からストア版への起動を試す。
// Web側はオフラインでローカルファイルだけを返す。常用中の拡張や保存データは使わない。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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
    assert.equal(await send(source, detect), false);
    assert.equal(await send(source, open), false);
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

const context = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), viewport);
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
  await saveWebNote(web);
  await web.reload();
  await cards(web).waitFor();
  assert.ok(await prompt.isHidden());
  await web.locator('.settings-button').click();
  await web.locator('#launcher-settings').waitFor();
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
  await saveWebNote(web);
  await web.evaluate((key) => localStorage.setItem(key, 'extension'), preference);
  await web.reload();
  await cards(web).waitFor();
  await web.locator('#launcher-unavailable').waitFor();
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
