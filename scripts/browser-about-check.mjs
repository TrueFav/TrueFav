// 紹介ページのリンクと表示を検査。--preview のときだけ、同じ見出しと挿絵から共有画像を作る。
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { localePath, officialSite, pageLocales } from './web-metadata.mjs';

const preview = process.argv.includes('--preview');
const root = resolve(preview ? 'web' : process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const results = resolve('test-results/about');
const official = !preview && existsSync(resolve(root, 'sitemap.xml'));
const base = official ? 'https://example.invalid/' : 'https://example.invalid/sub/';
const localResources = new Set(['about/style.css', 'languages.css', 'icons/192.png']);
for (const lang of pageLocales) {
  const path = localePath(lang);
  localResources.add('about/android/' + (lang === 'ja' ? 'ja' : 'en') + '.png');
  localResources.add('about/android/' + lang + '.vtt');
  localResources.add('about/' + path);
  localResources.add('about/' + path + 'gallery.png');
  localResources.add('guide/' + path + 'search.png');
}
const browser = await chromium.launch({ headless: true, executablePath: process.env.TRUEFAV_CHROME });
try {
  const context = await browser.newContext({ locale: 'ja-JP', offline: true, serviceWorkers: 'block' });
  const errors = [];
  await context.route('**/*', async (route) => {
    const url = route.request().url();
    const path = url.slice(base.length);
    if (!url.startsWith(base) || !localResources.has(path)) {
      errors.push('Unexpected resource');
      return route.abort();
    }
    return route.fulfill({ path: resolve(root, path.endsWith('/') ? path + 'index.html' : path) });
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await page.goto(base + 'about/');
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.locator('iframe,form,link[rel=manifest]').count(), 0);
  assert.equal(await page.locator('script').count(), 0);
  if (official) {
    assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'), officialSite + 'about/');
  }
  const links = await page.locator('a').evaluateAll((list) => list.map((a) => a.href));
  for (const path of [
    '',
    'index.html?demo=1',
    'privacy.html#privacy',
    'about/#developers',
    'about/#support',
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
  const support = page.locator('#support');
  const sponsor = support.locator('a[href="https://github.com/sponsors/TrueFav"]');
  assert.equal(await sponsor.count(), 1);
  assert.ok(await sponsor.isVisible());
  assert.equal(await sponsor.getAttribute('rel'), 'noreferrer');
  assert.match(await support.innerText(), /無料/);
  assert.match(await support.innerText(), /単発3米ドル.*月額3・10・30米ドル/);
  assert.equal(await page.locator('#mcp figure details').count(), 3);
  for (const image of await page.locator('img').all()) {
    await image.evaluate((img) => img.decode());
  }
  assert.ok(await page.evaluate(() => [...document.images].every((img) => img.naturalWidth > 0)));
  if (preview) {
    await page.setViewportSize({ width: 1200, height: 630 });
    for (const lang of pageLocales) {
      const dir = 'about/' + localePath(lang);
      await page.goto(base + dir);
      assert.equal(await page.locator('html').getAttribute('lang'), lang);
      await page.evaluate(async () => {
        document.body.dataset.preview = 'true';
        await document.fonts.ready;
        await document.querySelector('.brand img').decode();
      });
      for (const selector of ['.brand', '.lead', '.photo', '.note', '.search']) {
        const { x, y, width, height } = await page.locator(selector).boundingBox();
        assert.ok(x > 0 && y > 0 && x + width < 1200 && y + height < 630, lang + ' ' + selector);
      }
      assert.deepEqual(errors, []);
      await page.screenshot({ path: resolve(root, dir + 'preview.png') });
      console.log('Saved 1200 x 630 social preview:', lang);
    }
  } else {
    for (const lang of pageLocales) {
      const image = await readFile(resolve(root, 'about/' + localePath(lang) + 'preview.png'));
      assert.equal(image.readUInt32BE(16), 1200);
      assert.equal(image.readUInt32BE(20), 630);
    }
    await mkdir(results, { recursive: true });
    // 保存先の説明は展開前から読め、同期とクラウドAIの説明も同じ画面で確認できる。
    for (const lang of pageLocales) {
      await page.goto(base + 'about/' + localePath(lang));
      // 保存と検索の実例を先に見せ、同じ言語の使い方へつなぐ。参加手順を初回操作に混ぜない。
      assert.equal(await page.locator('main > .hero + a.everyday + #features .example').count(), 2);
      assert.equal(
        await page.locator('a.everyday').evaluate((a) => a.href),
        base + 'guide/' + localePath(lang) + '#use-cases',
      );
      assert.equal(await page.locator('#features .use-cases dl dt').count(), 3);
      assert.equal(
        await page.locator('#features a[href$="#use-cases"]').evaluate((a) => a.href),
        base + 'guide/' + localePath(lang) + '#use-cases',
      );
      assert.equal(await page.locator('#features ~ #android-test .test-feedback').count(), 1);
      for (const [section, anchor] of [
        ['#faq', 'editions'],
        ['#mcp', 'ai-change-status'],
        ['footer', 'feedback'],
      ]) {
        const link = page.locator(section + ' a[href$="#' + anchor + '"]');
        assert.equal(await link.evaluate((a) => a.href), base + 'guide/' + localePath(lang) + '#' + anchor);
        assert.ok(await link.isVisible());
      }
      assert.equal(await page.locator('a[href="#android-test"]').count(), 1);
      assert.equal(await page.locator('header a[href="#developers"],header a[href="#support"]').count(), 0);
      assert.ok(await page.locator('footer a[href="#developers"]').isVisible());
      const plugins = page.locator('#developers details.plugins');
      assert.equal(await plugins.locator('article a:visible').count(), 0);
      await plugins.locator('summary').focus();
      await page.keyboard.press('Enter');
      assert.equal(await plugins.locator('article a:visible').count(), 4);
      await plugins.locator('summary').click();
      assert.equal(await page.locator('#faq > div > details[open]').count(), 1);
      assert.equal(await page.locator('#faq > div > details:nth-child(2) a[href$="#sync"]').count(), 1);
      const notice = page.locator('.hero .privacy-note');
      const toggle = notice.locator('summary');
      const policy = notice.locator('details a');
      for (const width of [320, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 860 });
        await page.evaluate(() => window.scrollTo(0, 0));
        const start = page.locator('.hero .actions a');
        assert.deepEqual(await start.evaluateAll((links) => links.map((link) => link.href)), [
          base + 'index.html?demo=1&tour=1&lang=' + lang,
          base,
        ]);
        for (const action of await start.all()) {
          const box = await action.boundingBox();
          assert.ok(box.height >= 44 && box.y + box.height <= 700, lang + width);
        }
        assert.ok(await page.locator('#features .use-cases').isVisible());
        assert.ok(await notice.locator('#privacy-promise').isVisible());
        assert.equal(await notice.locator('ul > li:visible').count(), 3);
        assert.ok(await notice.locator('li a[href$="#backup"]').isVisible());
        assert.ok(await notice.locator('li a[href="#developers"]').isVisible());
        assert.ok(!(await policy.isVisible()));
        if (width === 390 || width === 1280)
          await page.screenshot({ path: resolve(results, 'hero-' + lang + '-' + width + '.png') });
        await toggle.click();
        assert.ok(await policy.isVisible());
        assert.equal(await policy.getAttribute('hreflang'), lang);
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          lang + width,
        );
        if (lang === 'ja') {
          assert.match(await notice.innerText(), /預かりません。/);
          assert.match(await notice.innerText(), /一時的に処理.*認証情報.*照合情報/);
        }
        await toggle.click();
        await page.locator('.hero a[href="#android-test"]').click();
        await page.waitForURL(base + 'about/' + localePath(lang) + '#android-test');
        const android = page.locator('#android-test');
        await android.locator('h2').waitFor();
        const steps = android.locator('ol a');
        assert.equal(await steps.count(), 3);
        for (const link of await steps.all()) {
          const box = await link.boundingBox();
          assert.ok(box.height >= 44 && box.x >= 0 && box.x + box.width <= width + 1, lang + width);
        }
        assert.equal(await android.locator('video').evaluate((v) => v.paused && v.currentTime === 0), true);
        if (width === 390 || width === 1280)
          await android.screenshot({ path: resolve(results, 'android-' + lang + '-' + width + '.png') });
        const continuity = page.locator('#continuity');
        await continuity.locator('summary').click();
        assert.match(await continuity.innerText(), /JSONL/);
        assert.ok(await continuity.locator('a[href$="#backup"]').isVisible());
        await continuity.locator('summary').click();
      }
    }
    await page.goto(base + 'about/');
    for (const width of [320, 390, 511, 621, 761, 768, 931, 1061, 1280]) {
      await page.setViewportSize({ width, height: 860 });
      assert.ok(await page.locator('header a[href="../guide/"]').isVisible());
      assert.ok(await page.locator('footer a[href="#support"]').isVisible());
      assert.ok(await page.locator('header .open').isVisible());
      const brand = await page.locator('header .brand').boundingBox();
      const open = await page.locator('header .open').boundingBox();
      assert.ok(brand.x + brand.width < open.x, 'header overlap ' + width);
      assert.ok(
        await page.locator('header').evaluate((header) => header.scrollWidth <= header.clientWidth + 1),
        'header overflow ' + width,
      );
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'horizontal overflow ' + width,
      );
      assert.ok(
        await page.locator('header').evaluate((header) => header.offsetHeight < 105),
        'wrapped header ' + width,
      );
      if (width === 390 || width === 1280) {
        await page.locator('footer a[href="#support"]').click();
        await page.waitForURL(base + 'about/#support');
        await support.screenshot({ path: resolve(results, 'support-' + width + '.png') });
        const summary = support.locator('summary');
        await summary.click();
        const plans = await support.locator('details p').allInnerTexts();
        assert.equal(plans.length, 3);
        assert.match(plans[0], /単発3米ドル.*月額3米ドル.*開発支援のみ/);
        assert.match(plans[1], /月額10米ドル.*希望.*お名前を公式サイトに掲載/);
        assert.match(plans[2], /月額30米ドル.*希望.*お名前とリンクを公式サイトに掲載/);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await summary.click();
        await page.evaluate(() => window.scrollTo(0, 0));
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
    await page.locator('footer a[href="#developers"]').click();
    assert.ok(page.url().endsWith('#developers'));
    assert.ok(await page.locator('#developers h2').isVisible());
    assert.equal(await page.locator('#developers a[href^="https://github.com/TrueFav/TrueFav"]').count(), 7);
    assert.deepEqual(errors, []);
    console.log('PASS: links, support, local resources, preview, 320–1280 px');
  }
} finally {
  await browser.close();
}
