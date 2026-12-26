// 架空のメモと記事だけを使う。共有先や元ページへの通信を禁止し、一覧とエディタ両方からの復帰を検査する。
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
  page.setDefaultTimeout(5500);

  await page.goto(url);
  const active = page.locator('dialog[open]');
  const empty = page.locator('.empty-state');
  const close = async () => {
    await page.keyboard.press('Escape');
    await active.waitFor({ state: 'detached' });
  };
  const save = () => active.getByRole('button', { name: '保存する', exact: true }).click();
  const memo = active.locator('textarea[name=memo]');
  const notes = page.locator('.post-grid .note-card');
  const undo = page.locator('.toast-action');
  async function openTransfer() {
    const restore = empty.locator('.empty-restore');
    if (!(await restore.evaluate((node) => node.open))) await restore.locator('summary').click();
    await restore.locator('.guide-transfer').click();
  }
  await openTransfer();
  await active.locator('.transfer-guide').waitFor();
  assert.equal(await active.locator('.transfer-guide ol').count(), 2);
  assert.equal(await active.evaluate((e) => e.scrollWidth > e.clientWidth + 1), false);
  await active.locator('.device-check .care-report').filter({ hasText: '下書き' }).waitFor();
  await active.locator('.transfer-guide .care-step button').last().click();
  await active.locator('.backup-heading').waitFor();
  const filter = active.locator('.settings-find input');
  await filter.fill('書きかけ');
  await active.locator('.settings-match').filter({ hasText: '下書き' }).first().waitFor();
  await filter.fill('引っ越し');
  await active.locator('.settings-match').filter({ hasText: 'この端末に残るデータを確認' }).first().waitFor();
  await filter.fill('');
  await active.locator('.settings-jumps .open-drafts').click();
  await active.locator('.local-drafts strong').filter({ hasText: '0 / 20' }).waitFor();
  await close();
  await openTransfer();
  await active.locator('.transfer-guide .care-step button').last().click();
  await active.locator('#settings-tab-general').click();
  await active.locator('.guide-connections').click();
  await active.locator('.connections-guide').waitFor();
  assert.equal(await active.evaluate((e) => e.scrollWidth > e.clientWidth + 1), false);
  await close();
  await empty.locator('.first-note').click();
  await memo.fill('取り消す一時メモ');
  await save();
  await undo.click();
  await empty.waitFor();
  assert.equal(await notes.count(), 0);
  await empty.getByRole('button', { name: 'URLを貼り付ける' }).click();
  await active.locator('input[type=url]').fill('https://truefav.invalid/articles/test');
  await memo.fill('記事');
  await save();
  await page.locator('.post-grid .bookmark-card').first().waitFor();
  await page.locator('.heading-actions .add-note').click();
  await active.locator('input[name=title]').fill('Ｌａｔｔｅを注文');
  await memo.fill('訪問予定 ');
  await active.locator('[data-navigation=link]').click();
  const picker = active.locator('.markdown-link-picker');
  await picker.locator('input').fill('truefav.invalid');
  await picker.locator('button').first().click();
  assert.match(await memo.inputValue(), /truefav-card:/);
  await save();
  await notes.waitFor();
  const checks = page.locator('.post-grid .card-checkbox input');
  assert.equal(await checks.count(), 2);
  for (const input of await checks.all()) await input.evaluate((e) => e.click());
  const pin = page.locator('.batch-bar .selection-pins');
  await pin.waitFor();
  assert.equal(
    await pin.evaluate((n) => {
      const b = n.getBoundingClientRect();
      return b.left >= 0 && b.right <= innerWidth + 1;
    }),
    true,
  );
  await pin.click();
  await page.waitForFunction(
    () => document.querySelectorAll('.post-grid .card-pin[aria-pressed=true]').length === 2,
  );
  await page.reload();
  await notes.waitFor();
  assert.equal(await page.locator('.post-grid .card-pin[aria-pressed=true]').count(), 2);
  const search = page.locator('input[type=search]').first();
  await search.fill('latte');
  await notes.locator('.page-title mark').waitFor();
  await notes.locator('.search-reasons').filter({ hasText: 'タイトルに一致' }).waitFor();
  assert.equal(await notes.locator('.page-title mark').textContent(), 'Ｌａｔｔｅ');
  assert.deepEqual(errors, []);
  console.log(
    'PASS transfer, connections, save undo, cross-card links, selection pins, title search',
    new URL(url).protocol,
    page.viewportSize().width,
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
