// node scripts/browser-pixiv-cover-check.mjs [Web版フォルダー] [拡張版フォルダー]
// 使い捨ての保存領域と架空の画像を使用し、外部には一切接続しない。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const root = resolve(process.argv[2] || process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const withoutPlugin = process.env.TRUEFAV_TEST_NO_PHIXIV === '1';
const site = 'https://covers.invalid';
const setting = 'truefav-phixiv-covers';
const artwork = 'https://www.pixiv.net/artworks/456';
const path = 'img-master/img/2025/04/01/23/11/30/456_p0_master1200.jpg';
const source = 'https://i.pximg.net/c/250x250_80_webp/' + path;
const proxyImage = 'https://www.phixiv.net/i/' + path;
const embed = 'https://embed.pixiv.net/artwork.php?illust_id=456';
const savedAt = '2025-04-02T00:00:00.000Z';
const saved = {
  id: 'web-' + createHash('sha256').update(artwork).digest('hex'),
  kind: 'bookmark',
  url: artwork,
  title: '架空の風景',
  text: '',
  tags: [],
  savedAt,
  updatedAt: savedAt,
  pixiv: { previewUrl: source },
};
const portrait = {
  contentType: 'image/svg+xml',
  headers: { 'Cache-Control': 'no-store' },
  body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="640"><rect width="160" height="640" fill="navy"/></svg>',
};

async function checkCover(card, src) {
  const preview = card.locator('a.pixiv-preview');
  await preview.scrollIntoViewIfNeeded();
  const image = preview.locator('img[src="' + src + '"]');
  await image.waitFor();
  await image.evaluate((img) => img.decode());
  assert.equal(await image.evaluate((img) => getComputedStyle(img).objectFit), 'contain');
  assert.equal(await image.getAttribute('referrerpolicy'), 'no-referrer');
  assert.equal(await preview.getAttribute('href'), artwork);
  assert.equal(await card.locator('a.page-title').getAttribute('href'), artwork);
  if (src === proxyImage) {
    assert.equal(await card.locator('.phixiv-cover-help').count(), 0);
    assert.ok(
      await image.evaluate((img) => {
        const { width, height } = img.getBoundingClientRect();
        return (
          width > 0 &&
          height > 0 &&
          width <= img.naturalWidth &&
          height <= img.naturalHeight &&
          width <= img.parentElement.clientWidth &&
          Math.abs(width / height - img.naturalWidth / img.naturalHeight) < 0.01
        );
      }),
      '細長い作品は自然な縦横比で、拡大や切り抜きなし',
    );
  }
}

async function storedCard(page, seed) {
  return page.evaluate(
    ({ id, seed }) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('truefav');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('posts', seed ? 'readwrite' : 'readonly');
          const store = tx.objectStore('posts');
          if (seed) store.put(seed);
          const get = store.get(id);
          tx.oncomplete = () => resolve(get.result);
          tx.onabort = () => reject(tx.error);
          db.close();
        };
      }),
    { id: saved.id, seed },
  );
}

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});

