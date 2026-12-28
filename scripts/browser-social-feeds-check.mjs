// 実アカウントを使わず、Web・Chromeの同じ設定画面で保存と切断を試す。
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { launchFixture } from './extension-fixture.mjs';
const origin = 'https://test-feed.invalid';
const web = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const html = (await readFile(resolve(web, 'index.html'), 'utf8')).replace(/<link rel="manifest"[^>]*>/, '');
const context = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), {
  width: 1240,
  height: 840,
});
const errors = [];
let calls = 0;
const sample = (id) => ({
  id: String(id),
  visibility: 'public',
  account: { acct: 'garden' },
  content: '<p>花壇 ' + id + '</p>',
});
try {
  await context.route(/^https?:/, (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin) {
      if (url.pathname === '/index.html') return route.fulfill({ contentType: 'text/html', body: html });
      if (/^\/(assets|icons)\/[\w-]+\.(js|css|png)$/.test(url.pathname))
        return route.fulfill({ path: resolve(web, url.pathname.slice(1)) });
    }
    if (url.origin === 'https://mastodon.social' && url.pathname === '/api/v1/favourites') {
      const headers = {
        'access-control-allow-origin': origin,
        'access-control-allow-headers': 'Authorization',
      };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      assert.equal(req.headers().authorization, 'Bearer fake-token');
      assert.equal(req.headers().cookie, undefined);
      assert.ok(!req.url().includes('fake-token'));
      calls++;
      return route.fulfill({ headers, json: (calls === 1 ? [25, 23] : [28, 25, 23]).map(sample) });
    }
    return route.abort();
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  for (const url of [origin + '/index.html', new URL('/index.html', worker.url()).href]) {
    const browser = url.startsWith(origin);
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(7000);
    await page.goto(url);
    await page.locator('.settings-button').click();
    await page.locator('#settings-tab-social').click();
    const panel = page.locator('#settings-panel details.social-feeds');
    await panel.locator(':scope > summary').click();
    const site = panel.locator('select:visible').first();
    const status = panel.locator('[role=status]');
    const result = panel.locator('.feed-results');
    assert.equal(calls, browser ? 0 : 2);
    if (browser) {
      await site.selectOption('mastodon');
      await panel.locator('[type=password]').fill('fake-token');
      await panel.locator('.feed-primary:visible').click();
      await result.waitFor();
      assert.equal(await result.locator('.feed-row').count(), 2);
      await result.locator('input').last().check();
      await panel.locator('.feed-primary:visible').click();
      await status.getByText('追加件数 1').waitFor();
      await panel.locator('.feed-row').last().locator('input').check();
      await panel.getByText('この端末で新着を自動保存', { exact: true }).click();
      await panel.getByText('今すぐ確認', { exact: true }).click();
      await panel.locator('.feed-watch').getByText('追加件数 1').waitFor();
      await panel.getByText('自動保存を解除', { exact: true }).click();
      await panel.locator('.feed-watch').waitFor({ state: 'detached' });
      assert.equal(calls, 2);
    }
    await site.selectOption('youtube');
    const csvForm = panel.locator('fieldset > div.feed-fields:has(input[type=file])');
    assert.equal(await csvForm.locator('select').count(), 1);
    assert.equal(await csvForm.locator('button, input:not([type=file])').count(), 0);
    assert.match(await csvForm.innerText(), /Google Takeout/);
    await panel.locator('input[type=file]').setInputFiles({
      name: 'videos.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Video ID,Playlist Video Creation Timestamp\nabcdefghijk,2026-01-01T10:00:00Z'),
    });
    await result.locator('input').check();
    await panel.locator('.feed-primary:visible').click();
    await status.getByText('追加件数 1').waitFor();
    await page.reload();
    await page.locator('.post-card').first().waitFor();
    assert.equal(await page.locator('.post-card').count(), browser ? 3 : 1);
    if (browser) assert.doesNotMatch(await page.locator('.post-grid').innerText(), /花壇 25/);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      browser
        ? 'Web: selection, automatic delta, disconnect, CSV and reload passed'
        : 'Extension: offline CSV and reload passed',
    );
  }
} finally {
  await context.close();
}
