// 手を離した場所だけで、入力途中のダイアログが閉じないことを実際のポインター操作で確認する。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const desktop = { width: 1366, height: 900 };
const phone = { width: 390, height: 844 };
const origin = 'https://truefav.invalid';
const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');

async function check(page, url, touch) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(8000);
  await page.goto(url);
  const add = page.locator('.empty-state').getByRole('button', { name: 'URLを貼り付ける' });
  const box = page.locator('dialog[open]').filter({ has: page.locator('#bookmark-form') });
  const input = box.locator('input[type=url]');
  const memo = box.locator('textarea[name=memo]');
  const draft = 'https://library.example/draft';
  const note = '後で読みたい';
  await add.click();
  await input.fill(draft);
  await memo.fill(note);
  await box.evaluate((node) => {
    node.scrollTop = 0;
  });
  const bounds = await box.boundingBox();
  const field = await input.boundingBox();
  const outside = { x: Math.floor(bounds.x / 2), y: field.y + field.height / 2 };
  const inside = { x: bounds.x + 7, y: bounds.y + 40 };
  assert.ok(outside.x > 0 && outside.x < bounds.x);
  async function drag(start, end) {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 10 });
    await page.mouse.up();
    assert.ok(await box.isVisible(), 'ドラッグで「URLを追加」が閉じました');
    assert.equal(await input.inputValue(), draft);
    assert.equal(await memo.inputValue(), note);
  }
  await drag({ x: field.x + field.width / 2, y: outside.y }, outside);
  await drag(inside, outside);
  await drag(outside, inside);
  await page.mouse.click(inside.x, inside.y);
  assert.ok(await box.isVisible());
  await page.mouse.click(outside.x, outside.y);
  await box.waitFor({ state: 'detached' });
  await add.click();
  await box.waitFor();
  await page.keyboard.press('Escape');
  await box.waitFor({ state: 'detached' });
  await add.click();
  await box.getByRole('button', { name: '閉じる', exact: true }).click();
  await box.waitFor({ state: 'detached' });
  if (touch) {
    await add.click();
    await box.waitFor();
    await page.touchscreen.tap(outside.x, outside.y);
    await box.waitFor({ state: 'detached' });
  }
  assert.deepEqual(errors, []);
  console.log(
    'PASS',
    new URL(url).protocol,
    page.viewportSize().width,
    'drag preserved URL and note, backdrop, Escape and close button',
  );
}

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME || undefined,
  headless: true,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  for (const viewport of [desktop, phone]) {
    const touch = viewport === phone;
    const page = await browser.newPage({
      locale: 'ja-JP',
      viewport,
      hasTouch: touch,
      isMobile: touch,
      offline: true,
      serviceWorkers: 'block',
    });
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      const file = url.pathname.slice(1) || 'index.html';
      if (url.origin !== origin || !/^(?:(?:assets|icons)\/)?[\w-][\w.-]*$/.test(file)) return route.abort();
      return route.fulfill({ path: resolve(root, file) });
    });
    await check(page, origin, touch);
    await page.close();
  }
} finally {
  await browser.close();
}

const extension = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), desktop);
try {
  await extension.route(/^https?:/, (route) => route.abort());
  const worker = extension.serviceWorkers()[0] ?? (await extension.waitForEvent('serviceworker'));
  await check(await extension.newPage(), new URL('/index.html', worker.url()).href, false);
} finally {
  await extension.close();
}
