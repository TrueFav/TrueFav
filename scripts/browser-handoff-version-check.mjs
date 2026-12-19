// 第1引数に0.19.3のweb-dist、第2引数に同版のストア用公開鍵を含む拡張ビルドを指定する。
// 新旧の組み合わせを一時プロファイルで試す。送信先は手元のビルドに限定する。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

const [previousWeb, previousExtension] = process.argv.slice(2);
if (!previousWeb || !previousExtension)
  throw Error('0.19.3のWeb版とストア用拡張版のパスを指定してください。');
const currentWeb = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const currentExtension = resolve(process.env.TRUEFAV_BUILD || 'dist');
const site = 'https://truefav.github.io';
const id = 'fccbmenenimjnpoimmbdpjmdbelmikeo';
const memo = '引き継ぎ試験のメモ';
const note = (page) => page.locator('.post-grid .note-card').filter({ hasText: memo });

async function check(oldWeb) {
  const extension = oldWeb ? currentExtension : resolve(previousExtension);
  const manifest = JSON.parse(await readFile(resolve(extension, 'manifest.json'), 'utf8'));
  if (!oldWeb) assert.equal(manifest.version, '0.19.3');
  let root = oldWeb ? resolve(previousWeb) : currentWeb;
  const context = await launchFixture('', extension, { width: 1280, height: 900 });
  try {
    const errors = [];
    await context.setOffline(true);
    context.on('weberror', (error) => errors.push(error.error().message));
    await context.route(/^https?:/, async (route) => {
      const request = route.request();
      const { origin, pathname } = new URL(request.url());
      if (origin === site && request.method() === 'GET') {
        if (pathname === '/' || pathname === '/index.html') {
          const html = (await readFile(resolve(root, 'index.html'), 'utf8')).replace(
            /<link rel="manifest"[^>]*>/,
            '',
          );
          return route.fulfill({ contentType: 'text/html', body: html });
        }
        if (pathname === '/handoff.html')
          return route.fulfill({ contentType: 'text/html', path: resolve(root, 'handoff.html') });
        if (/^\/(?:assets|icons)\/[\w-]+\.(?:js|css|png)$/.test(pathname))
          return route.fulfill({ path: resolve(root, pathname.slice(1)) });
      }
      errors.push('想定外の通信 ' + request.method() + ' ' + origin);
      return route.abort();
    });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    assert.equal(new URL(worker.url()).host, id);
    const web = await context.newPage();
    await web.goto(site + '/');
    await web.locator('#launcher-web').click();
    await web.locator('.heading-actions .add-note').click();
    await web.locator('#note-form textarea[name=memo]').fill(memo);
    await web.locator('dialog[open]').getByRole('button', { name: '保存する', exact: true }).click();
    await note(web).waitFor();
    const ext = await context.newPage();
    await ext.goto(new URL('index.html', worker.url()).href);
    const popup = async (selector) =>
      (await Promise.all([ext.waitForEvent('popup'), ext.locator(selector).click()]))[0];
    const transfer = await popup('.empty-state #handoff-open');
    await transfer.locator('#handoff-copy').waitFor();
    if (!oldWeb)
      assert.match(await transfer.locator('#handoff-update-extension').innerText(), /Chrome拡張版.*0\.19\.4/);
    assert.equal(await transfer.locator('#cleanup-check, #cleanup-confirm').count(), 0);
    await Promise.all([transfer.waitForEvent('close'), transfer.locator('#handoff-copy').click()]);
    await ext.locator('#handoff-confirm').click();
    await note(ext).waitFor();
    await note(web).waitFor();
    if (oldWeb) {
      await ext.locator('.settings-button').click();
      await ext.locator('#settings-tab-storage').click();
      await ext.locator('#handoff-release').click();
      assert.match(await ext.locator('#handoff-update-web').innerText(), /Web版.*0\.19\.4/);
      assert.equal(await ext.locator('#handoff-confirm').count(), 0);
      await note(web).waitFor();
      await web.close();
      // 案内を受けた後、Web版だけを更新して再試行。削除の確定はしない。
      root = currentWeb;
      const retry = await popup('#handoff-release-retry');
      await retry.locator('#cleanup-check').click();
      await retry.locator('#cleanup-confirm').waitFor();
      await Promise.all([retry.waitForEvent('close'), retry.locator('#cleanup-cancel').click()]);
      const refreshed = await context.newPage();
      await refreshed.goto(site + '/');
      await note(refreshed).waitFor();
      await note(ext).waitFor();
    }
    assert.deepEqual(errors, []);
    console.log(
      oldWeb
        ? 'PASS: previous web app, safe update prompt and retry.'
        : 'PASS: previous extension, update prompt and normal transfer.',
    );
  } finally {
    await context.close();
  }
}
await check(true);
await check(false);
