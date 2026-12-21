// 一時プロファイルの更新フラグだけを変更し、実サイトに接続せずに5言語を試す。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const fixture = 'https://notice.invalid';
const html = (await readFile(resolve(root, 'index.html'), 'utf8')).replace(/<link rel="manifest"[^>]*>/, '');
const context = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), {
  width: 1280,
  height: 900,
});
const errors = [];
const version = '0.19.9';
const key = 'truefav:notice:' + version;
const notice = '#release-notice';
const phrases = {
  en: ['collections', 'tags from Pocket', 'image provider', 'side panel', 'After syncing'],
  ko: ['컬렉션별로', '태그별로', '이미지 제공 서버', '측면 패널', '동기화하면'],
  'zh-CN': ['按收藏集', '按标签', '图片来源网站', '侧边栏', '同步后'],
  'zh-TW': ['依收藏集', '依標籤', '圖片來源網站', '側邊面板', '同步後'],
  ja: ['コレクション別', 'タグ別', '配信元', 'サイドパネル', '同期後'],
};
async function checkNotice(page, lang, extension) {
  await page.evaluate(
    ([k, lang]) => {
      localStorage.removeItem(k);
      localStorage.setItem('truefav-language', lang);
    },
    [key, lang],
  );
  await page.reload();
  const panel = page.locator(notice);
  await panel.waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), lang);
  assert.ok((await panel.locator('h2').textContent()).includes(version));
  const text = await panel.textContent();
  for (const term of ['Raindrop.io', 'Pocket', 'CSV', 'YouTube']) {
    assert.ok(text.includes(term), lang + ' ' + term);
  }
  const [collections, tags, provider, sidePanel, synced] = phrases[lang];
  for (const phrase of [collections, tags, provider]) assert.ok(text.includes(phrase), lang + ' ' + phrase);
  assert.equal(text.includes(sidePanel), extension);
  assert.equal(text.includes(synced), !extension);
  assert.equal(await panel.locator('.release-general').count(), extension ? 1 : 0);
  assert.equal(await panel.locator('.release-social').count(), 0);
  await panel.locator('.release-data').waitFor();
  return panel;
}
try {
  context.on('weberror', (e) => errors.push(e.error().message));
  await context.setOffline(true);
  await context.route(/^https?:/, (route) => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin === fixture && route.request().method() === 'GET') {
      if (pathname === '/index.html') return route.fulfill({ contentType: 'text/html', body: html });
      if (/^\/(?:assets|icons)\/[\w-]+\.(?:js|css|png)$/.test(pathname))
        return route.fulfill({ path: resolve(root, pathname.slice(1)) });
    }
    errors.push(origin);
    return route.abort();
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const index = new URL('index.html', worker.url()).href;
  const web = await context.newPage();
  await web.goto(fixture + '/index.html');
  await web.locator('.empty-state').waitFor();
  await web.waitForFunction((k) => localStorage.getItem(k) === '1', key);
  assert.equal(await web.locator(notice).count(), 0);
  // 初めての起動がスマホの共有メニュー経由だった場合も更新扱いにしない。
  await web.evaluate((k) => localStorage.removeItem(k), key);
  await web.goto('about:blank');
  const share = new URLSearchParams({ share: 'https://example.invalid/new', title: '共有の試験' });
  await web.goto(fixture + '/index.html#' + share);
  await web.waitForFunction((k) => localStorage.getItem(k) === '1', key);
  await web.locator('#bookmark-form').evaluate((form) => form.requestSubmit());
  await web.locator('.post-card').first().waitFor();
  await web.reload();
  await web.locator('.post-card').first().waitFor();
  assert.equal(await web.locator(notice).count(), 0);
  // 旧版のお知らせだけ既読の端末。
  await web.evaluate((k) => {
    localStorage.removeItem(k);
    localStorage.setItem('truefav:notice:0.19.8', '1');
  }, key);
  await web.goto(fixture + '/index.html');
  for (const lang of Object.keys(phrases)) await checkNotice(web, lang, false);
  await web.locator(notice + ' .release-data').click();
  await web.locator('#settings-tab-data[aria-selected=true]').waitFor();
  await web.locator('#protection-count').waitFor();
  assert.match(await web.locator('.upload-area input').getAttribute('accept'), /\.csv/);
  await web.locator('#import-markdown').waitFor();
  assert.equal(await web.evaluate(() => localStorage.getItem('truefav:notice:0.19.8')), '1');
  await web.locator('#settings-tab-general').click();
  await web.locator('.release-history > summary').click();
  const webDetails = web.locator('.release-history > .release-details');
  assert.match(await webDetails.textContent(), /Raindrop\.io.*Pocket.*Notion.*Markdown.*同期後.*Web版/s);
  assert.doesNotMatch(await webDetails.textContent(), /サイドパネル|SNS連携|再び開いた/);
  assert.equal(await webDetails.locator('.release-general,.release-social').count(), 0);
  await web.close();
  const page = await context.newPage();
  await page.goto(index);
  await page.locator('.empty-state').waitFor();
  await page.waitForFunction((k) => localStorage.getItem(k) === '1', key);
  assert.equal(await page.locator(notice).count(), 0);
  await page.evaluate(async (v) => {
    await chrome.storage.local.remove('truefav-social-start');
    await chrome.storage.local.set({ 'truefav-updated-to': v });
  }, version);
  for (const lang of Object.keys(phrases)) {
    const panel = await checkNotice(page, lang, true);
    await panel.locator('.release-general').waitFor();
    assert.equal(await page.locator('#social-start').count(), 0);
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(
        await panel.evaluate((el) => {
          const { left, right } = el.getBoundingClientRect();
          return (
            left >= 0 &&
            right <= innerWidth + 1 &&
            el.scrollWidth <= el.clientWidth + 1 &&
            [...el.querySelectorAll('button')].every((b) => b.scrollWidth <= b.clientWidth + 1)
          );
        }),
        lang + ' ' + width,
      );
      if (process.env.TRUEFAV_NOTICE_SHOTS && lang === 'ja')
        await panel.screenshot({ path: 'test-results/notice-' + width + '.png', animations: 'disabled' });
    }
  }
  await page.locator(notice + ' .release-general').click();
  await page.locator('#settings-tab-general[aria-selected=true]').waitFor();
  await page.locator('.side-panel-preferences select[name=mode]').waitFor();
  await page.locator(notice).waitFor({ state: 'hidden' });
  await checkNotice(page, 'ja', true);
  const second = await context.newPage();
  await second.goto(index);
  await second.locator(notice).waitFor();
  await second.locator(notice + ' .release-close').click();
  await page.locator(notice).waitFor({ state: 'hidden' });
  await page.reload();
  await page.locator('.empty-state').waitFor();
  assert.equal(await page.locator(notice).count(), 0);
  await page.locator('.settings-button').click();
  await page.locator('.release-history > summary').click();
  assert.match(
    await page.locator('.release-history > .release-details').textContent(),
    /サイドパネル.*ブックマークだけ.*マイタグ.*Raindrop\.io.*Pocket.*Notion.*Markdown.*YouTube.*ニコニコ動画.*サムネイル.*自分で外した画像/s,
  );
  const previous = page.locator('.release-previous summary');
  assert.ok((await previous.textContent()).includes('0.19.8'));
  await previous.click();
  assert.match(
    await page.locator('.release-previous').textContent(),
    /フォルダー別.*タグ別.*Markdown.*添付ファイル.*phixiv.*AI連携.*作品ID.*既存の接続設定.*自動保存.*URLを追加/s,
  );
  await page.locator('.release-import summary').click();
  assert.match(
    await page.locator('.release-import').textContent(),
    /0\.19\.7.*ENEX.*フォルダー名.*暗号化.*HTML.*復元.*Xの「いいね」/s,
  );
  await page.locator('.release-older summary').click();
  assert.match(await page.locator('.release-older').textContent(), /0\.19\.6.*検索条件.*ピン留め.*再同期/s);
  await page.locator('.release-earlier summary').click();
  assert.match(await page.locator('.release-earlier').textContent(), /両方を0\.19\.5以降/);
  await page.locator('.release-history > .release-details .release-social').click();
  await page.locator('#settings-tab-social[aria-selected=true]').waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS 更新案内、5言語、320/1280px、別タブで閉じる、設定から再確認、初回非表示');
} finally {
  await context.close();
}
