// オフラインの使い捨て環境だけで実行する。通常のChromeや実際のクラウドには接続しない。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { launchFixture } from './extension-fixture.mjs';

const root = resolve(process.argv[2] || process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const extension = process.argv[3] || process.env.TRUEFAV_BUILD;
const origin = 'https://transfer.invalid';
const desktop = { width: 1366, height: 900 };
const password = 'OnlyForFixture182795';

async function check(context, url) {
  const errors = [];
  context.on('weberror', (error) => errors.push(error.error().message));
  await context.route(/^https?:/, (route) => {
    const target = new URL(route.request().url());
    if (target.origin === origin && /^\/(?:assets\/|icons\/)?[\w.-]+$/.test(target.pathname))
      return route.fulfill({ path: resolve(root, target.pathname.slice(1)) });
    errors.push('Unexpected request');
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const menu = page.locator('.topbar .profile-menu');
  const entry = page.locator('.profile-entry[data-name="旅先"] .profile-open');
  const modal = page.locator('.profile-transfer');
  const choose = modal.locator('select[name=destination]');
  const submit = modal.locator('button[type=submit]');
  const pass = modal.locator('input[name=destinationPassword]');
  const result = modal.locator('.profile-transfer-result');
  const cards = page.locator('.post-grid .note-card');
  async function add(text) {
    await page.locator('.heading-actions .add-note').click();
    await page.locator('#note-form textarea[name=memo]').fill(text);
    await page.locator('button[form=note-form][type=submit]').click();
    await cards.filter({ hasText: text }).waitFor();
  }
  async function start(target) {
    await page.locator('.select-all').click();
    await page.locator('.profile-transfer-open').click();
    assert.equal(await submit.isDisabled(), true);
    await choose.selectOption(target);
    assert.ok(
      await page.evaluate(() => {
        const bar = document.querySelector('.batch-bar').getBoundingClientRect();
        return (
          bar.left >= 0 &&
          bar.right <= innerWidth &&
          [...document.querySelectorAll('.profile-transfer, .profile-transfer .dialog-body')].every(
            (el) => el.scrollWidth <= el.clientWidth + 1,
          )
        );
      }),
    );
  }
  async function finish(pattern) {
    await submit.click();
    await result.waitFor();
    assert.match(await result.innerText(), pattern);
    await modal.locator('.dialog-footer button').click();
  }

  await page.goto(url);
  await page.locator('.empty-state').waitFor();
  const later = page.locator('#social-start-later');
  if (await later.isVisible()) await later.click();
  await add('図書館の開館時間');
  await add('次の旅の予定');
  await menu.click();
  const create = page.locator('.profile-create');
  await create.locator('[name=profileName]').fill('旅先');
  await create.locator('[name=lock]').check();
  await create.locator('[name=password]').fill(password);
  await create.locator('[name=confirm]').fill(password);
  await create.locator('button[type=submit]').click();
  await entry.waitFor();
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 320, height: 800 });
  await start({ index: 1 });
  const preview = modal.locator('.profile-transfer-preview');
  await preview.locator('summary').click();
  await preview.locator('li').nth(1).waitFor();
  assert.match(await preview.innerText(), /図書館の開館時間/);
  await preview.locator('summary').click();
  await modal.locator('[value=move]').check();
  await pass.fill('wrong');
  await submit.click();
  await modal
    .locator('[role=alert]')
    .filter({ hasText: /ロック/ })
    .waitFor();
  assert.equal(await pass.inputValue(), '');
  assert.equal(await cards.count(), 2);
  await pass.fill(password);
  await finish(/2件を移動/);
  await page.locator('.empty-state').waitFor();

  await menu.click();
  await entry.click();
  await page.locator('.profile-unlock [name=password]').fill(password);
  await page.locator('.profile-unlock button[type=submit]').click();
  await cards.nth(1).waitFor();
  await page.setViewportSize(desktop);
  await add('街の風景');
  await start('main');
  assert.equal(await submit.isDisabled(), true);
  await modal.locator('input[type=checkbox]:visible').check();
  // 元の2件はメインのゴミ箱にある。上書きや復活をせず、新しいメモだけをコピー。
  await finish(/1件をコピー/);
  assert.equal(await cards.count(), 3);
  await page.locator('.topbar .profile-exit').click();
  await page.locator('.topbar .profile-exit').waitFor({ state: 'detached' });
  await cards.filter({ hasText: '街の風景' }).waitFor();
  assert.equal(await cards.count(), 1);
  assert.deepEqual(errors, []);
  console.log(
    'PASS',
    new URL(url).protocol,
    '320px, protected move, wrong password, duplicate/trash, copy to main',
  );
}

const browser = await chromium.launch({
  executablePath: process.env.TRUEFAV_CHROME,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  await check(
    await browser.newContext({ viewport: desktop, locale: 'ja-JP', offline: true, serviceWorkers: 'block' }),
    origin + '/index.html',
  );
} finally {
  await browser.close();
}
if (extension) {
  const context = await launchFixture('', resolve(extension), desktop);
  try {
    await context.setOffline(true);
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await check(context, new URL('/index.html', worker.url()).href);
  } finally {
    await context.close();
  }
}
