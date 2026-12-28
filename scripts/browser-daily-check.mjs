// 実アカウントを使わず端末内の保存、復帰、メモの更新を確認する。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { checkDiscovery } from './discovery-fixture.mjs';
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
  const board = page.locator('.board-open');
  if (page.viewportSize().width > 600) {
    const header = page.locator('.topbar');
    const toggle = page.locator('.library-sidebar-toggle');
    const centered = async () => {
      const bar = await header.boundingBox();
      const box = await page.locator('.daily-launchers').boundingBox();
      assert.ok(
        box && Math.abs(box.x + box.width / 2 - bar.x - bar.width / 2) < 1,
        'Daily note and board centered over the library',
      );
      assert.equal(await header.locator('.daily-open').count(), 1);
      assert.equal(await header.locator('.board-open').count(), 1);
    };
    await centered();
    await page.setViewportSize({ width: 601, height: 780 });
    await centered();
    assert.ok(
      await page
        .locator('.topbar')
        .evaluate((node) =>
          Array.from(node.querySelectorAll('.topbar-utilities > *')).every(
            (child) => child.getBoundingClientRect().bottom <= node.getBoundingClientRect().bottom + 1,
          ),
        ),
    );
    await page.setViewportSize(desktop);
    await toggle.click();
    await centered();
    await today.click();
    await home.waitFor();
    await page.keyboard.press('Escape');
    await home.waitFor({ state: 'hidden' });
    await toggle.click();
    await page.setViewportSize(phone);
    await page.locator('.sidebar .daily-open').waitFor({ state: 'attached' });
    await page.setViewportSize(desktop);
    await header.locator('.daily-open').waitFor();
    await centered();
  }
  const area = home.locator('.daily-entry');
  const tab = async (key) => {
    if (await area.isVisible()) await home.locator('.daily-switch[data-section=board]').click();
    await home.locator('[data-section="' + key + '"]:visible').click();
  };
  const open = async (trigger = today) => {
    const menu = page.getByRole('button', { name: 'メニューを開く', exact: true });
    if (await menu.isVisible()) await menu.click();
    await trigger.click();
    await (trigger === today ? area : home.locator('.daily-overview')).waitFor();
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
  assert.equal(await home.locator('h2').innerText(), '今日のメモ');
  assert.equal(await home.locator('.daily-nav').isVisible(), false);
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
  assert.equal(await page.locator('.post-grid .note-card').count(), 0);
  await shot('journal');
  await item.click();
  await sheet.locator('.detail-tags .journal-tag').filter({ hasText: '#今日のメモ' }).waitFor();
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
  await board.locator('.nav-count').filter({ hasText: '1' }).waitFor({ state: 'attached' });
  // 通知箱はWebと拡張で同じ再表示・あとで見るを使う。既読ではカードの設定を解除しない。
  const bell = page.locator('#notifications-open');
  const inbox = page.locator('.notification-sheet[open]');
  await bell.locator('.notification-count').filter({ hasText: /^1$/ }).waitFor();
  await bell.click();
  await inbox.locator('.notification-card.unread').waitFor();
  assert.equal(await inbox.locator('#notifications-later .notification-meta').textContent(), '1');
  assert.ok(await inbox.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await shot('notifications');
  await inbox.locator('#notifications-read').click();
  await inbox.locator('.notification-card.unread').waitFor({ state: 'detached' });
  await inbox.locator('.notification-card').click();
  await sheet.waitFor();
  await sheet.getByRole('button', { name: '閉じる', exact: true }).click();
  await inbox.locator('#notifications-later').click();
  await home.locator('.daily-done').waitFor();
  await page.keyboard.press('Escape');
  await home.waitFor({ state: 'detached' });
  await page.reload();
  await bell.click();
  await inbox.locator('.notification-card').waitFor();
  assert.equal(await inbox.locator('.notification-card.unread').count(), 0);
  await page.keyboard.press('Escape');
  await inbox.waitFor({ state: 'detached' });
  await open(board);
  assert.equal(await home.locator('h2').innerText(), 'ボード');
  assert.equal(await home.locator('.daily-overview button:visible').count(), 7);
  for (const key of ['reminders', 'later', 'resume', 'tasks']) {
    const value = home.locator('.daily-overview [data-section="' + key + '"] .daily-total');
    assert.equal(await value.innerText(), key === 'tasks' ? '0' : '1');
  }
  await geometry();
  await shot('board');
  await tab('resume');
  await home.locator('.daily-done').waitFor();
  assert.equal(await home.locator('.daily-content .daily-card').count(), 1);
  await tab('board');
  await home.locator('.daily-overview').waitFor();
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
  await home.locator('.daily-review-switch button[value=tags]').click();
  assert.equal(await home.locator('.daily-ask textarea').inputValue(), draft);
  await geometry();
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
  const journal = page.locator('.filter-row .journal-filter');
  const note = page.locator('.post-grid .note-card');
  const search = page.locator('.search-wrap input');
  const tag = page.locator('.sidebar .journal-tag');
  assert.equal(await journal.inputValue(), '');
  assert.equal(await note.count(), 0);
  assert.match(await tag.textContent(), /#今日のメモ/);
  await search.fill('喫茶店');
  assert.equal(await note.count(), 0);
  await page.locator('.include-journals').click();
  await note.locator('.journal-tag').waitFor();
  assert.equal(await journal.inputValue(), 'include');
  assert.equal(await search.inputValue(), '喫茶店');
  await note.locator('.journal-tag').click();
  assert.equal(await journal.inputValue(), 'only');
  assert.equal(await note.count(), 1);
  await search.clear();
  await shot('journal-filter');
  await journal.selectOption('');
  await note.waitFor({ state: 'detached' });
  if (page.viewportSize().width > 600) {
    await tag.click();
    assert.equal(await journal.inputValue(), 'only');
    await note.waitFor();
    await tag.click();
    await note.waitFor({ state: 'detached' });
  }
  await checkDiscovery(page, open);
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
