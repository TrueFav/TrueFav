import { launchFixture } from './extension-fixture.mjs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const target = process.env.TRUEFAV_BUILD || 'dist';
const context = await launchFixture('', resolve(target), { width: 1280, height: 850 });
try {
  context.setDefaultTimeout(8000);
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const page = await context.newPage();
  const errors = [];
  // Headless profiles cannot accept interactive optional permission prompts.
  // Assert the exact requested origin and intercept every external response.
  await page.addInitScript(() => {
    if (globalThis.chrome?.permissions) {
      const granted = ({ origins }) => origins?.length === 1 && origins[0] === 'https://x.com/*';
      chrome.permissions.request = async (p) => granted(p);
      chrome.permissions.contains = async (p) => granted(p);
    }
  });
  page.on('pageerror', (e) => errors.push(e.message));
  const requests = [];
  let code = 404;
  await context.route(/^https?:/, (route) => {
    const request = route.request();
    requests.push([request.method(), request.url()]);
    return route.fulfill({ status: code, body: '', headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  const id = new URL(worker.url()).host;
  await page.goto('chrome-extension://' + id + '/index.html');
  await page.locator('.link-nav').waitFor();
  const url = 'https://x.com/fixture/status/1234567890123456789';
  const modal = page.getByRole('dialog');
  await page.getByRole('button', { name: 'URLを追加' }).click();
  await modal.getByLabel('URL', { exact: true }).fill(url);
  await modal.getByRole('button', { name: '保存する' }).click();
  await modal.waitFor({ state: 'hidden' });
  await page.locator('.post-card').first().waitFor();
  await page.locator('.link-nav').click();
  await modal.locator('.link-entry').waitFor();
  assert.equal(requests.filter(([method]) => method === 'HEAD').length, 0);
  assert.equal(await modal.getByRole('checkbox').isChecked(), false);
  await modal.getByRole('button', { name: '表示対象を確認' }).click();
  try {
    await modal.locator('.link-result.broken').waitFor();
  } catch (e) {
    console.log(await modal.innerText(), requests, errors);
    throw e;
  }
  assert.doesNotMatch(await modal.innerText(), /404|410|クエリ/);
  assert.match(await modal.locator('.link-reason').innerText(), /移転/);
  assert.deepEqual(
    requests.filter(([method]) => method === 'HEAD'),
    [['HEAD', url]],
  );
  await page.keyboard.press('Escape');
  await page.reload();
  assert.equal(await page.locator('.link-flag').textContent(), 'リンク切れ候補');
  await page.locator('.link-flag').click();
  await modal.locator('.link-stat.broken').click();
  assert.equal(await modal.locator('.link-entry').count(), 1);
  await modal.locator('.link-stat.all').click();
  code = 403;
  await modal.getByRole('button', { name: '再確認' }).click();
  await modal.locator('.link-result.unknown').waitFor();
  assert.doesNotMatch(await modal.locator('.link-result.unknown').innerText(), /403/);
  assert.match(await modal.locator('.link-reason').innerText(), /ログイン/);
  code = 200;
  await modal.getByRole('button', { name: '再確認' }).click();
  await modal.locator('.link-result.ok').waitFor();
  assert.equal(await modal.locator('.link-reason').count(), 0);
  assert.doesNotMatch(await modal.locator('.link-result.ok').innerText(), / · 200/);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.link-flag').count(), 0);
  assert.equal(await page.locator('.post-card').count(), 1);
  await page.locator('.link-nav').click();
  await modal.locator('.link-scope').selectOption('https://x.com');
  await modal.getByRole('checkbox').check();
  await page.waitForFunction(() => localStorage.getItem('truefav-weekly-links')?.includes('https://x.com'));
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.post-card input[type=checkbox]').first().check();
  await page.locator('.batch-bar button[aria-label=リンク確認]').click();
  assert.equal(await modal.locator('.link-scope').inputValue(), 'picked');
  assert.equal(await modal.evaluate((d) => d.scrollWidth <= d.clientWidth), true);
  if (process.env.TRUEFAV_SCREEN) await page.screenshot({ path: 'test-results/link-mobile.png' });
  await page.setViewportSize({ width: 1280, height: 850 });
  if (process.env.TRUEFAV_SCREEN) await page.screenshot({ path: 'test-results/link-wide.png' });
  page.once('dialog', (d) => d.accept());
  await modal.locator('.link-clear').click();
  await modal.locator('.link-result.pending').waitFor();
  code = 410;
  await page.reload();
  await page.locator('.link-flag').waitFor();
  assert.equal(await page.locator('.link-flag').textContent(), 'リンク切れ候補');
  assert.equal(requests.filter(([method]) => method === 'HEAD').length, 4);
  await page.reload();
  await page.locator('.link-flag').waitFor();
  assert.equal(requests.filter(([method]) => method === 'HEAD').length, 4);
  assert.deepEqual(errors, []);
  console.log('OK', target, 'saved, manual 404, persisted, filter, 403, 200, no deletion');
} finally {
  await context.close();
}