async function check(width) {
  const context = await browser.newContext({
    locale: 'ja-JP',
    viewport: { width, height: 850 },
    offline: true,
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  const calls = [];
  const failures = new Set();
  page.on('pageerror', (error) => errors.push(error.message));
  await page.context().route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === site && /^\/(?:assets\/|icons\/)?[\w-][\w.-]*$/.test(url.pathname))
      return route.fulfill({ path: resolve(root, url.pathname.slice(1)) });
    if (
      req.method() !== 'GET' ||
      req.resourceType() !== 'image' ||
      ![source, proxyImage, embed].includes(req.url())
    ) {
      errors.push(req.method() + ' ' + req.url());
      return route.abort();
    }
    calls.push(req.url());
    if (await req.headerValue('referer')) errors.push('リファラを送信: ' + req.url());
    if (failures.has(req.url())) return route.fulfill({ status: 404, body: '' });
    return route.fulfill(portrait);
  });

  const card = page.locator('.post-grid .bookmark-card');
  const preview = card.locator('a.pixiv-preview');
  const notice = page.locator('.phixiv-consent');
  const help = card.locator('.phixiv-cover-help');
  async function checkImage(expected) {
    await checkCover(card, expected.at(-1));
    assert.deepEqual(calls, expected);
    assert.deepEqual(await storedCard(page), saved);
    assert.deepEqual(errors, []);
  }
  async function display(mode, expected) {
    if (mode) await page.evaluate(([key, value]) => localStorage.setItem(key, value), [setting, mode]);
    calls.length = 0;
    await page.reload();
    await checkImage(expected);
    assert.equal(await notice.count(), 0);
  }

  try {
    await page.goto(site + '/index.html');
    await page.locator('.empty-state').waitFor();
    if (withoutPlugin) {
      // 直前の版でオンにしていた場合も、登録を外せば画像・API・権限依頼はすべて止まる。
      await storedCard(page, saved);
      await display('on', [source]);
      if (!(await page.locator('.settings-button').isVisible()))
        await page.locator('.breadcrumbs button').first().click();
      await page.locator('.settings-button').click();
      await page.locator('#settings-tab-advanced').click();
      assert.equal(await page.locator('#phixiv-covers').count(), 0);
      assert.deepEqual(calls, [source]);
      assert.equal(await page.evaluate((k) => localStorage.getItem(k), setting), 'on');
      assert.deepEqual(errors, []);
      console.log('PASS without plugin', width, 'saved pixiv preview, original URL, no setting or traffic');
      return;
    }
    if (width <= 390) {
      // スマホの共有でURLしか入らないカード。IDから日付を推測したりAPIを呼び出したりしない。
      await page.evaluate((key) => localStorage.setItem(key, 'on'), setting);
      await page.goto(site + '/index.html#share=' + encodeURIComponent(artwork));
      await page.locator('button[form=bookmark-form]').click();
      await checkCover(card, embed);
      assert.deepEqual(calls, [embed]);
      assert.match(await help.innerText(), /1枚目の画像情報がない/);
      const open = help.locator('a');
      assert.equal(await open.getAttribute('href'), 'https://www.phixiv.net/artworks/456');
      assert.equal(await open.getAttribute('referrerpolicy'), 'no-referrer');
      assert.equal(await open.getAttribute('rel'), 'noopener noreferrer');
      assert.equal(await help.locator('.pixiv-choose-cover').count(), 1);
      await page.evaluate((key) => localStorage.removeItem(key), setting);
    }
    await storedCard(page, saved);
    // 初回は無効で一覧には勧誘を出さない。設定を開くだけでは作品IDを送らない。
    await display(null, [source]);
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), setting), null);
    if (!(await page.locator('.settings-button').isVisible()))
      await page.locator('.breadcrumbs button').first().click();
    await page.locator('.settings-button').click();
    await page.locator('#settings-tab-advanced').click();
    const first = page.locator('#phixiv-covers');
    assert.equal(await first.isChecked(), false);
    assert.match(await first.locator('..').innerText(), /IPアドレス.*プラグイン/s);
    assert.deepEqual(calls, [source]);
    calls.length = 0;
    await first.check();
    await page.keyboard.press('Escape');
    await checkImage([proxyImage]);
    await display('off', [source]);
    if (width === 390) {
      // 同期済みの画像パスがあっても、画面外でのオン→オフではphixivに接続しない。
      const other = await context.newPage();
      await other.route(site + '/settings.html', (route) =>
        route.fulfill({ contentType: 'text/html', body: '<title>設定変更用タブ</title>' }),
      );
      await other.goto(site + '/settings.html');
      await page.bringToFront();
      const outside = await page.addStyleTag({
        content: '.post-grid .pixiv-preview { transform: translateY(300vh) !important }',
      });
      const change = (mode) =>
        other.evaluate(([key, value]) => localStorage.setItem(key, value), [setting, mode]);
      await change('on');
      await preview.locator('img:not([src])').waitFor({ state: 'attached' });
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
      );
      assert.equal(await preview.locator('img').getAttribute('src'), null);
      await change('off');
      await preview.locator('img[src="' + source + '"]').waitFor({ state: 'attached' });
      await outside.evaluate((style) => style.remove());
      await checkCover(card, source);
      assert.ok(calls.every((url) => url === source));
      assert.deepEqual(errors, []);
      await other.close();
    }
    await display('on', [proxyImage]);
    if (width <= 390) {
      await page.locator('.layout-switch button[data-layout=compact]').click();
      await checkCover(card, proxyImage);
      await page.locator('.layout-switch button[data-layout=cards]').click();
      // 共有用画像とは別に、同じ作品のパスが同期された場合と過去のカードの場合。
      for (const seed of [
        { ...saved, pixiv: { previewUrl: embed, coverSource: source } },
        { ...saved, pixiv: { previewUrl: embed }, pageImage: source },
        {
          ...saved,
          pixiv: { previewUrl: embed },
          pageImage: source.replace('250x250_80_webp', '250x250_80_a2').replace('_master1200', '_square1200'),
        },
      ]) {
        await storedCard(page, seed);
        for (const mode of ['off', 'on']) {
          calls.length = 0;
          await page.evaluate(([key, mode]) => localStorage.setItem(key, mode), [setting, mode]);
          await page.reload();
          const expected = mode === 'on' ? proxyImage : embed;
          await checkCover(card, expected);
          assert.deepEqual(calls, [expected]);
          assert.deepEqual(await storedCard(page), seed);
          assert.equal(await help.count(), 0);
        }
      }
      await storedCard(page, saved);
    }
    failures.add(proxyImage);
    await display('on', [proxyImage, source]);
    assert.match(await help.innerText(), /読み込めませんでした/);
    failures.add(source);
    await display('on', [proxyImage, source, embed]);
    await display('off', [source, embed]);
    assert.equal(await help.count(), 0);

    // 詳細設定からも切り替え可能。カードのリンクと保存済みの画像候補を変更しない。
    if (!(await page.locator('.settings-button').isVisible()))
      await page.locator('.breadcrumbs button').first().click();
    await page.locator('.settings-button').click();
    await page.locator('#settings-tab-general').click();
    const toggle = page.locator('#phixiv-covers');
    assert.equal(await toggle.count(), 0);
    await page.locator('#settings-tab-advanced').click();
    assert.equal(await page.locator('.side-panel-preferences').count(), 0, 'Web版では拡張専用の設定を隠す');
    assert.equal(await page.locator('.phixiv-retry').count(), 0);
    assert.equal(await toggle.isChecked(), false);
    assert.equal(calls.includes(proxyImage), false);
    await toggle.check();
    await page.waitForFunction((key) => localStorage.getItem(key) === 'on', setting);
    await page.locator('#settings-tab-general').click();
    await page.locator('#settings-tab-advanced').click();
    assert.equal(await toggle.isChecked(), true, 'タブを往復しても表紙の設定を保持する');
    await toggle.uncheck();
    await page.waitForFunction((key) => localStorage.getItem(key) === 'off', setting);
    assert.deepEqual(await storedCard(page), saved);
    // オンにしても、本人が表紙を外したカードで画像を再取得しない。
    const hidden = { ...saved, pixiv: { ...saved.pixiv, coverCleared: true } };
    await storedCard(page, hidden);
    await page.evaluate((key) => localStorage.setItem(key, 'on'), setting);
    calls.length = 0;
    await page.reload();
    await card.locator('.pixiv-choose-cover').waitFor();
    assert.equal(await preview.count(), 0);
    assert.deepEqual(calls, []);
    assert.deepEqual(await storedCard(page), hidden);
    const manual = {
      ...saved,
      attachments: {
        images: [
          {
            data: 'UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoIAAgAAgA0JaACdLoB+AADsAD+8MQL/yC5YXXI1/8gP+QH/ID/+PIAAAA=',
          },
        ],
        cover: 0,
      },
    };
    await storedCard(page, manual);
    await page.reload();
    await card.locator('.attached-preview.artwork-cover .attached-cover img').waitFor();
    assert.deepEqual(calls, []);
    assert.deepEqual(await storedCard(page), manual);
    assert.equal(await help.count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS', width, 'pixiv links, phixiv opt-in, no referrer, full image and fallback order');
  } catch (error) {
    console.error({ width, calls, errors });
    throw error;
  } finally {
    await context.close();
  }
}

