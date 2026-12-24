// 本体のカード操作から、利用者が選んだ項目だけ更新されることを確認する。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const base = 'https://truefav.invalid/';
const target = 'https://garden.example.org/path';
const browser = await chromium.launch({ executablePath: process.env.TRUEFAV_CHROME || undefined });
try {
  for (const mobile of [false, true]) {
    const ctx = await browser.newContext({
      locale: 'ja-JP',
      viewport: mobile ? { width: 375, height: 812 } : { width: 1366, height: 900 },
      isMobile: mobile,
      hasTouch: mobile,
      serviceWorkers: 'block',
    });
    const errors = [];
    let reads = 0;
    await ctx.route('**/*', (route) => {
      const request = route.request(),
        url = new URL(request.url()),
        file = url.pathname.slice(1) || 'index.html';
      if (url.origin + '/' === base && /^(?:(?:icons|assets)\/)?[\w-][\w.-]*$/.test(file))
        return route.fulfill({ path: resolve(root, file) });
      if (request.url() === target) {
        reads++;
        if (request.headers().cookie || request.headers().referer) errors.push('page request credentials');
        return route.fulfill({
          headers: { 'Access-Control-Allow-Origin': '*' },
          contentType: 'text/html',
          body:
            '<meta property="og:title" content="Garden Update"><meta name=description content="An orchard"><meta property="og:image" content="/unwanted.png"><img src="https://example.org/dont-load"><article><p>' +
            'Secret garden landmarks and twilight reading. '.repeat(20) +
            '</p></article>',
        });
      }
      errors.push(url.origin);
      return route.abort();
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(7000);
    p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript(() => localStorage.setItem('truefav.pageImageOnPaste', '0'));
    await p.goto(base);
    const $ = (s) => p.locator(s);
    await $('.empty-state').getByRole('button', { name: 'URLを貼り付ける' }).click();
    const form = $('#bookmark-form');
    await form.locator('input[type=url]').fill(target);
    await form.getByLabel('タイトル', { exact: true }).fill('Garden label');
    await p.getByRole('button', { name: '保存する', exact: true }).click();
    const card = $('.post-card').filter({ hasText: 'Garden label' });
    await card.locator('.page-details-open').click();
    assert.equal(reads, 0);
    await $('#page-fetch').click();
    await $('#page-article').waitFor();
    assert.equal(await $('#page-title').isChecked(), false);
    await $('#page-image').uncheck();
    await $('#page-article').check();
    assert(
      await p.evaluate(() => {
        const d = document.querySelector('dialog[open]');
        return d.clientWidth + 1 >= d.scrollWidth;
      }),
    );
    await $('#page-apply').click();
    await card.locator('.article-indexed').waitFor();
    await p.reload();
    await card.locator('.article-indexed').waitFor();
    assert.equal(reads, 1);
    assert.deepEqual(errors, []);
    console.log(
      'PASS',
      mobile ? 'mobile web' : 'desktop web',
      'manual article update, original title kept, no image request',
    );
    await ctx.close();
  }
} finally {
  await browser.close();
}
