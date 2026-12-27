// 公式URLへの要求を手元の配布物で返す。Google のタグも通信しない代用品に置き換える。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { localePath, officialSite, pageLocales } from './web-metadata.mjs';
import { metricsOrigin } from './site-analytics.mjs';

const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const marker = 'private-fixture-8462';
const frameURL = metricsOrigin + '/site-metrics.html';
const assets = new Set([
  'site-analytics.js',
  'analytics-choice.css',
  'languages.css',
  'site-metrics.html',
  'site-metrics.js',
]);
const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME || undefined,
  headless: true,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});

async function check(section, lang) {
  const canonical = officialSite + section + '/' + localePath(lang);
  const context = await browser.newContext({
    locale: lang,
    offline: true,
    serviceWorkers: 'block',
    viewport: { width: lang === 'ja' ? 320 : 1280, height: 820 },
  });
  context.setDefaultTimeout(8000);
  const errors = [];
  let allowed = false;
  let tags = 0;
  context.on('weberror', (error) => errors.push(error.error().message));
  await context.addInitScript(() => {
    if (window === window.top) return;
    window.testMessages = [];
    window.addEventListener('message', (event) => window.testMessages.push(event.data));
    window.addEventListener('pagehide', () => {
      window.testExitEvents = window.dataLayer
        ?.filter((entry) => entry[0] === 'event')
        .map((entry) => entry[1]);
    });
  });
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const tag = url.origin === 'https://www.googletagmanager.com' && url.pathname === '/gtag/js';
    const file = url.pathname.slice(1);
    if (tag || file.startsWith('site-metrics.')) {
      if (!allowed) errors.push('同意前か撤回後に計測を開始しました');
      if (request.headers().referer || url.href.includes(marker))
        errors.push('計測リクエストに閲覧情報が含まれています');
    }
    if (request.method() === 'GET' && tag) {
      tags++;
      const id = url.searchParams.get('id');
      if (!/^G-[A-Z0-9]{10}$/.test(id) || (process.env.TRUEFAV_GA4_ID && id !== process.env.TRUEFAV_GA4_ID))
        errors.push('計測IDが一致しません');
      return route.fulfill({
        contentType: 'text/javascript',
        body: 'document.cookie = "_ga=fixture; SameSite=None; Secure"; window.testTagLoaded = true;',
      });
    }
    if (url.href === frameURL && request.method() === 'GET') {
      return route.fulfill({ path: resolve(root, 'site-metrics.html') });
    }
    if (
      request.method() === 'GET' &&
      url.href.startsWith(officialSite) &&
      !file.includes('..') &&
      (/^(?:about|guide|icons)\/[\w./-]*$/.test(file) || assets.has(file))
    ) {
      return route.fulfill({ path: resolve(root, file.endsWith('/') ? file + 'index.html' : file) });
    }
    errors.push('対象外の通信 ' + url.origin + url.pathname);
    return route.abort();
  });

  try {
    const page = await context.newPage();
    await page.goto(canonical + '?q=' + marker + '-query#' + marker + '-hash', {
      referer: officialSite + 'from/' + marker + '-referrer',
    });
    const panel = page.locator('#analytics-choice');
    const settings = page.locator('footer #analytics-settings');
    const iframe = page.locator('iframe');
    await panel.waitFor();
    assert.equal(
      await page.locator('#analytics-privacy').getAttribute('href'),
      await page.locator('footer a[href*="privacy.html#privacy"]').getAttribute('href'),
    );
    await page.locator('#analytics-close').click();
    assert.ok(await panel.isHidden());
    assert.equal(await iframe.count(), 0);
    assert.equal(tags, 0);
    assert.deepEqual(errors, []);

    // 検索語・任意のタイトル・保存内容も、親から渡すメッセージの段階で除外する。
    await page.evaluate((value) => {
      localStorage.setItem('fixture', value + '-stored');
      document.title = value + '-title';
    }, marker);
    if (section === 'guide') await page.locator('#guide-keyword').fill(marker + '-search');
    await settings.click();
    allowed = true;
    await page.locator('#analytics-allow').click();
    await iframe.waitFor({ state: 'attached' });
    assert.ok(await iframe.isHidden());
    assert.equal(await iframe.getAttribute('sandbox'), 'allow-scripts allow-same-origin');
    assert.equal(await iframe.getAttribute('src'), frameURL);
    assert.equal(await iframe.getAttribute('credentialless'), '');
    assert.equal(await iframe.getAttribute('referrerpolicy'), 'no-referrer');
    const frame = await (await iframe.elementHandle()).contentFrame();
    await frame.waitForURL(frameURL);
    await frame.waitForFunction(() => window.testTagLoaded, null, { polling: 25 });
    assert.equal(tags, 1);
    assert.equal(await frame.evaluate(() => window.origin), metricsOrigin);
    assert.deepEqual(await context.cookies(), []);
    assert.ok(
      await frame.evaluate(() => {
        if (document.referrer || document.cookie !== '_ga=fixture') return false;
        try {
          window.parent.localStorage.getItem('fixture');
          return false;
        } catch (error) {
          return error.name === 'SecurityError';
        }
      }),
    );

    // 実際のデモには遷移せず、通常のリンク操作だけを計測側に届ける。
    const event = section === 'guide' ? 'style_view' : 'demo_click';
    if (section === 'guide') {
      await page.locator('.guide-views a[href="#use-cases"]').click();
      await page.locator('.style-choices a[href="#use-cases-travel"]').click();
    } else {
      await page.evaluate(() => window.addEventListener('click', (e) => e.preventDefault(), { once: true }));
      await page.locator('.hero a[href*="demo=1"]').first().click();
    }
    await frame.waitForFunction(
      (name) => window.dataLayer?.some((entry) => entry[0] === 'event' && entry[1] === name),
      event,
      { polling: 25 },
    );
    const sent = await frame.evaluate(() => ({
      messages: window.testMessages,
      commands: window.dataLayer.map((entry) => Array.from(entry)),
    }));
    if (section === 'about') {
      await frame.waitForFunction(() => window.testExitEvents, null, { polling: 25 });
      assert.deepEqual(await frame.evaluate(() => window.testExitEvents), ['page_view', 'demo_click']);
    } else assert.equal(await frame.evaluate(() => window.testExitEvents), undefined);
    assert.ok(!JSON.stringify(sent).includes(marker), '非公開の値が含まれています');
    const config = sent.commands.find(([command]) => command === 'config')[2];
    assert.deepEqual(sent.commands[0], ['set', 'send_page_view', false]);
    assert.deepEqual(sent.commands.find(([command]) => command === 'consent')[2], {
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'granted',
    });
    assert.equal(config.send_page_view, false);
    assert.equal(config.allow_google_signals, false);
    assert.equal(config.allow_ad_personalization_signals, false);
    const pageInfo = {
      page_location: canonical,
      page_title: 'TrueFav ' + section + ' (' + lang + ')',
      language: lang,
      page_referrer: '',
      source_group: 'internal',
    };
    const action = section === 'guide' ? { ...pageInfo, style_id: 'travel' } : pageInfo;
    assert.deepEqual(
      sent.commands.filter(([command]) => command === 'event'),
      [
        ['event', 'page_view', pageInfo],
        ['event', event, action],
      ],
    );

    // 同意が残っていても計測用ページを直接開いただけではタグを読み込まない。
    const crossTab = section === 'about' && lang === 'ja';
    const revokeIn = crossTab ? await context.newPage() : page;
    if (crossTab) {
      await revokeIn.goto(frameURL);
      assert.equal(await revokeIn.evaluate(() => window.testTagLoaded || window.dataLayer), undefined);
      assert.equal(tags, 1);

      // 別言語のガイドでも同意が引き継がれ、そこから両方の計測を止められる。
      await revokeIn.goto(officialSite + 'guide/en/');
      assert.ok(await revokeIn.locator('#analytics-choice').isHidden());
      const child = await (await revokeIn.locator('iframe').elementHandle()).contentFrame();
      await child.waitForURL(frameURL);
      await child.waitForFunction(() => window.testTagLoaded, null, { polling: 25 });
      assert.equal(tags, 2);
    }
    await revokeIn.locator('#analytics-settings').click();
    allowed = false;
    await revokeIn.locator('#analytics-decline').click();
    if (crossTab) await revokeIn.locator('iframe').waitFor({ state: 'detached' });
    await iframe.waitFor({ state: 'detached' });
    await page.reload();
    assert.ok(await settings.isVisible());
    assert.ok(await panel.isHidden());
    assert.equal(await iframe.count(), 0);
    assert.equal(tags, crossTab ? 2 : 1);
    assert.deepEqual(errors, []);
    if (crossTab) console.log('PASS direct metrics page, remembered consent and cross-tab revocation');
    console.log('PASS', section, lang, 'consent, isolated page_view,', event, 'revocation and reload');
  } finally {
    await context.close();
  }
}

try {
  for (const section of ['about', 'guide']) {
    for (const lang of pageLocales) await check(section, lang);
  }
} finally {
  await browser.close();
}