try {
  for (const width of [1280, 390, 320]) await check(width);
} finally {
  await browser.close();
}

// 旧カードには画像パスがなく、作品番号しか残っていない。許可と表示範囲の両方を確認する。
async function checkLegacyCard(context, origin) {
  const original = 'https://embed.pixiv.net/decorate.php?illust_id=456';
  const legacy = { ...saved, pixiv: { previewUrl: original } };
  const lookup = 'https://www.phixiv.net/api/v1/statuses/29884416';
  const stale = proxyImage.replace('23/11/30', '23/10/00');
  let latest = proxyImage;
  const errors = [];
  const calls = [];
  context.on('weberror', (error) => errors.push(error.error().message));
  await context.setOffline(true);
  await context.route(/^https?:/, async (route) => {
    const req = route.request();
    const url = req.url();
    if (url !== original) calls.push(url);
    if (url === stale) return route.fulfill({ status: 404, body: '' });
    if (req.method() === 'GET' && !(await req.headerValue('referer'))) {
      if (req.resourceType() === 'image' && [original, proxyImage].includes(url))
        return route.fulfill(portrait);
      if (req.resourceType() === 'fetch' && url === lookup)
        return route.fulfill({
          json: { id: '456', media_attachments: [{ type: 'image', url: latest }] },
        });
    }
    errors.push(req.method() + ' ' + url);
    return route.abort();
  });

  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const page = await context.newPage();
  await page.addInitScript((origin) => {
    const api = window.browser?.runtime?.id ? window.browser : chrome;
    const allowed = (p) => p.origins?.length === 1 && p.origins[0] === origin;
    const requests = JSON.parse(sessionStorage.getItem('test-permissions') ?? '[]');
    window.testRequests = requests;
    const listen = api.permissions.onRemoved.addListener.bind(api.permissions.onRemoved);
    const removed = [];
    api.permissions.onRemoved.addListener = (callback) => {
      removed.push(callback);
      listen(callback);
    };
    window.testRevoke = () => {
      requests.length = 0;
      sessionStorage.removeItem('test-permissions');
      for (const callback of removed) callback({ origins: [origin] });
    };
    api.permissions.request = async (p) => {
      if (window.testDeny) return false;
      requests.push(p);
      sessionStorage.setItem('test-permissions', JSON.stringify(requests));
      return allowed(p);
    };
    api.permissions.contains = async (p) => {
      if (allowed(p) && window.testUnavailable) throw new Error('Permission check unavailable');
      return allowed(p) && requests.some(allowed);
    };
  }, origin);
  const card = page.locator('.post-grid .bookmark-card');
  const notice = page.locator('.phixiv-consent');
  const requests = () => page.evaluate(() => window.testRequests);
  const value = () => page.evaluate((key) => localStorage.getItem(key), setting);
  try {
    await page.goto(new URL('/index.html', worker.url()).href);
    await page.locator('.empty-state').waitFor();
    await storedCard(page, legacy);
    await page.reload();
    await checkCover(card, original);
    assert.ok(await card.locator('.avatar .service-icon[data-service="pixiv"]').isVisible());
    assert.equal(await notice.count(), 0);
    if (withoutPlugin) {
      await page.evaluate(
        ([key, origin]) => {
          localStorage.setItem(key, 'on');
          sessionStorage.setItem('test-permissions', JSON.stringify([{ origins: [origin] }]));
        },
        [setting, origin],
      );
      await page.reload();
      await checkCover(card, original);
      await page.locator('.settings-button').click();
      await page.locator('#settings-tab-advanced').click();
      assert.equal(await page.locator('#phixiv-covers').count(), 0);
      assert.equal(await value(), 'on');
      assert.deepEqual(await requests(), [{ origins: [origin] }]);
      assert.deepEqual(calls, []);
      assert.deepEqual(errors, []);
      console.log('PASS without plugin: existing permission and preference ignored');
      return;
    }
    await page.locator('.settings-button').click();
    await page.locator('#settings-tab-advanced').click();
    const toggle = page.locator('#phixiv-covers');
    assert.equal(await toggle.isChecked(), false);
    assert.equal(await value(), null);
    assert.deepEqual(await requests(), []);
    assert.deepEqual(calls, []);

    // ブラウザでアクセスを拒否しても設定を有効にせず、IDを問い合わせない。
    await page.evaluate(() => (window.testDeny = true));
    await toggle.click();
    await page.getByText('phixivへのアクセスが許可されませんでした。', { exact: true }).waitFor();
    assert.equal(await value(), null);
    assert.deepEqual(calls, []);
    await page.evaluate(() => (window.testDeny = false));

    // 同意後に一覧が再描画されても、画面外の作品番号を送らない。
    const style = await page.addStyleTag({
      content: '.post-grid .pixiv-preview { transform: translateY(300vh) !important }',
    });
    await toggle.check();
    await page.keyboard.press('Escape');
    assert.equal(await value(), 'on');
    assert.deepEqual(await requests(), [{ origins: [origin] }]);
    const preview = card.locator('a.pixiv-preview');
    await preview.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
        ),
    );
    assert.ok(await preview.evaluate((el) => el.getBoundingClientRect().top > innerHeight));
    assert.deepEqual(calls, []);
    await style.evaluate((node) => node.remove());
    await checkCover(card, proxyImage);
    assert.deepEqual(calls, [lookup, proxyImage]);
    assert.deepEqual(await storedCard(page), legacy);

    // 保存済みの日時が古いときは、拡張版だけが現在のパスを確認する。
    const outdated = {
      ...legacy,
      pixiv: { previewUrl: original, coverSource: source.replace('23/11/30', '23/10/00') },
    };
    await storedCard(page, outdated);
    calls.length = 0;
    await page.reload();
    await card.locator('a.pixiv-preview img').waitFor({ state: 'attached' });
    await page.getByText('架空の風景', { exact: true }).first().waitFor();
    await card.locator('a.pixiv-preview').scrollIntoViewIfNeeded();
    await page.waitForFunction(
      () =>
        document.querySelector('.phixiv-cover-help') ||
        document.querySelector('img.artwork-full')?.naturalWidth > 0,
    );
    assert.deepEqual(calls, [stale, lookup, proxyImage]);
    await checkCover(card, proxyImage);
    assert.deepEqual(await storedCard(page), outdated);
    // 同じ画像しかない場合は繰り返し要求せず従来のプレビューを表示する。
    latest = stale;
    calls.length = 0;
    await page.reload();
    await checkCover(card, original);
    assert.deepEqual(calls, [stale, lookup]);
    assert.match(await card.locator('.phixiv-cover-help').innerText(), /読み込めませんでした/);
    await page.locator('.settings-button').click();
    await page.locator('#settings-tab-advanced').click();
    await page
      .locator('.phixiv-tools')
      .getByText(/読み込めなかった表紙/)
      .waitFor();
    await page.keyboard.press('Escape');

    // 失敗直後でも、再試行した場合だけ画像の失敗記録と照会結果を両方破棄。
    latest = proxyImage;
    await card.locator('.phixiv-retry').click();
    await checkCover(card, proxyImage);
    assert.deepEqual(calls, [stale, lookup, stale, lookup, proxyImage]);
    assert.deepEqual(await storedCard(page), outdated);

    // ブラウザ側での後からの権限解除は通信エラーと区別する。
    calls.length = 0;
    await page.evaluate(() => window.testRevoke());
    await checkCover(card, original);
    assert.deepEqual(calls, [], '権限なしでは保存済みのパスでもphixivに接続しない');
    assert.match(await card.locator('.phixiv-cover-help').innerText(), /アクセス許可/);
    await storedCard(page, legacy);
    await page.reload();
    await checkCover(card, original);
    assert.deepEqual(calls, []);
    assert.match(await card.locator('.phixiv-cover-help').innerText(), /アクセス許可/);
    await page.locator('.settings-button').click();
    await page.locator('#settings-tab-advanced').click();
    const tools = page.locator('.phixiv-tools');
    assert.equal(await toggle.isChecked(), true);
    await tools.getByText(/アクセス許可がありません/).waitFor();
    assert.deepEqual(await requests(), []);
    await page.evaluate(() => (window.testDeny = true));
    await tools.locator('.phixiv-retry').click();
    await page.getByText('phixivへのアクセスが許可されませんでした。', { exact: true }).waitFor();
    assert.equal(await value(), 'on');
    assert.deepEqual(calls, []);
    await page.evaluate(() => {
      window.testDeny = false;
      window.testUnavailable = true;
    });
    await tools.locator('.phixiv-retry').click();
    await tools.getByText(/確認できませんでした/).waitFor();
    await card.getByText(/確認できませんでした/).waitFor();
    assert.deepEqual(calls, []);
    await page.evaluate(() => (window.testUnavailable = false));
    await tools.locator('.phixiv-retry').click();
    await tools.getByText(/アクセスは許可されています/).waitFor();
    await page.keyboard.press('Escape');
    await checkCover(card, proxyImage);
    assert.deepEqual(calls, [lookup, proxyImage]);

    // ブラウザの許可が残っても、設定をオフにすると従来の画像だけを読む。
    await page.locator('.settings-button').click();
    await page.locator('#settings-tab-advanced').click();
    assert.equal(
      await page.locator('#phixiv-covers').isVisible(),
      true,
      'サイドバー未展開でも表紙の設定は表示される',
    );
    assert.equal(await page.locator('#phixiv-covers').isChecked(), true);
    await page.locator('#phixiv-covers').uncheck();
    await page.waitForFunction((key) => localStorage.getItem(key) === 'off', setting);
    await page.getByRole('dialog').getByRole('button', { name: '閉じる', exact: true }).last().click();
    await checkCover(card, original);
    await page.reload();
    await checkCover(card, original);
    assert.equal(await value(), 'off');
    assert.equal(await notice.isVisible(), false);
    assert.deepEqual(await requests(), [{ origins: [origin] }, { origins: [origin] }]);
    assert.deepEqual(calls, [lookup, proxyImage]);
    assert.deepEqual(await storedCard(page), legacy);
    assert.deepEqual(errors, []);
    console.log('PASS extension: legacy pixiv cover, permission, visible-only lookup and opt-out');
  } catch (error) {
    console.error({ calls, errors });
    throw error;
  }
}

// 元のビルドと普段のChromeには触れない。テスト用のコピーだけにホスト権限を付ける。
const temp = await realpath(tmpdir());
const directory = await mkdtemp(resolve(temp, 'truefav-pixiv-cover-'));
try {
  const folder = resolve(directory, 'extension');
  const origin = 'https://www.phixiv.net/*';
  await cp(resolve(process.argv[3] || process.env.TRUEFAV_BUILD || 'dist'), folder, { recursive: true });
  const manifestPath = resolve(folder, 'manifest.json');
  assert.equal(await realpath(manifestPath), manifestPath);
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.host_permissions = [origin];
  await writeFile(manifestPath, JSON.stringify(manifest));
  const context = await launchFixture('', folder, { width: 1280, height: 900 });
  try {
    await checkLegacyCard(context, origin);
  } finally {
    await context.close();
  }
} finally {
  assert.equal(dirname(await realpath(directory)), temp);
  await rm(directory, { recursive: true, force: true, maxRetries: 3 });
}
