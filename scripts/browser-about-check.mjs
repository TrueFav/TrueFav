// 紹介ページのリンクと表示を検査。--preview のときだけ、同じ見出しと挿絵から共有画像を作る。
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const preview = process.argv.includes('--preview');
const root = resolve(preview ? 'web' : process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const results = resolve('test-results/about');
const base = 'https://example.invalid/sub/';
const browser = await chromium.launch({ headless: true, executablePath: process.env.TRUEFAV_CHROME });
try {
  const context = await browser.newContext({ locale: 'ja-JP', offline: true, serviceWorkers: 'block' });
  const errors = [];
  await context.route('**/*', async (route) => {
    const url = route.request().url();
    const path = url.slice(base.length);
    if (
      !url.startsWith(base) ||
      !['about/', 'about/style.css', 'about/gallery.png', 'guide/search.png', 'icons/192.png'].includes(path)
    ) {
      errors.push('Unexpected resource');
      return route.abort();
    }
    return route.fulfill({ path: resolve(root, path === 'about/' ? 'about/index.html' : path) });
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await page.goto(base + 'about/');
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.locator('script,iframe,form,link[rel=manifest]').count(), 0);
  const links = await page.locator('a').evaluateAll((list) => list.map((a) => a.href));
  for (const path of [
    '',
    'index.html?demo=1',
    'privacy.html#privacy',
    'about/#developers',
    'guide/',
    'about/#mcp',
    'guide/#mcp',
    'guide/#chrome',
  ])
    assert.ok(links.includes(base + path), path);
  assert.equal(await page.locator('#features .screen img').count(), 2);
  const local = page.locator('#features strong').filter({ hasText: '開発者に送りません' });
  assert.ok(await local.isVisible());
  assert.match(await local.innerText(), /保存.*検索.*カードやメモ.*検索語/);
  const faq = await page.locator('#faq details[open]').first().innerText();
  assert.match(faq, /同期もAI連携も初期設定ではオフ/);
  assert.match(faq, /同期.*直接送り.*AI連携.*サーバーを経由/);
  const cloud = await page.locator('#truefav-mcp article').first().innerText();
  assert.match(cloud, /一時的に読み取り.*カードやメモの内容は公式サーバーに保存しません.*認証情報.*保管/);
  assert.match(await page.locator('#truefav-mcp').innerText(), /会話履歴に残る/);
  assert.equal(await page.locator('#mcp figure details').count(), 3);
  for (const image of await page.locator('img').all()) {
    await image.evaluate((img) => img.decode());
  }
  assert.ok(await page.evaluate(() => [...document.images].every((img) => img.naturalWidth > 0)));
  if (preview) {
    await page.setViewportSize({ width: 1200, height: 630 });
    await page.evaluate(() => {
      document.body.dataset.preview = 'true';
    });
    assert.deepEqual(errors, []);
    await page.screenshot({ path: resolve(root, 'about/preview.png') });
    console.log('Saved the 1200 x 630 social preview.');
  } else {
    const image = await readFile(resolve(root, 'about/preview.png'));
    assert.equal(image.readUInt32BE(16), 1200);
    assert.equal(image.readUInt32BE(20), 630);
    await mkdir(results, { recursive: true });
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 860 });
      assert.ok(await page.locator('header a[href="../guide/"]').isVisible());
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'horizontal overflow ' + width,
      );
      assert.ok(
        await page.locator('header').evaluate((header) => header.offsetHeight < 105),
        'wrapped header ' + width,
      );
      if (width === 390 || width === 1280) {
        await page.screenshot({ path: resolve(results, width + '.png'), fullPage: true });
        await page.locator('.hero a[href="#mcp"]').click();
        assert.ok(page.url().endsWith('#mcp'));
        const clip = await page.locator('#mcp').evaluate((section) => ({
          x: 0,
          y: section.offsetTop,
          width: innerWidth,
          height: section.offsetHeight,
        }));
        await page.screenshot({ path: resolve(results, 'mcp-' + width + '.png'), fullPage: true, clip });
        await page.evaluate(() => window.scrollTo(0, 0));
      }
    }
    await page.locator('nav a[href="#developers"]').click();
    assert.ok(page.url().endsWith('#developers'));
    assert.ok(await page.locator('#developers h2').isVisible());
    assert.equal(await page.locator('#developers a[href^="https://github.com/TrueFav/TrueFav"]').count(), 7);
    assert.deepEqual(errors, []);
    console.log('PASS: links, local resources, preview, 320 / 390 / 768 / 1280 px');
  }
} finally {
  await browser.close();
}
