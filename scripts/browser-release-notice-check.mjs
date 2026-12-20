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
const key = 'truefav:notice:0.19.5';
const notice = '#release-notice';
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
  // 既存のカードがあり、まだお知らせを読んでいない端末。
  await web.evaluate((k) => localStorage.removeItem(k), key);
  await web.goto(fixture + '/index.html');
  await web.reload();
  await web.locator(notice).waitFor();
  assert.equal(await web.locator(notice + ' .release-social').count(), 0);
  await web.locator(notice + ' .release-storage').click();
  await web.locator('#settings-tab-storage[aria-selected=true]').waitFor();
  await web.close();
  const page = await context.newPage();
  await page.goto(index);
  await page.locator('.empty-state').waitFor();
  await page.waitForFunction((k) => localStorage.getItem(k) === '1', key);
  assert.equal(await page.locator(notice).count(), 0);
  await page.evaluate(async () => {
    await chrome.storage.local.remove('truefav-social-start');
    await chrome.storage.local.set({ 'truefav-updated-to': '0.19.5' });
  });
  for (const lang of ['en', 'ko', 'zh-CN', 'zh-TW', 'ja']) {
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
  const second = await context.newPage();
  await second.goto(index);
  await second.locator(notice).waitFor();
  await second.locator(notice + ' .release-close').click();
  await page.locator(notice).waitFor({ state: 'hidden' });
  await page.reload();
  await page.locator('.empty-state').waitFor();
  assert.equal(await page.locator(notice).count(), 0);
  await page.locator('.settings-button').click();
  await page.locator('.release-history summary').click();
  await page.locator('.release-history .release-social').click();
  await page.locator('#settings-tab-social[aria-selected=true]').waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS 更新案内、5言語、320/1280px、別タブで閉じる、設定から再確認、初回非表示');
} finally {
  await context.close();
}
