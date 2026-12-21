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
  const page = await browser.newPage({
    locale: 'ja-JP',
    viewport: { width, height: 850 },
    offline: true,
    serviceWorkers: 'block',
  });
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
    assert.equal(await notice.isVisible(), !mode);
  }

  try {
    await page.goto(site + '/index.html');
    await page.locator('.empty-state').waitFor();
    await storedCard(page, saved);
    // 初回の案内中に作品IDやパスをphixivへ渡さない。選択後は開いている一覧も更新する。
    await display(null, [source]);
    assert.match(await notice.innerText(), /IPアドレス/);
    const consent = width > 600;
    calls.length = 0;
    await notice
      .getByRole('button', { name: consent ? 'phixivを使う' : '今の表示を続ける', exact: true })
      .click();
    await notice.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), setting), consent ? 'on' : 'off');
    if (consent) await checkImage([proxyImage]);
    else {
      await preview.locator('img[src="' + source + '"]').waitFor();
      await preview.locator('img').evaluate((img) => img.decode());
      assert.equal(calls.includes(proxyImage), false);
    }
    await display('off', [source]);
    await display('on', [proxyImage]);
    failures.add(proxyImage);
    await display('on', [proxyImage, source]);
    failures.add(source);
    await display('on', [proxyImage, source, embed]);
    await display('off', [source, embed]);

    // 詳細設定からも切り替え可能。カードのリンクと保存済みの画像候補を変更しない。
    if (!(await page.locator('.settings-button').isVisible()))
      await page.locator('.breadcrumbs button').first().click();
    await page.locator('.settings-button').click();
    await page.locator('#settings-tab-general').click();
    const toggle = page.locator('#phixiv-covers');
    assert.equal(await toggle.count(), 0);
    await page.locator('#settings-tab-advanced').click();
    assert.equal(await page.locator('.side-panel-preferences').count(), 0, 'Web版では拡張専用の設定を隠す');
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
    assert.deepEqual(errors, []);
    console.log('PASS', width, 'pixiv links, phixiv opt-in, no referrer, full image and fallback order');
  } catch (error) {
    console.error({ width, calls, errors });
    throw error;
  } finally {
    await page.close();
  }
}

try {
  for (const width of [1280, 390]) await check(width);
} finally {
  await browser.close();
}

// 旧カードには画像パスがなく、作品番号しか残っていない。許可と表示範囲の両方を確認する。
async function checkLegacyCard(context, origin) {
  const original = 'https://embed.pixiv.net/decorate.php?illust_id=456';
  const legacy = { ...saved, pixiv: { previewUrl: original } };
  const lookup = 'https://www.phixiv.net/api/v1/statuses/29884416';
  const errors = [];
  const calls = [];
  context.on('weberror', (error) => errors.push(error.error().message));
  await context.setOffline(true);
  await context.route(/^https?:/, async (route) => {
    const req = route.request();
    const url = req.url();
    if (url !== original) calls.push(url);
    if (req.method() === 'GET' && !(await req.headerValue('referer'))) {
      if (req.resourceType() === 'image' && [original, proxyImage].includes(url))
        return route.fulfill(portrait);
      if (req.resourceType() === 'fetch' && url === lookup)
        return route.fulfill({
          json: { id: '456', media_attachments: [{ type: 'image', url: proxyImage }] },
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
    api.permissions.request = async (p) => {
      if (window.testDeny) return false;
      requests.push(p);
      sessionStorage.setItem('test-permissions', JSON.stringify(requests));
      return allowed(p);
    };
    api.permissions.contains = async (p) => allowed(p) && requests.some(allowed);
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
    await notice.waitFor();
    assert.equal(await value(), null);
    assert.deepEqual(await requests(), []);
    assert.deepEqual(calls, []);

    // ブラウザでアクセスを拒否しても設定を有効にせず、IDを問い合わせない。
    await page.evaluate(() => (window.testDeny = true));
    await notice.getByRole('button', { name: 'phixivを使う', exact: true }).click();
    await page.getByText('phixivへのアクセスが許可されませんでした。', { exact: true }).waitFor();
    assert.equal(await value(), null);
    assert.deepEqual(calls, []);
    await page.evaluate(() => (window.testDeny = false));

    // 同意後に一覧が再描画されても、画面外の作品番号を送らない。
    const style = await page.addStyleTag({
      content: '.post-grid .pixiv-preview { transform: translateY(300vh) !important }',
    });
    await notice.getByRole('button', { name: 'phixivを使う', exact: true }).click();
    await notice.waitFor({ state: 'hidden' });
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
    assert.deepEqual(await requests(), [{ origins: [origin] }]);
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
