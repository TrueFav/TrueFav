import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

const temp = await mkdtemp(join(tmpdir(), 'truefav-page-image-'));
const extension = join(temp, 'extension');
const site = 'https://journal.example.org';
const first = site + '/articles/walk';
const second = site + '/articles/cafe';
const plain = site + '/articles/shop';
const cloud = 'https://drive.google.com/file/d/fixture-outline/view';
const chosen = site + '/images/walk.png?w=640&q=85';
const declined = 'https://cdn.example.org/cafe.png';
const articles = new Map([
  [
    first,
    [
      '川沿いの散歩道',
      '<meta name="twitter:image" content="/unused.png"><meta property="og:image" content="../images/walk.png?w=640&amp;q=85">',
    ],
  ],
  [second, ['街角の喫茶店', '<meta name="twitter:image:src" content="' + declined + '">']],
  [plain, ['森の古書店', '']],
  [cloud, ['案内図.pdf - Google Drive', '<meta name="description" content="読み取ってはいけない内容">']],
]);
let context;
try {
  // 試験用のコピーにだけ、右クリック時の activeTab 相当の権限とメニュー操作の入口を用意する。
  await cp(resolve(process.env.TRUEFAV_BUILD || 'dist'), extension, { recursive: true });
  const manifestPath = join(extension, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.host_permissions = [site + '/*', new URL(cloud).origin + '/*'];
  await writeFile(manifestPath, JSON.stringify(manifest));
  const background = join(extension, 'background.js');
  const original = await readFile(background, 'utf8');
  await writeFile(
    background,
    `
    const toolbar = chrome.action.onClicked.addListener.bind(chrome.action.onClicked);
    chrome.action.onClicked.addListener = fn => { globalThis.simulateToolbar = fn; toolbar(fn); };
    const menuEvent = chrome.contextMenus.onClicked;
    const listen = menuEvent.addListener.bind(menuEvent);
    menuEvent.addListener = fn => { globalThis.simulateMenu = fn; listen(fn); };
    const commands = chrome.commands.onCommand;
    const onCommand = commands.addListener.bind(commands);
    commands.addListener = fn => { globalThis.simulateShortcut = fn; onCommand(fn); };
    const execute = chrome.scripting.executeScript.bind(chrome.scripting);
    globalThis.injections = 0;
    chrome.scripting.executeScript = (...args) => {
      globalThis.injections++;
      return execute(...args);
    };
  ` + original,
  );

  context = await launchFixture(join(temp, 'profile'), extension, { width: 1366, height: 920 });
  const errors = [];
  context.on('weberror', (event) => errors.push(event.error().message));
  const imageRequests = [];
  const visits = [];
  const unexpected = [];
  await context.route(/^https?:/, (route) => {
    const request = route.request();
    const url = request.url();
    const article = articles.get(url);
    if (article && request.isNavigationRequest()) {
      visits.push(url);
      const [title, meta] = article;
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><html><head><title>${title}</title><link rel="icon" href="data:,">${meta}</head>
          <body><article><h1>${title}</h1><p>架空の町を歩く記録です。</p></article></body></html>`,
      });
    }
    if ((url === chosen || url === declined) && request.resourceType() === 'image') {
      imageRequests.push({ url, referer: request.headers().referer });
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#107060"/></svg>',
      });
    }
    unexpected.push(url);
    return route.abort();
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const reviewURL = new URL('/review.html', worker.url()).href;
  // 実際の確認画面だけを開いた Shadow DOM にし、テストからチェックボックスを操作する。
  await context.addInitScript((reviewURL) => {
    if (location.href.split('#')[0] !== reviewURL) return;
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (options) {
      return attach.call(this, { ...options, mode: 'open' });
    };
  }, reviewURL);
  const ui = await context.newPage();
  await ui.goto(new URL('/index.html', worker.url()).href);
  const welcome = ui.locator('.empty-state .first-url');
  await welcome.waitFor();
  const cards = ui.locator('.post-grid .bookmark-card');
  const source = await context.newPage();
  async function review(url, expected, shortcut = false) {
    await source.goto(url);
    const next = context.waitForEvent('page');
    await worker.evaluate(
      async ({ url, shortcut }) => {
        const tab = (await chrome.tabs.query({})).find((item) => item.url === url);
        if (!tab) throw Error('試験用のタブが見つかりません');
        globalThis.injections = 0;
        if (shortcut) globalThis.simulateShortcut('save-bookmark', tab);
        else globalThis.simulateMenu({ menuItemId: 'save-bookmark', pageUrl: url, frameId: 0 }, tab);
      },
      { url, shortcut },
    );
    const page = await next;
    await page.waitForURL(reviewURL + '#*');
    const tag = page.locator('input[name="tag"]');
    await tag.waitFor();
    await page.getByText(url, { exact: true }).waitFor();
    const preview = page.locator('.tf-page-image img');
    const use = page.getByRole('checkbox', { name: 'この画像をサムネイルにする' });
    if (expected) {
      await preview.waitFor();
      assert.equal(await preview.getAttribute('src'), expected);
      await page.locator('.tf-use-image input:enabled').waitFor();
      assert.equal(await use.isChecked(), false);
    } else assert.equal(await preview.count(), 0);
    const finish = async (name) => {
      await Promise.all([
        page.waitForEvent('close'),
        page.getByRole('button', { name, exact: true }).click(),
      ]);
    };
    return { page, tag, use, finish };
  }

  const cancelled = await review(first, chosen);
  await cancelled.use.check();
  await cancelled.finish('キャンセル');
  await ui.reload();
  await welcome.waitFor();
  assert.equal(await cards.count(), 0);

  const accepted = await review(first, chosen);
  await accepted.use.check();
  await accepted.finish('保存する');
  const rejected = await review(second, declined);
  await rejected.use.check();
  await rejected.use.uncheck();
  await rejected.finish('保存する');
  await ui.bringToFront();
  await ui.reload();
  const withImage = cards.filter({ hasText: articles.get(first)[0] });
  const withoutImage = cards.filter({ hasText: articles.get(second)[0] });
  await withImage.waitFor();
  await withoutImage.waitFor();
  assert.equal(await cards.count(), 2);
  assert.equal(await withImage.locator('.page-title').getAttribute('href'), first);
  assert.equal(await withoutImage.locator('.page-title').getAttribute('href'), second);
  const cover = withImage.locator('.page-image-preview img');
  await cover.scrollIntoViewIfNeeded();
  await cover.waitFor();
  assert.equal(await cover.getAttribute('src'), chosen);
  assert.equal(
    await cover.evaluate(async (img) => {
      await img.decode();
      return img.naturalWidth;
    }),
    320,
  );
  assert.equal(await withoutImage.locator('.page-image-preview').count(), 0);
  assert.equal(imageRequests.filter(({ url }) => url === declined).length, 1);
  assert.ok(imageRequests.every(({ referer }) => !referer));
  // 初期設定では画像のない通常ページでも、保存を確定するまでは記事とタグを記録しない。
  const cancelPlain = await review(plain);
  await cancelPlain.tag.fill('未確定');
  await cancelPlain.tag.press('Enter');
  await cancelPlain.finish('キャンセル');
  await ui.reload();
  await withImage.waitFor();
  assert.equal(await cards.count(), 2);

  const book = await review(plain, undefined, true);
  await book.tag.fill('本屋');
  await book.tag.press('Enter');
  await book.tag.fill('散歩');
  await book.finish('保存する');
  await ui.reload();
  const article = cards.filter({ hasText: articles.get(plain)[0] });
  await article.locator('.article-indexed').waitFor();
  assert.deepEqual(await article.locator('.card-tags .tag-pill').allTextContents(), ['本屋', '散歩']);

  // 既存のタグと採用した画像を残したまま再保存できる。画像の再選択は求めない。
  const again = await review(plain);
  await again.page.getByRole('button', { name: 'タグ「本屋」を外す' }).waitFor();
  await again.tag.fill('地図');
  await again.finish('保存する');
  const existing = await review(first);
  await existing.tag.fill('水辺');
  await existing.finish('保存する');
  await ui.reload();
  await withImage.locator('.card-tags .tag-pill').waitFor();
  assert.equal(await cover.getAttribute('src'), chosen);
  assert.deepEqual(await article.locator('.card-tags .tag-pill').allTextContents(), ['本屋', '散歩', '地図']);
  assert.equal(await cards.count(), 3);

  // クラウド文書は確認の有無にかかわらず、タブの情報だけを使う。
  const file = await review(cloud, undefined, true);
  assert.equal(await worker.evaluate(() => globalThis.injections), 0);
  assert.equal(await file.page.locator('textarea[name="text"]').inputValue(), '');
  await file.tag.fill('旅行資料');
  await file.finish('保存する');
  await ui.reload();
  const fileCard = cards.filter({ hasText: '案内図.pdf' });
  await fileCard.waitFor();
  assert.equal(await fileCard.locator('.card-tags .tag-pill').textContent(), '旅行資料');
  assert.equal(await fileCard.locator('.article-indexed').count(), 0);
  assert.equal(await cards.count(), 4);
  assert.deepEqual(visits, [first, first, second, plain, plain, plain, first, cloud]);
  // 元のページに注入したサイドバーに限定し、別タブ・遷移前のURLは受け付けない。
  if (manifest.web_accessible_resources?.some((r) => r.resources.includes('page-panel.html'))) {
    await source.goto(plain);
    await source.bringToFront();
    const embedded = source.waitForEvent('framenavigated', {
      predicate: (f) => f.url().endsWith('/page-panel.html'),
    });
    await worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      await self.simulateToolbar(tab);
    });
    const panel = await embedded;
    await panel.locator('a.panel-item').first().waitFor();
    const attempt = (url) =>
      chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) =>
        chrome.runtime
          .sendMessage({
            type: 'truefav:side-panel:save',
            tabId: tab.id,
            windowId: tab.windowId,
            url,
          })
          .catch(() => undefined),
      );
    assert.equal(await ui.evaluate(attempt, plain), undefined);
    assert.equal(await panel.evaluate(attempt, first), 'unavailable');
    await panel.evaluate(() => window.dispatchEvent(new Event('focus')));
    await panel.locator('.panel-current').filter({ hasText: '保存済み' }).waitFor();
    assert.equal(await panel.locator('.panel-save').isVisible(), false);
    await panel.locator('.panel-modes [data-mode=social]').evaluate((button) => button.click());
    // 編集は一覧からも可能。ここでは従来どおり再取得する場合の確認と結果通知も検証。
    const cancelled = context.waitForEvent('page');
    await panel.locator('button.panel-save').evaluate((b) => b.click());
    const decline = await cancelled;
    await decline.getByText(plain, { exact: true }).waitFor();
    await decline.close();
    await panel.locator('.panel-status').filter({ hasText: 'キャンセル' }).waitFor();
    await source.bringToFront();
    const next = context.waitForEvent('page');
    await panel.locator('button.panel-save').evaluate((b) => b.click());
    const confirmation = await next;
    await confirmation.waitForURL(reviewURL + '#*');
    await confirmation.getByText(plain, { exact: true }).waitFor();
    await confirmation.getByRole('button', { name: 'タグ「本屋」を外す' }).waitFor();
    await panel.locator('.panel-status').filter({ hasText: '確認画面' }).waitFor();
    await confirmation.locator('input[name="tag"]').fill('パネル');
    await confirmation.getByRole('button', { name: '保存する', exact: true }).click();
    await article.locator('.card-tags .tag-pill').filter({ hasText: 'パネル' }).waitFor();
    assert.equal(await cards.count(), 4);
    await panel.locator('.panel-status').filter({ hasText: '現在の表示範囲外' }).waitFor();
    await panel.locator('.panel-status .panel-edit').evaluate((b) => b.click());
    await ui.locator('#bookmark-form').waitFor();
    await ui.keyboard.press('Escape');
    console.log('PASS サイドパネルからの保存・確認・既存タグの維持・送信元とURLの照合');
  }
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  console.log(
    'PASS 拡張の画像候補の選択と、右クリック・ショートカットからのマイタグ付き保存を確認しました。',
  );
} finally {
  await context?.close();
  await rm(temp, { recursive: true, force: true });
}
