// 外部サイト、利用者の保存データやAIを使わず、初回体験と5言語の案内を確認する。
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const base = 'https://example.invalid/sub/';
const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const out = resolve('test-results/tour');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.TRUEFAV_CHROME || undefined });
try {
  // 公開前でも公式配布のリンクがある場合だけを再現する。iCloudへは接続しない。
  const app = 'https://truefav.github.io/';
  const configured = process.env.TRUEFAV_IOS_SHORTCUT_URL?.trim();
  const shortcut = configured || 'https://www.icloud.com/shortcuts/' + '1234'.repeat(8);
  const phone = await browser.newContext({
    locale: 'fr-FR',
    userAgent: 'Mozilla/5.0 (iPhone)',
    viewport: { width: 375, height: 812 },
    serviceWorkers: 'block',
  });
  const requests = [];
  let includeShortcut = false;
  await phone.addInitScript(() => {
    window.shares = [];
    Object.defineProperty(navigator, 'share', {
      value: async (data) => window.shares.push(data),
    });
  });
  await phone.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.href.startsWith(app) && !url.pathname.includes('..')) {
      const path = url.pathname.slice(1);
      if (path === 'index.html') {
        const html = await readFile(resolve(root, 'index.html'), 'utf8');
        if (includeShortcut && configured) return route.fulfill({ contentType: 'text/html', body: html });
        const meta = includeShortcut ? '<meta name="truefav-ios-shortcut" content="' + shortcut + '">' : '';
        return route.fulfill({
          contentType: 'text/html',
          body: html
            .replace(/<meta name="truefav-ios-shortcut"[^>]*>/, '')
            .replace('</head>', meta + '</head>'),
        });
      }
      if (/^(assets|icons)\/[\w.-]+$/.test(path) || path === 'manifest.webmanifest')
        return route.fulfill({ path: resolve(root, path) });
    }
    requests.push(url.origin);
    return route.abort();
  });
  const setup = await phone.newPage();
  setup.setDefaultTimeout(8000);
  await setup.goto(app + 'index.html#phone-setup');
  const install = setup.locator('.shortcut-guide');
  await install.waitFor();
  assert.equal(await setup.locator('html').getAttribute('lang'), 'en');
  assert.equal(await install.locator('a.primary').count(), 0);
  assert.ok(await install.locator('input').isVisible());
  assert.equal(await install.locator('.shortcut-example').textContent(), '…#share=&text=URL Encode result');
  assert.deepEqual(await setup.evaluate(() => window.shares), []);
  await install.getByRole('button', { name: 'Test with text' }).click();
  const text = 'A+B & #1\n' + app + 'guide/en/#mobile';
  assert.deepEqual(await setup.evaluate(() => window.shares), [{ text }]);
  // 共有シートの先は実機で確認する。ここでは1回エンコードして同じ入力をWeb版に戻す。
  const preview = await phone.newPage();
  await preview.goto((await install.locator('input').inputValue()) + encodeURIComponent(text));
  const form = preview.locator('dialog[open] #bookmark-form');
  await form.waitFor();
  assert.equal(await form.locator('input[type=url]').inputValue(), app + 'guide/en/#mobile');
  assert.equal(await form.locator('textarea[name=text]').inputValue(), 'A+B & #1');
  await preview.getByRole('button', { name: 'Cancel', exact: true }).click();
  await form.waitFor({ state: 'detached' });
  assert.equal(await preview.locator('.post-card').count(), 0);
  await preview.close();
  includeShortcut = true;
  await setup.goto('about:blank');
  await setup.goto(app + 'index.html#phone-setup');
  await install.waitFor();
  assert.equal(await install.locator('a.primary').getAttribute('href'), shortcut);
  assert.equal(await install.locator('a.primary').getAttribute('rel'), 'noopener noreferrer');
  assert.equal(await install.locator('.shortcut-qr').count(), 0);
  await setup.screenshot({ path: resolve(out, 'ios-install.png') });
  assert.ok(await install.getByRole('button', { name: 'Test with text' }).isVisible());
  const manual = install.locator('summary, input, ol, a[href^="shortcuts:"]');
  assert.equal(await manual.count(), 0);
  // PCやAndroidでも、作成手順ではなく同じ配布先を表示する。
  await setup.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (X11; Linux x86_64)' });
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          if (window.shortcutLink) throw new DOMException('', 'NotAllowedError');
          window.shortcutLink = text;
        },
      },
    });
  });
  await setup.goto('about:blank');
  await setup.setViewportSize({ width: 1280, height: 800 });
  await setup.goto(app + 'index.html');
  const empty = setup.locator('.empty-state');
  await empty.locator('.empty-help > summary').click();
  await empty.getByRole('button', { name: 'Set up phone sharing' }).click();
  await setup.locator('#settings-tab-social[aria-selected=true]').waitFor();
  const qr = install.locator('.shortcut-qr img');
  if (configured === 'https://www.icloud.com/shortcuts/8e23a52e63e74bf585ceed2211f6a2be') {
    await qr.waitFor();
    assert.match(await qr.getAttribute('src'), /^data:image\/png;base64,/);
    assert.equal(
      await qr.evaluate(async (img) => {
        await img.decode();
        return img.naturalWidth;
      }),
      45,
    );
    await setup.setViewportSize({ width: 320, height: 800 });
    assert.equal(await qr.isVisible(), false);
    await setup.setViewportSize({ width: 1280, height: 800 });
  } else assert.equal(await qr.count(), 0);
  await setup.keyboard.press('Escape');
  await setup.locator('dialog[open]').waitFor({ state: 'detached' });
  await empty.locator('.empty-restore > summary').click();
  await empty.getByRole('button', { name: 'Storage & sync', exact: true }).click();
  await setup.locator('#settings-tab-storage[aria-selected=true]').waitFor();
  await setup.keyboard.press('Escape');
  await setup.locator('dialog[open]').waitFor({ state: 'detached' });
  await setup.locator('.heading-actions button[aria-label="Save from phone"]').click();
  await install.waitFor();
  assert.equal(await install.locator('a.primary').getAttribute('href'), shortcut);
  assert.equal(await manual.count(), 0);
  const copy = install.getByRole('button', { name: 'Copy shortcut link' });
  await copy.click();
  assert.equal(await setup.evaluate(() => window.shortcutLink), shortcut);
  await copy.click();
  assert.equal(await install.locator('input').inputValue(), shortcut);
  assert.deepEqual(requests, []);
  await phone.close();
  for (const [locale, width] of [
    ['en', 1280],
    ['en', 375],
    ['ja', 320],
    ['ko', 390],
    ['zh-CN', 390],
    ['zh-TW', 390],
  ]) {
    const ctx = await browser.newContext({
      locale,
      viewport: { width, height: 900 },
      serviceWorkers: 'block',
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await ctx.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.slice(5);
      if (
        url.href.startsWith(base) &&
        /^[\w./-]*$/.test(path) &&
        !path.includes('..') &&
        route.request().method() === 'GET'
      ) {
        return route.fulfill({
          path: resolve(root, path + (url.pathname.endsWith('/') ? 'index.html' : '')),
        });
      }
      errors.push(url.origin);
      return route.abort();
    });
    async function inspect(name) {
      await page.screenshot({
        path: resolve(out, name + '-' + locale + '-' + width + '.png'),
        animations: 'disabled',
      });
      const overflow = await page.evaluate(() =>
        [...document.querySelectorAll('html,header,main,nav,footer,section,.demo-tour,.tour-actions')]
          .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 2)
          .map((e) => [e.tagName, e.className, e.scrollWidth, e.clientWidth]),
      );
      assert.deepEqual(overflow, [], name + ' ' + width + ' ' + locale);
    }
    const segment = locale === 'ja' ? '' : locale + '/';
    const tourTerm = { ja: '窓際', en: 'window seat', ko: '창가', 'zh-CN': '窗边', 'zh-TW': '窗邊' }[locale];
    const policyId = locale === 'ja' ? 'privacy' : 'privacy-' + locale;
    for (const name of ['about', 'guide']) {
      await page.goto(base + name + '/');
      const menu = page.locator('header .languages');
      await menu.locator('summary').click();
      await menu.locator('a[hreflang="' + locale + '"]').click();
      assert.equal(await page.locator('html').getAttribute('lang'), locale);
      assert.equal(page.url(), base + name + '/' + segment);
      await inspect(name);
      await page.setViewportSize({ width: 320, height: 900 });
      await inspect(name + '-small');
      await menu.locator('summary').click();
      await inspect(name + '-languages');
      await menu.locator('a[hreflang="ja"]').click();
      assert.equal(page.url(), base + name + '/');
      await page.setViewportSize({ width, height: 900 });
      // 紹介ページから、案内した言語の喫茶店デモに直接入れることを確かめる。
      if (name === 'about') {
        await page.goto(base + 'about/' + segment);
        assert.ok((await page.locator('.hero small').innerText()).includes(tourTerm));
        await page.locator('.hero a.primary').click();
        await page.locator('.demo-tour').waitFor();
        assert.equal(await page.locator('html').getAttribute('lang'), locale);
        assert.equal(new URL(page.url()).searchParams.get('lang'), locale);
      }
    }
    await page.goto(base + 'privacy.html#' + policyId);
    assert.equal(await page.locator('.policy:visible').count(), 1);
    assert.equal(await page.locator('.policy:visible').getAttribute('lang'), locale);
    assert.equal(await page.locator('header nav:visible').getAttribute('lang'), locale);
    await inspect('privacy');
    for (const target of ['en', 'ko', 'zh-CN', 'zh-TW', 'ja']) {
      await page.locator('.policy:visible nav a[hreflang="' + target + '"]').click();
      assert.equal(await page.locator('.policy:visible').getAttribute('lang'), target);
    }
    await page.goto(base);
    const first = page.locator('.empty-state');
    await first.waitFor();
    await inspect('new-library');
    await first.locator('.empty-help > summary').click();
    const privacy = first.locator('.empty-privacy');
    const heading = {
      ja: 'あなたのお気に入りを、私たちは預かりません。',
      en: 'Your favorites stay with you.',
      ko: '내가 저장한 즐겨찾기는 내 손에.',
      'zh-CN': '你的收藏，由你保管。',
      'zh-TW': '你的收藏，由你保管。',
    };
    assert.equal(await privacy.locator('h3').innerText(), heading[locale]);
    assert.match(await privacy.innerText(), /TrueFav[\s\S]*AI/);
    await privacy.scrollIntoViewIfNeeded();
    await inspect('welcome');
    const guide = first.locator('.guide-link');
    assert.equal(await guide.getAttribute('href'), './guide/' + segment);
    assert.equal(await guide.getAttribute('hreflang'), locale);
    if (!(await page.locator('.settings-button').isVisible()))
      await page.locator('.breadcrumbs button').first().click();
    await page.locator('.settings-button').click();
    const settings = page.locator('dialog[open]');
    await settings
      .locator('.policy-links a[href="./privacy.html#' + policyId + '"]')
      .waitFor({ state: 'attached' });
    assert.equal(
      await settings
        .locator('.policy-links a[hreflang="' + locale + '"][href="./about/' + segment + '"]')
        .count(),
      1,
    );
    await page.keyboard.press('Escape');
    await settings.waitFor({ state: 'detached' });
    if (locale !== 'ja' && width !== 375) {
      const term = { en: 'coffee', ko: '커피', 'zh-CN': '咖啡', 'zh-TW': '咖啡' }[locale];
      await page.goto(base + 'index.html?demo=1&lang=' + locale);
      await page.locator('.post-card').first().waitFor();
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(
          [...document.images]
            .filter((img) => img.loading !== 'lazy')
            .map((img) => img.decode().catch(() => {})),
        );
      });
      await inspect('library');
      await page.locator('.demo-term').getByText(term, { exact: true }).click();
      await page.mouse.move(1, 1);
      await page.waitForFunction((term) => {
        const cards = document.querySelectorAll('.post-card');
        return cards.length === 3 && [...cards].some((card) => card.textContent.toLowerCase().includes(term));
      }, term);
      await inspect('coffee');
      await page.setViewportSize({ width, height: 900 });
      await page.goto(base);
      await first.waitFor();
    }
    const tour = first.locator('a[href*="tour=1"]');
    if (await tour.isHidden()) await first.locator('.empty-help > summary').click();
    await tour.click();
    const panel = page.locator('.demo-tour');
    await panel.waitFor();
    await inspect('start');
    await panel.locator('.tour-actions button').click();
    await page.locator('#bookmark-form').waitFor();
    assert.equal(await page.locator('#bookmark-form input[type=url]').isEditable(), false);
    await page.keyboard.press('Escape');
    await page.locator('#bookmark-form').waitFor({ state: 'detached' });
    await panel.locator('.tour-actions button').click();
    await page.locator('dialog button[type=submit]').click();
    await panel.locator('.eyebrow').filter({ hasText: '2 / 3' }).waitFor();
    assert.ok((await panel.locator('.tour-actions button').first().innerText()).includes(tourTerm));
    await panel.locator('.tour-actions button').first().click();
    await page.locator('.post-card').filter({ hasText: 'cafe.example' }).first().waitFor();
    await inspect('search');
    await panel.locator('.tour-actions button.primary').click();
    await panel.locator('.eyebrow').filter({ hasText: '3 / 3' }).waitFor();
    await inspect('example');
    await panel.locator('a').click();
    await first.waitFor();
    assert.equal(await page.locator('.post-card').count(), 0);
    assert.deepEqual(errors, []);
    console.log('PASS', locale, width);
    await ctx.close();
  }
} finally {
  await browser.close();
}
