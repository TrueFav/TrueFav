// 保存カードは検索対象外。通信を止めた状態で同じ説明を読んでから設定に移動する。
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const web = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const desktop = { width: 1280, height: 860 };
const origin = 'https://truefav.invalid';
const output = 'test-results/help-search';
const errors = [];
await mkdir(output, { recursive: true });

async function check(page, url, lang, extension = false) {
  page.setDefaultTimeout(6500);
  page.on('pageerror', (error) => errors.push(error.message));
  if (!extension)
    await page.addInitScript((language) => localStorage.setItem('truefav-language', language), lang);
  await page.goto(url);
  await page.locator('.empty-state').waitFor();
  if (extension) await page.locator('.settings-button').click();
  const field = page.locator('.settings-find input');
  const results = page.locator('.settings-matches');
  await field.waitFor();
  assert.equal(await page.evaluate(() => location.hash), '');
  const previous = page.url();
  const active = page.locator('.settings-tab[aria-selected="true"]');
  const tab = await active.getAttribute('id');
  if (!extension) assert.equal(tab, 'settings-tab-data');
  await field.fill('ChatGPT');
  await results.locator('.settings-match').first().waitFor();
  await results.locator('.guide-toggle').first().waitFor();
  assert.equal(await results.locator('.guide-hit').first().getAttribute('data-anchor'), 'chatgpt');
  assert.equal(await results.locator('.guide-group-title').count(), 2);
  assert.equal(await active.getAttribute('id'), tab);
  assert.equal(await results.locator('.guide-body:visible').count(), 0);
  await field.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  assert.equal(await field.inputValue(), 'ChatGPT');
  await field.press('ArrowDown');
  assert.ok(await results.locator('.settings-match:focus').count());
  await page.keyboard.press('Escape');
  assert.equal(await field.inputValue(), '');
  assert.equal(await results.locator('button').count(), 0);
  await field.fill('xyz-not-a-help-topic-571');
  await results.locator('[role=status]').waitFor();
  await field.fill('Dropbox');
  const sync = results.locator('.guide-hit[data-anchor=sync]');
  await sync.locator('.guide-toggle').click();
  await sync.locator('.guide-match-line').waitFor();
  assert.ok((await sync.locator('.guide-body').textContent()).includes('Dropbox'));
  assert.equal(await active.getAttribute('id'), tab);
  assert.equal(
    await page.evaluate(
      () =>
        document.querySelector('dialog[open]').scrollWidth >
        document.querySelector('dialog[open]').clientWidth + 1,
    ),
    false,
  );
  assert.equal(page.url(), previous);
  await sync.locator('.guide-action').click();
  assert.equal(await active.getAttribute('id'), 'settings-tab-storage');
  assert.equal(await field.inputValue(), '');
  if (lang === 'ja') {
    await field.fill('いいねが保存されない');
    const sns = results.locator('.guide-hit[data-anchor=capture-check]');
    await sns.locator('.guide-toggle').click();
    assert.equal(await sns.locator('.guide-action').count(), Number(extension));
    await field.fill('スマホを買い替えた');
    await results.locator('.guide-hit[data-anchor=local-care]').waitFor();
    await results.locator('.guide-hit[data-anchor=local-care] .guide-toggle').click();
    await results.locator('.guide-hit[data-anchor=local-care] .guide-action').click();
    await page.locator('#settings-panel .guide-transfer.settings-found').waitFor();
    await field.fill('スマホを買い替えた');
    await page.screenshot({
      path: output + (extension ? '/extension.png' : '/web.png'),
      animations: 'disabled',
    });
    await field.fill('窓際');
    assert.equal(await results.locator('.settings-match').count(), 0);
    await field.press('Enter');
    await results.locator('.guide-body:visible').first().waitFor();
    await field.fill('同期');
    const count = await results.locator('.guide-hit').count();
    await results.locator('.guide-more').click();
    assert.ok((await results.locator('.guide-hit').count()) > count);
    await field.press('Escape');
    assert.equal(await results.locator('button').count(), 0);
  }
  console.log('PASS', extension ? 'extension' : 'web', lang);
}

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME || undefined,
  headless: true,
  proxy: { server: 'http://127.0.0.1:1' },
});
try {
  for (const lang of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW']) {
    const page = await browser.newPage({
      locale: 'ja-JP',
      viewport: { width: 320, height: 760 },
      offline: true,
      serviceWorkers: 'block',
      colorScheme: lang === 'ja' ? 'dark' : 'light',
    });
    await page.context().route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (
        url.origin === origin &&
        !url.search &&
        /^\/(?:assets\/|icons\/|guide\/(?:[\w-]+\/)?)?[\w-]+\.(?:html|js|css|webmanifest|png|svg|mp4)$/.test(
          url.pathname,
        )
      )
        return route.fulfill({ path: resolve(web, url.pathname.slice(1)) });
      errors.push('unexpected request ' + url.origin);
      return route.abort();
    });
    await check(page, origin + '/index.html#help-settings-data', lang);
    // ガイドのリンクから開いた新しいタブでも起動時の設定を選び、再読み込み時には繰り返さない。
    const path = lang === 'ja' ? '' : lang + '/';
    await page.goto(origin + '/guide/' + path + 'index.html');
    const keyword = page.locator('#guide-keyword');
    await keyword.fill('ChatGPT');
    await keyword.press('Enter');
    const [app] = await Promise.all([
      page.context().waitForEvent('page'),
      page.locator('.guide-reading a').click(),
    ]);
    app.setDefaultTimeout(7500);
    await app.locator('#settings-tab-ai[aria-selected=true]').waitFor();
    assert.equal(app.url(), origin + '/index.html');
    assert.equal(await app.locator('.settings-find input').inputValue(), '');
    await app.reload();
    await app.locator('.empty-state').waitFor();
    assert.equal(await app.locator('.settings-dialog[open]').count(), 0);
    await app.close();
    await page.close();
  }
} finally {
  await browser.close();
}

const ext = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), desktop);
try {
  await ext.route(/^https?:/, (route) => {
    errors.push('unexpected extension request');
    return route.abort();
  });
  const worker = ext.serviceWorkers()[0] ?? (await ext.waitForEvent('serviceworker'));
  await check(await ext.newPage(), new URL('/index.html', worker.url()).href, 'ja', true);
} finally {
  await ext.close();
}
assert.deepEqual(errors, []);
