// Test the generated Web app in an isolated profile. Intercept every request,
// including the fictitious origin. Service worker behavior is tested separately.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';

const browser = await chromium.launch({ headless: true, executablePath: process.env.TRUEFAV_CHROME });
const origin = 'https://truefav.example';
const url = origin + '/index.html';
const errors = [];
try {
  const context = await browser.newContext({
    locale: 'ja-JP',
    serviceWorkers: 'block',
    viewport: { width: 1280, height: 850 },
  });
  await context.route('**/*', (route) => {
    const { origin: host, pathname } = new URL(route.request().url());
    if (host !== origin || !/^\/(?:assets\/|icons\/)?[\w.-]+$/.test(pathname)) return route.abort();
    return route.fulfill({ path: resolve('web-dist', pathname.slice(1)) });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', (error) => errors.push(error.message));
  const openData = async () => {
    await page.locator('.settings-button').click();
    await page.locator('#settings-tab-data').click();
    await page.locator('#automatic-backups').waitFor();
  };
  const card = page.locator('.post-card');
  const memo = '復元確認・한글・繁體中文';
  await page.goto(
    url + '#' + new URLSearchParams({ share: 'https://bookmark.example/post', title: '保存する資料' }),
  );
  await page.locator('#bookmark-form [name=memo]').fill(memo);
  await page.getByRole('dialog').getByRole('button', { name: '保存する', exact: true }).click();
  await card.getByText(memo).waitFor();
  await openData();
  assert.equal(await page.locator('#automatic-backups').isChecked(), false);
  await page.locator('#automatic-backups').check();
  await page.locator('.recovery-point').waitFor();
  assert.equal(await page.locator('.recovery-error').count(), 0);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('.recovery-point').getByText('JSONL').click(),
  ]);
  assert.match(download.suggestedFilename(), /\.jsonl$/);
  assert.equal(await download.failure(), null);
  await page.keyboard.press('Escape');
  await card.getByRole('button', { name: 'このブックマークを削除' }).click();
  await page.locator('dialog .button.danger').click();
  await card.waitFor({ state: 'detached' });
  await page.reload();
  await page.locator('.trash-nav').click();
  await page.locator('.trash-row').getByText('復元', { exact: true }).click();
  await page.locator('.trash-row').waitFor({ state: 'detached' });
  await page.keyboard.press('Escape');
  await card.getByText(memo).waitFor();

  // Only this throwaway context's test database is reset. Recovery history
  // must survive separately, with working user-facing restore controls.
  await page.evaluate(async () => {
    if (location.origin !== 'https://truefav.example') throw Error('Fixture origin required');
    await new Promise((done, fail) => {
      const req = indexedDB.deleteDatabase('truefav');
      req.onsuccess = done;
      req.onerror = req.onblocked = () => fail(Error('Could not reset the test database'));
    });
  });
  await page.reload();
  await page.locator('.empty-state').waitFor();
  await openData();
  const sharing = await page.locator('#transfer-sharing-notice').innerText();
  assert.match(sharing, /同期とAI共有/);
  let approval;
  page.once('dialog', (dialog) => {
    approval = dialog.message();
    return dialog.accept();
  });
  await page.locator('.recovery-point').getByText('復元', { exact: true }).click();
  await card.getByText(memo).waitFor();
  assert.match(approval, /カード1件、記事本文0件/);
  assert.ok(approval.includes(sharing));
  await page.keyboard.press('Escape');
  await page.locator('.settings-button').click();
  await page.locator('#truefav-language').selectOption('en');
  await page.locator('html[lang=en] .post-card').getByText(memo).waitFor();
  assert.match(await page.locator('.trash-nav').textContent(), /Trash/);
  console.log(
    'PASS: opt-in, download, trash, restore, loss of the main database, recovery and language selection.',
  );

  for (const lang of ['ja', 'en', 'ko', 'zh-CN', 'zh-TW']) {
    await page.goto(url + '?demo=1&lang=' + lang);
    await page.locator('.post-card').nth(23).waitFor();
    assert.equal(await page.locator('html').getAttribute('lang'), lang);
    for (const width of [320, 390, 540]) {
      await page.setViewportSize({ width, height: 800 });
      assert.ok(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            [...document.querySelectorAll('.heading-actions button')].every(
              (btn) => btn.scrollWidth <= btn.clientWidth + 1,
            ),
        ),
        'No horizontal overflow in ' + lang + ' at ' + width + 'px',
      );
    }
    await page.locator('.breadcrumbs button').first().click();
    await page.locator('.settings-button').click();
    await page.locator('#settings-tab-data').click();
    assert.equal(await page.locator('#automatic-backups').count(), 0);
  }
  assert.deepEqual(errors, []);
  console.log('PASS: responsive library actions in five languages, 320 / 390 / 540 px.');
} finally {
  await browser.close();
}
