// 旧版で計測を許可したブラウザでも、紹介とガイドは端末の保存内容や計測先に触れない。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { localePath, officialSite, pageLocales } from './web-metadata.mjs';

const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const origin = new URL(officialSite).origin;
const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME || undefined,
  headless: true,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});

async function check(lang, choice) {
  const stored = { 'truefav-language': 'ja', fixture: 'private-card' };
  if (choice) stored['truefav-site-analytics-v1'] = choice;
  const localStorage = Object.entries(stored).map(([name, value]) => ({ name, value }));
  const context = await browser.newContext({
    locale: lang,
    offline: true,
    serviceWorkers: 'block',
    storageState: { cookies: [], origins: [{ origin, localStorage }] },
  });
  context.setDefaultTimeout(8000);
  const errors = [];
  context.on('weberror', (error) => errors.push(error.error().message));
  await context.addInitScript((site) => {
    if (location.origin !== site) return;
    window.storageReads = [];
    for (const key of ['localStorage', 'sessionStorage', 'indexedDB']) {
      const value = window[key];
      Object.defineProperty(window, key, {
        get() {
          window.storageReads.push(key);
          return value;
        },
      });
    }
    document.addEventListener('securitypolicyviolation', (event) => {
      window.storageReads.push('CSP: ' + event.violatedDirective);
    });
  }, origin);

  // 実際のサイトや外部サービスに接続せず、ページと表示に必要な静的ファイルだけを返す。
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const file = url.pathname.slice(1);
    const document = request.resourceType() === 'document' && /^(about|guide)\/(?:[\w-]+\/)?$/.test(file);
    const asset =
      !url.search &&
      (['languages.css', 'icons/192.png', 'about/style.css', 'guide/style.css', 'guide/search.js'].includes(
        file,
      ) ||
        /^(?:about|guide)\/(?:[\w-]+\/)?[\w-]+\.(?:png|vtt)$/.test(file));
    if (request.method() === 'GET' && url.origin === origin && (document || asset)) {
      return route.fulfill({ path: resolve(root, document ? file + 'index.html' : file) });
    }
    errors.push('対象外の通信 ' + url.origin + url.pathname);
    return route.abort();
  });

  try {
    const page = await context.newPage();
    page.on('frameattached', () => errors.push('Unexpected frame'));
    for (const section of ['about', 'guide']) {
      const path = section + '/' + localePath(lang);
      await page.goto(officialSite + path + '?q=private-fixture#sample');
      assert.equal(await page.locator('html').getAttribute('lang'), lang);
      assert.ok(await page.locator('header a.brand').isVisible());
      assert.ok(await page.locator('footer a[href*="privacy.html#privacy"]').isVisible());
      assert.equal(await page.locator('script').count(), section === 'about' ? 0 : 1);
      if (section === 'guide') {
        assert.equal(await page.locator('script').evaluate((s) => s.src), officialSite + 'guide/search.js');
        await page.locator('.guide-views a[href="#use-cases"]').click();
        await page.locator('.style-choices a[href="#use-cases-travel"]').click();
        await page.locator('#guide-keyword').fill('private-search');
      } else {
        // 旧来のデモクリック計測を検出しつつ、アプリ本体には遷移しない。
        await page.evaluate(() =>
          window.addEventListener('click', (e) => e.preventDefault(), { once: true }),
        );
        await page.locator('.hero a[href*="demo=1"]').first().click();
      }
      assert.equal(
        await page.locator('iframe, [id^="analytics-"], [href*="analytics"], [href*="site-metrics"]').count(),
        0,
      );
      assert.deepEqual(await page.evaluate(() => window.storageReads), []);
      assert.deepEqual(errors, []);
    }
    await page.close();
    const state = await context.storageState();
    assert.deepEqual(state.cookies, []);
    assert.deepEqual(
      Object.fromEntries(
        state.origins.find((o) => o.origin === origin).localStorage.map(({ name, value }) => [name, value]),
      ),
      stored,
    );
    assert.deepEqual(errors, []);
    console.log('PASS about and guide', lang, choice || 'unset', 'no tracking, no storage access');
  } finally {
    await context.close();
  }
}

try {
  for (const lang of pageLocales) {
    for (const choice of [undefined, 'allow', 'decline']) await check(lang, choice);
  }
} finally {
  await browser.close();
}
