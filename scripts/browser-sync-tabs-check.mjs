import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

// 空のブラウザで実際のタブ間通知と引き継ぎを試す。接続操作や認証は行わない。
const origin = 'https://truefav.test';
const desktop = { width: 1366, height: 900 };
const phone = { width: 390, height: 844 };
const local = 'この端末に保存';
const errors = [];

const browser = await chromium.launch({
  headless: true,
  ...(process.env.TRUEFAV_CHROME
    ? { executablePath: process.env.TRUEFAV_CHROME }
    : { channel: process.platform === 'win32' ? 'chrome' : 'chromium' }),
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});

try {
  const context = await browser.newContext({
    locale: 'ja-JP',
    offline: true,
    serviceWorkers: 'block',
    viewport: desktop,
  });
  context.setDefaultTimeout(8000);
  context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));

  // 通信はすべてここで止め、配信用ファイルだけをディスクから返す。
  await context.route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin || request.method() !== 'GET') return route.abort();
    if (!/^\/(?:assets\/|icons\/)?[\w-]+\.(?:html|js|css|webmanifest|png|svg|mp4)$/.test(url.pathname))
      return route.abort();
    return route.fulfill({ path: resolve('web-dist', url.pathname.slice(1)) });
  });

  async function open(viewport, demo = false) {
    const page = await context.newPage();
    await page.setViewportSize(viewport);
    await page.goto(origin + '/index.html' + (demo ? '?demo=1' : ''));
    await page
      .locator(demo ? '.post-card' : '.empty-state')
      .first()
      .waitFor();
    return page;
  }

  async function checkNotice(page) {
    const notice = page.locator('button.sync-tab-notice');
    await notice.filter({ hasText: '先に開いたTrueFav' }).waitFor();
    await page.locator('.sync-pill').filter({ hasText: local }).waitFor();
    assert.equal(await page.locator('.sync-pill').innerText(), local);
    assert.match(await notice.innerText(), /ほかのTrueFav.*閉じ/);
    const fits = await notice.evaluate((button) => {
      const { left, right } = button.getBoundingClientRect();
      return left >= 0 && right <= innerWidth + 1 && button.scrollWidth <= button.clientWidth + 1;
    });
    assert.ok(fits, page.viewportSize().width + 'pxでタブの案内がはみ出しています');

    await notice.click();
    const status = page.locator('dialog .connection-status');
    await status.waitFor();
    assert.match(await status.innerText(), /先に開いたTrueFav/);
    assert.match(await status.innerText(), /ほかのTrueFav.*閉じ/);

    // Google用IDを設定していないビルドでも、同じ接続ボタンの状態を検査する。
    await page.locator('#provider-tab-remotestorage').click();
    assert.ok(await page.locator('#provider-panel button[type=submit]').isDisabled());
  }

  async function checkOwner(page) {
    // 設定を開いたまま、再読込や手動更新をせずに接続操作が可能になることを確認する。
    await page.locator('#provider-panel button[type=submit]:enabled').waitFor();
    assert.match(await page.locator('.connection-status').innerText(), /この端末だけに保存/);
    assert.doesNotMatch(await page.locator('.connection-status').innerText(), /先に開いた|ほかのTrueFav/);
    await page.keyboard.press('Escape');
    await page.locator('dialog').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.sync-pill').innerText(), local);
    assert.ok(await page.locator('.sync-tab-notice').isHidden());
  }

  const first = await open(desktop);
  await first.locator('.sync-pill').click();
  await first.locator('#provider-tab-remotestorage').click();
  await checkOwner(first);

  const second = await open(phone);
  await checkNotice(second);
  assert.ok(await first.locator('.sync-tab-notice').isHidden());

  // デモは同じブラウザで開いても順番待ちに加わらない。
  const demo = await open(desktop, true);
  assert.equal(await demo.locator('.sync-pill').innerText(), 'デモライブラリ');
  assert.ok(await demo.locator('.sync-tab-notice').isHidden());
  await first.close();
  await checkOwner(second);
  assert.ok(await demo.locator('.sync-tab-notice').isHidden());

  const third = await open(desktop);
  await checkNotice(third);
  await second.close();
  await checkOwner(third);
  assert.deepEqual(errors, []);
  console.log('OK 同期のタブ案内と自動引き継ぎ、PC幅・スマホ幅、未接続時とデモの表示');
} finally {
  await browser.close();
}
