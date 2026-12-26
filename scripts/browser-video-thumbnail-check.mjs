// 実サイトにはアクセスせず、拡張で開いた動画のメタ情報と架空の配信画像を使って確認する。
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

const root = await mkdtemp(join(tmpdir(), 'truefav-video-'));
const extension = join(root, 'build');
const yt = 'https://www.youtube.com';
const nico = 'https://www.nicovideo.jp';
const watch = yt + '/watch?v=Yt_Mock-123';
const ytImage = 'https://i.ytimg.com/vi/Yt_Mock-123/hqdefault.jpg';
const nicoPage = nico + '/watch/sm12345678';
const nicoImage = 'https://nicovideo.cdn.nimg.jp/thumbnails/12345678/12345678.987654.L';
const shorts = yt + '/shorts/TFmock-4567';
const nextImage = 'https://i.ytimg.com/vi/TFmock-4567/maxresdefault.jpg';
let old = true;
let context;

// SNS上の保存パネルは閉じたShadow DOMのまま、試験用タブから画像と選択状態だけを確認する。
async function youtubePanel(page, review) {
  const panel = page.locator('#truefav-capture-panel');
  await panel.waitFor();
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = await cdp.send('DOM.getDocument');
    const { nodeId } = await cdp.send('DOM.querySelector', {
      nodeId: root.nodeId,
      selector: '#truefav-capture-panel',
    });
    const { node } = await cdp.send('DOM.describeNode', { nodeId, depth: 1, pierce: true });
    const shadow = node.shadowRoots?.find((item) => item.shadowRootType === 'closed');
    assert.ok(shadow, 'closed capture panel');
    const { object } = await cdp.send('DOM.resolveNode', { backendNodeId: shadow.backendNodeId });
    const { result, exceptionDetails } = await cdp.send('Runtime.callFunctionOn', {
      objectId: object.objectId,
      functionDeclaration: `async function () {
        const choice = this.querySelector('.tf-page-image');
        const notice = this.querySelector('.tf-social-thumb');
        const image = (choice || notice)?.querySelector('img');
        if (!image) return;
        await image.decode();
        return {
          url: image.src,
          visible: image.naturalWidth > 0 && image.getBoundingClientRect().width > 0,
          review: !!choice,
          checked: !!choice?.querySelector('input[type=checkbox]:checked'),
          notice: !!notice,
          saveButton: !!this.querySelector('.done'),
        };
      }`,
      returnByValue: true,
      awaitPromise: true,
    });
    assert.equal(exceptionDetails, undefined);
    assert.deepEqual(result.value, {
      url: ytImage,
      visible: true,
      review,
      checked: review,
      notice: !review,
      saveButton: review,
    });
  } finally {
    await cdp.detach();
  }
}

