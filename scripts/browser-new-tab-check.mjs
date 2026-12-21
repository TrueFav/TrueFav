import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { launchFixture } from './extension-fixture.mjs';
const main = resolve(process.env.TRUEFAV_BUILD || 'dist');
const companion = resolve('dist-new-tab');
const local = JSON.parse(await readFile(main + '/manifest.json', 'utf8'));
const other = JSON.parse(await readFile(companion + '/manifest.json', 'utf8'));
assert.ok(!local.chrome_url_overrides);
const release = JSON.parse(await readFile('scripts/new-tab.json', 'utf8'));
assert.equal(other.version, release.version);
assert.equal(other.name, release.name);
assert.equal(other.default_locale, 'ja');
for (const [lang, text] of Object.entries(release.descriptions)) {
  const file = companion + '/_locales/' + lang + '/messages.json';
  assert.equal(JSON.parse(await readFile(file, 'utf8')).summary.message, text);
}
assert.deepEqual(other.chrome_url_overrides, { newtab: 'new-tab.html' });
assert.ok(!other.permissions && !other.host_permissions && !other.content_scripts);
const ctx = await launchFixture('', main, { width: 1160, height: 760 });
try {
  const errors = [];
  ctx.on('weberror', (e) => errors.push(e.error().message));
  await ctx.setOffline(true);
  await ctx.route(/^https?:/, (route) => {
    errors.push('unexpected request');
    return route.abort();
  });
  const worker = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  const library = await ctx.newPage();
  await library.goto(new URL('/index.html', worker.url()).href);
  await library.locator('.empty-state').waitFor();
  const session = await ctx.browser().newBrowserCDPSession();
  const { id } = await session.send('Extensions.loadUnpacked', { path: companion });
  assert.deepEqual(local.externally_connectable.ids, [id]);
  const tab = await ctx.newPage();
  await tab.goto('chrome://newtab/');
  const status = tab.locator('p[role=status]');
  await status.waitFor();
  console.log('NTP', await tab.evaluate(() => location.origin), await status.innerText());
  await status.filter({ hasText: 'オンにします' }).waitFor({ timeout: 3500 });
  const page = 'https://sample.example/forest';
  await library.bringToFront();
  await library.getByRole('button', { name: 'URLを追加', exact: true }).click();
  const form = library.locator('#bookmark-form');
  await form.locator('input[type=url]').fill(page);
  await form.getByLabel('タイトル', { exact: true }).fill('朝の散歩');
  await library.getByRole('dialog').getByRole('button', { name: '保存する', exact: true }).click();
  await form.waitFor({ state: 'detached' });
  const panel = await ctx.newPage();
  await panel.goto(new URL('/side-panel.html', worker.url()).href);
  await panel.locator('.pin-link').click();
  await panel.locator('.pin-link[aria-pressed=true]').waitFor();
  await tab.bringToFront();
  await tab.reload();
  await status.filter({ hasText: 'オンにします' }).waitFor();
  assert.equal(await tab.locator('a').count(), 0);
  await library.bringToFront();
  await library.locator('.settings-button').click();
  await library.locator('#settings-tab-general').click();
  await library.locator('input[name="truefav:new-tab:pins"]').check();
  await library.waitForFunction(
    async () => (await chrome.storage.local.get('truefav:new-tab:pins'))['truefav:new-tab:pins'],
  );
  await library.keyboard.press('Escape');
  await tab.bringToFront();
  await tab.locator('a[href="' + page + '"]').waitFor();
  if (process.env.TRUEFAV_SCREENSHOTS)
    await tab.screenshot({ path: process.env.TRUEFAV_SCREENSHOTS + '/new-tab.png' });
  await tab.locator('input').fill('散歩');
  await tab.locator('button.search').click();
  await library.waitForFunction(() => document.querySelector('input[type=search]')?.value === '散歩');
  await panel.bringToFront();
  await panel.locator('.pin-link').click();
  await panel.locator('.pin-link[aria-pressed=false]').waitFor();
  await tab.bringToFront();
  await status.filter({ hasText: 'ここに表示' }).waitFor();
  assert.equal(await tab.locator('a').count(), 0);
  assert.deepEqual(errors, []);
  console.log('PASS optional new tab, default off, pin and unpin, library search, no web requests');
} finally {
  await ctx.close();
}
