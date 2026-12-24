// 実アカウントを使わず端末内の保存、復帰、メモの更新を確認する。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';
const desktop = { width: 1366, height: 900 };
const phone = { width: 360, height: 780 };
const origin = 'https://truefav.invalid';
const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
async function check(page, url) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(8000);
  await page.goto(url);
  await page.locator('.empty-state').waitFor();
  const home = page.locator('dialog.daily-dialog[open]');
  const sheet = page.locator('dialog.card-detail[open]');
  const today = page.locator('.daily-open');
  const area = home.locator('.daily-entry');
  const tab = async (key) => home.locator('[data-section="' + key + '"]').click();
  const open = async () => {
    const menu = page.getByRole('button', { name: 'メニューを開く', exact: true });
    if (await menu.isVisible()) await menu.click();
    await today.click();
    await area.waitFor();
  };
  const geometry = async () =>
    assert.deepEqual(
      await home.evaluate((node) =>
        [node, ...node.querySelectorAll('.daily-content,.daily-nav,.daily-grid,.daily-home,.daily-check')]
          .filter((n) => n.clientWidth + 1 < n.scrollWidth)
          .map((n) => n.className),
      ),
      [],
    );
  const shot = async (suffix) =>
    page.screenshot({
      path:
        'test-results/daily0240/' +
        new URL(url).protocol.slice(0, -1) +
        '-' +
        page.viewportSize().width +
        '-' +
        suffix +
        '.png',
      animations: 'disabled',
    });
  await open();
  await geometry();
  await area.fill('架空の喫茶店とその周辺を散歩');
  await tab('tasks');
  await tab('journal');
  assert.match(await area.inputValue(), /喫茶店/);
  await home.locator('.daily-primary').click();
  const item = home.locator('.daily-current');
  await item.filter({ hasText: '散歩' }).waitFor();
  await area.fill('- [ ] 文庫本\n- [x] 地図');
  await area.press('Control+Enter');
  await item.filter({ hasText: '地図' }).waitFor();
  assert.match(await item.innerText(), /散歩/);
  assert.equal(await page.locator('.post-grid .note-card').count(), 1);
  await shot('journal');
  await item.click();
  await sheet.locator('.daily-actions summary').click();
  await sheet.locator('.daily-later').click();
  await sheet.locator('.daily-later[aria-pressed=true]').waitFor();
  await sheet.locator('.daily-resume').click();
  await sheet.locator('.daily-resume[aria-pressed=true]').waitFor();
  const date = sheet.locator('.daily-date');
  await date.fill(await date.getAttribute('min'));
  await sheet.locator('.daily-apply').click();
  await sheet.locator('.daily-clear').waitFor();
  assert.equal(await date.inputValue(), await date.getAttribute('min'));
  await shot('actions');
  await sheet.getByRole('button', { name: '閉じる', exact: true }).click();
  await tab('tasks');
  const check = home.locator('.daily-check input');
  await check.waitFor();
  assert.equal(await check.count(), 1);
  await check.click();
  await check.waitFor({ state: 'detached' });
  await tab('journal');
  await item.filter({ hasText: '[x] 文庫本' }).waitFor();
  await page.reload();
  await today.locator('.nav-count').filter({ hasText: '1' }).waitFor({ state: 'attached' });
  await open();
  await tab('resume');
  await home.locator('.daily-done').waitFor();
  await tab('reminders');
  await home.locator('.daily-done').click();
  await home.locator('.daily-done').waitFor({ state: 'detached' });
  await tab('later');
  await home.locator('.daily-done').click();
  await home.locator('.daily-done').waitFor({ state: 'detached' });
  await tab('calendar');
  await home.locator('.daily-day[aria-current=date]').waitFor();
  await home.locator('.daily-calendar .daily-card').waitFor();
  await geometry();
  await shot('calendar');
  await tab('week');
  await home.locator('.daily-ask summary').click();
  const draft = await home.locator('.daily-ask textarea').inputValue();
  assert.ok(draft.includes('7') && !draft.includes('散歩'));
  await tab('trends');
  await tab('discover');
  await geometry();
  await tab('journal');
  await area.fill('下書き');
  page.once('dialog', (d) => d.dismiss());
  await page.keyboard.press('Escape');
  assert.equal(await area.inputValue(), '下書き');
  await area.clear();
  await page.keyboard.press('Escape');
  await home.waitFor({ state: 'detached' });
  assert.equal(await page.locator('.post-grid .note-card').count(), 1);
  assert.deepEqual(errors, []);
  console.log('PASS daily', new URL(url).protocol, page.viewportSize().width);
}

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME || undefined,
  headless: true,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  for (const viewport of [desktop, phone]) {
    const page = await browser.newPage({
      locale: 'ja-JP',
      viewport,
      colorScheme: viewport === phone ? 'dark' : 'light',
      hasTouch: viewport === phone,
      isMobile: viewport === phone,
      offline: true,
      serviceWorkers: 'block',
    });
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.slice(1) || 'index.html';
      if (url.origin !== origin || !/^(?:(?:assets|icons)\/)?[\w-][\w.-]*$/.test(path)) return route.abort();
      return route.fulfill({ path: resolve(root, path) });
    });
    await check(page, origin);
    await page.close();
  }
} finally {
  await browser.close();
}

const extension = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), desktop);
try {
  await extension.route(/^https?:/, (route) => route.abort());
  const worker = extension.serviceWorkers()[0] ?? (await extension.waitForEvent('serviceworker'));
  await check(await extension.newPage(), new URL('/index.html', worker.url()).href);
} finally {
  await extension.close();
}