try {
  // 試験用のコピーでだけ、サイトの許可とメニュー操作を再現する。
  await cp(resolve(process.env.TRUEFAV_BUILD || 'dist'), extension, { recursive: true });
  const path = join(extension, 'manifest.json');
  const manifest = JSON.parse(await readFile(path, 'utf8'));
  manifest.host_permissions = [yt + '/*', nico + '/*'];
  await writeFile(path, JSON.stringify(manifest));
  const file = join(extension, 'background.js');
  await writeFile(
    file,
    `const menu=chrome.contextMenus.onClicked;
const listen=menu.addListener.bind(menu);
menu.addListener=fn=>{globalThis.manualSave=fn;listen(fn)};\n` + (await readFile(file, 'utf8')),
  );
  context = await launchFixture(join(root, 'profile'), extension, { width: 1366, height: 920 });
  await context.setOffline(true);
  const errors = [],
    images = [];
  context.on('weberror', (e) => errors.push(e.error().message));
  await context.route(/^https?:/, (route) => {
    const req = route.request();
    const url = req.url();
    if (req.resourceType() === 'image' && [ytImage, nicoImage, nextImage].includes(url)) {
      images.push(url);
      if (req.headers().referer) errors.push('referrer');
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#107060"/></svg>',
      });
    }
    if (req.isNavigationRequest() && [watch + '&list=unshared', nicoPage, shorts].includes(url)) {
      const image = url === nicoPage ? nicoImage : url === shorts && !old ? nextImage : ytImage;
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><meta charset="utf-8"><title>散歩の記録</title>
        <meta property="${url === nicoPage ? 'twitter:image' : 'og:image'}" content="${image}">
        <ytd-watch-metadata><like-button-view-model><button aria-pressed="false" onclick="this.ariaPressed='true'">高評価</button></like-button-view-model></ytd-watch-metadata>`,
      });
    }
    errors.push(url);
    return route.abort();
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const ui = await context.newPage();
  await ui.goto(new URL('/index.html', worker.url()).href);
  await ui.getByRole('button', { name: '設定とデータ管理' }).click();
  await ui.getByRole('tab', { name: 'SNS連携' }).click();
  assert.equal(await ui.getByLabel(/保存前に内容を確認/).isChecked(), true);
  await ui.getByLabel('YouTubeと連携', { exact: true }).check();
  await ui.getByText('YouTubeの連携を開始しました').waitFor();
  await ui.keyboard.press('Escape');
  const page = await context.newPage();
  const card = (href) =>
    ui.locator('.post-grid .bookmark-card').filter({ has: ui.locator('a.page-title[href="' + href + '"]') });
  async function thumbnail(url, expected) {
    await ui.bringToFront();
    const img = card(url).locator('a.video-thumbnail img');
    await img.scrollIntoViewIfNeeded();
    assert.equal(await img.getAttribute('src'), expected);
    await img.evaluate((element) => element.decode());
  }
  async function manual(url) {
    await page.bringToFront();
    await page.goto(url);
    await worker.evaluate(async (url) => {
      const tab = (await chrome.tabs.query({})).find((t) => t.url === url);
      if (!tab) throw new Error('Missing fixture tab');
      globalThis.manualSave({ menuItemId: 'save-bookmark', pageUrl: url, frameId: 0 }, tab);
    }, url);
    await card(url).waitFor();
  }
  await page.goto(watch + '&list=unshared');
  await page.getByText('高評価').click();
  await youtubePanel(page, true);
  await page.keyboard.press('Escape');
  await page.locator('#truefav-capture-panel').waitFor({ state: 'detached' });
  await ui.bringToFront();
  assert.equal(await card(watch).count(), 0, 'review cancelled without saving');

  await ui.getByRole('button', { name: '設定とデータ管理' }).click();
  await ui.getByRole('tab', { name: 'SNS連携' }).click();
  await ui.getByLabel(/保存前に内容を確認/).uncheck();
  await ui.getByText('設定を保存しました').waitFor();
  await ui.keyboard.press('Escape');
  await page.bringToFront();
  await page.reload();
  await page.getByText('高評価').click();
  await youtubePanel(page, false);
  await card(watch).getByText('YouTube · 高評価').waitFor();
  await thumbnail(watch, ytImage);
  console.log('PASS YouTube thumbnail in review, cancellation, immediate-save notification and saved card');
  await manual(nicoPage);
  await thumbnail(nicoPage, nicoImage);
  // 遷移先に前の動画の画像が残る。正しいメタ情報で開き直したときに初めて補完する。
  await manual(shorts);
  assert.equal(await card(shorts).locator('.video-thumbnail').count(), 0);
  old = false;
  await page.reload();
  await thumbnail(shorts, nextImage);
  await ui.reload();
  for (const [url, src] of [
    [watch, ytImage],
    [nicoPage, nicoImage],
    [shorts, nextImage],
  ])
    await thumbnail(url, src);
  assert.equal(await ui.locator('.post-grid .bookmark-card').count(), 3);
  // 表示に使った画像は添付に変換せず、カードには元のURLだけが残る。
  const stored = await ui.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('truefav');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const rows = db.transaction('posts').objectStore('posts').getAll();
          rows.onerror = () => reject(rows.error);
          rows.onsuccess = () => resolve(rows.result.map((row) => [row.pageImage, !!row.attachments]));
          db.close();
        };
      }),
  );
  assert.deepEqual(
    stored.sort(),
    [ytImage, nicoImage, nextImage].sort().map((url) => [url, false]),
  );
  assert.deepEqual(new Set(images), new Set([ytImage, nicoImage, nextImage]));
  assert.deepEqual(errors, []);
  console.log('PASS YouTube like, Niconico menu, stale Shorts metadata, revisit, restart and no referrer');
} finally {
  await context?.close();
  await rm(root, { recursive: true, force: true });
}
