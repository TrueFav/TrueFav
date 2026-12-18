import assert from 'node:assert/strict';
import { mkdtemp, cp, readFile, writeFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { launchFixture } from './extension-fixture.mjs';

// 試験用コピーのメニューイベントだけを模擬。普段のChromeと外部サイトには接続しない。
const temp = await mkdtemp(join(tmpdir(), 'truefav-test-channel-'));
const extension = join(temp, 'extension');
const build = resolve(process.env.TRUEFAV_BUILD || 'dist');
let ctx;
try {
  await cp(build, extension, { recursive: true });
  const manifestPath = join(extension, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.host_permissions = ['https://www.youtube.com/*'];
  await writeFile(manifestPath, JSON.stringify(manifest));
  const script = join(extension, 'background.js');
  const original = await readFile(script, 'utf8');
  await writeFile(
    script,
    `
    const menuEvent = chrome.contextMenus.onClicked;
    const listen = menuEvent.addListener.bind(menuEvent);
    menuEvent.addListener = fn => { globalThis.simulateMenu = fn; listen(fn); };
  ` + original,
  );
  ctx = await launchFixture(join(temp, 'profile'), extension, { width: 1366, height: 920 });
  ctx.setDefaultTimeout(8000);
  await ctx.route(/^https?:/, (r) => r.abort());
  const worker = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  const index = new URL('/index.html', worker.url()).href;
  // 一時プロファイルの確認ウィンドウだけ、テスト用にフォームの要素を参照可能にする。
  await ctx.addInitScript(() => {
    if (location.pathname !== '/review.html') return;
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (opts) {
      return attach.call(this, { ...opts, mode: 'open' });
    };
  });
  const ui = await ctx.newPage();
  await ui.goto(index);
  await ui.getByRole('button', { name: '設定とデータ管理' }).click();
  await ui.getByRole('tab', { name: 'SNS連携' }).click();
  await ui.getByLabel(/保存前に内容を確認/).uncheck();
  await ui.getByText('設定を保存しました').waitFor();
  await ui.getByLabel('YouTubeと連携', { exact: true }).check();
  await ui.getByText('YouTubeの連携を開始しました').waitFor();
  await ui.keyboard.press('Escape');
  const cards = ui.locator('.post-grid .bookmark-card');
  const youtube = 'https://www.youtube.com';
  const id = 'tF_mock-123';
  const watch = youtube + '/watch?v=' + id;
  const channel = youtube + '/@sample.shelf';
  const other = youtube + '/channel/UC' + 'z'.repeat(22);
  const confirm = (p) => p.getByRole('checkbox', { name: 'この動画の投稿者であることを確認しました' });
  const save = (p) => p.getByRole('button', { name: '保存する', exact: true });
  async function menu(url, link, expected, videoId = id) {
    const next = ctx.waitForEvent('page');
    await worker.evaluate(
      ({ url, link }) => {
        globalThis.simulateMenu(
          { menuItemId: 'save-youtube-channel', pageUrl: url, linkUrl: link, frameId: 0 },
          { id: 1001, url, title: '(3) 試験用の棚 - YouTube' },
        );
      },
      { url, link },
    );
    const p = await next;
    await p.waitForURL(new URL('/review.html', index).href + '#*');
    await p.getByText('youtu.be/' + videoId + ' → ' + expected, { exact: true }).waitFor();
    assert.equal(await p.locator('[name=youtubeChannel]').inputValue(), expected);
    assert.equal(await confirm(p).isChecked(), false);
    return p;
  }
  async function closeUsing(p, button) {
    await Promise.all([p.waitForEvent('close'), button.click()]);
  }
  async function checkCard(href, name) {
    await ui.reload();
    const a = cards.locator('a.author-name');
    await a.waitFor();
    assert.equal(await cards.count(), 1);
    assert.equal(await a.getAttribute('href'), href);
    assert.equal(await a.textContent(), name);
    assert.equal(await cards.locator('a.original-link').getAttribute('href'), watch);
  }
  const first = await menu(watch + '&list=fictional', channel + '?si=fake', channel);
  await save(first).click();
  assert.equal(await confirm(first).evaluate((el) => el.validity.valueMissing), true);
  await ui.reload();
  await ui.getByRole('button', { name: '設定とデータ管理' }).waitFor();
  assert.equal(await cards.count(), 0);
  await confirm(first).check();
  await closeUsing(first, save(first));
  await checkCard(channel, '@sample.shelf');
  console.log('PASS watch: unchecked blocked, confirmed, reloaded, normalized video and handle');

  const shorts = await menu(youtube + '/shorts/' + id, other + '/shorts', other);
  await shorts.getByText('登録済み　' + channel).waitFor();
  await closeUsing(shorts, shorts.getByRole('button', { name: 'キャンセル', exact: true }));
  await checkCard(channel, '@sample.shelf');
  console.log('PASS Shorts: canceled another account, original unchanged');

  const live = await menu(youtube + '/live/' + id, other, other);
  await confirm(live).check();
  await live.locator('[name=youtubeChannel]').fill('@revised.creator');
  assert.equal(await confirm(live).isChecked(), false);
  await live.locator('[name=youtubeChannel]').fill(other);
  await confirm(live).check();
  await closeUsing(live, save(live));
  await checkCard(other, other.split('/').at(-1));
  console.log('PASS live: changing the channel resets confirmation, updated link, one card');

  // 手動のShortsカードを先に作り、登録と高評価のどちらも同じカードを使うことを確認する。
  const manualId = 'shorts00001';
  const originalUrl = youtube + '/shorts/' + manualId;
  const pageUrl = originalUrl + '?si=fictional';
  await ui.getByRole('button', { name: 'URLを追加' }).click();
  const dialog = ui.getByRole('dialog');
  await dialog.getByLabel('URL', { exact: true }).fill(originalUrl);
  await save(dialog).click();
  await dialog.waitFor({ state: 'detached' });
  const manual = await menu(pageUrl, channel + '/shorts', channel, manualId);
  await confirm(manual).check();
  await closeUsing(manual, save(manual));

  const page = await ctx.newPage();
  await page.route(pageUrl, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><meta charset="utf-8"><title>短い動画 - YouTube</title>
      <ytd-reel-video-renderer><div id="shorts-player"><a class="ytp-title-link" href="${originalUrl}"></a></div>
      <like-button-view-model>
      <button aria-pressed="false" onclick="this.ariaPressed='true'">高評価</button>
      </like-button-view-model></ytd-reel-video-renderer>`,
    }),
  );
  await page.goto(pageUrl);
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: '高評価' }).click();
  const shortCard = cards.filter({ has: ui.locator('a.original-link[href="' + originalUrl + '"]') });
  await shortCard.getByText('YouTube · 高評価').waitFor();
  await ui.reload();
  await shortCard.getByText('YouTube · 高評価').waitFor();
  assert.equal(await shortCard.locator('a.author-name').getAttribute('href'), channel);
  assert.equal(await cards.count(), 2);
  console.log('PASS manual Shorts: one card kept the original URL, confirmed channel and like');
} finally {
  await ctx?.close();
  await rm(temp, { recursive: true, force: true });
}
