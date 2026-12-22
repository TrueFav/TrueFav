// 公開用ビルドのデモで片手操作を確認する。架空のページ以外に接続しない。
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { resolve } from 'node:path';

const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const origin = 'https://mobile.example';
const browser = await chromium.launch({ headless: true, executablePath: process.env.TRUEFAV_CHROME });
try {
  for (const [locale, width, height] of [
    ['ja', 320, 568],
    ['en', 360, 640],
    ['ko', 390, 700],
    ['zh-CN', 360, 720],
    ['zh-TW', 320, 610],
    ['ja', 390, 812],
  ]) {
    const context = await browser.newContext({
      offline: true,
      serviceWorkers: 'block',
      hasTouch: true,
      isMobile: true,
      locale,
      viewport: { width, height },
    });
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (
        url.origin === origin &&
        /^\/(?:assets\/|icons\/)?[\w-]+\.(?:html|js|css|webmanifest|png|svg|webp|jpg|mp4)$/.test(url.pathname)
      )
        return route.fulfill({ path: resolve(root, url.pathname.slice(1)) });
      return route.abort();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(9000);
    await page.goto(origin + '/index.html?demo=1&lang=' + locale);
    const dock = page.locator('.mobile-actions');
    const cards = page.locator('.post-grid .post-card');
    const search = page.locator('.search-wrap input[type=search]');
    const shot = async (label) => {
      if (process.env.TRUEFAV_SCREENSHOTS)
        await page.screenshot({
          path: resolve(
            process.env.TRUEFAV_SCREENSHOTS,
            'mobile-' + locale + '-' + width + '-' + label + '.png',
          ),
          animations: 'disabled',
        });
    };
    await cards.first().waitFor();
    await dock.waitFor();
    await cards.nth(2).scrollIntoViewIfNeeded();
    await shot('dock');
    assert.equal(await dock.locator('button:visible').count(), 3);
    assert.ok(
      await dock.evaluate((n) =>
        Array.from(n.querySelectorAll('button')).every((b) => {
          const box = b.getBoundingClientRect();
          return (
            box.width >= 44 &&
            box.height >= 44 &&
            box.left >= 0 &&
            box.right <= innerWidth + 1 &&
            box.bottom <= innerHeight + 1
          );
        }),
      ),
    );
    await dock.locator('button').first().tap();
    assert.ok(await search.evaluate((e) => document.activeElement === e));
    await dock.waitFor({ state: 'hidden' });
    await search.fill('missing-8361');
    await cards.first().waitFor({ state: 'detached' });
    await search.press('Enter');
    await dock.waitFor();
    assert.equal(await dock.locator('.mobile-tags').isVisible(), false);
    await dock.locator('button').first().tap();
    await search.clear();
    await search.press('Enter');
    await cards.first().waitFor();
    await dock.locator('.mobile-tags').tap();
    const picker = page.locator('.mobile-tag-picker');
    await picker.waitFor();
    await shot('tags');
    await dock.waitFor({ state: 'hidden' });
    await picker.locator('.mobile-card-choice').first().tap();
    const tag = page.locator('dialog input[name=tags]');
    await tag.waitFor();
    assert.ok(await tag.evaluate((el) => document.activeElement === el));
    await tag.fill('Mobile204');
    await page.locator('dialog .dialog-footer .primary').tap();
    await page.locator('.post-card .tag-pill').filter({ hasText: 'Mobile204' }).first().waitFor();
    await dock.locator('.mobile-add').tap();
    const url = page.locator('#bookmark-form input[type=url]');
    await url.waitFor();
    assert.ok(await url.evaluate((el) => document.activeElement === el));
    await url.fill('https://sample.example/mobile');
    await page.locator('button[form=bookmark-form]').tap();
    await page.locator('.post-card a[href="https://sample.example/mobile"]').first().waitFor();
    await cards.first().locator('.card-checkbox').tap();
    await page.locator('.batch-bar').waitFor();
    await dock.waitFor({ state: 'hidden' });
    await page.locator('.batch-bar .icon-button').first().tap();
    await dock.waitFor();
    await page.setViewportSize({ width: 850, height: 680 });
    await dock.waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
    console.log('PASS', locale, width, height, 'search, tags, URL save, batch, resize');
    await context.close();
  }
} finally {
  await browser.close();
}
