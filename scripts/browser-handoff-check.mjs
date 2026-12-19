// ストア版と同じ公開鍵の拡張を一時プロファイルに読み込み、Web版も手元のビルドだけを使う。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

const site = 'https://truefav.github.io';
const legacy = process.argv[2] === 'legacy';
const stress = process.argv[2] === 'stress';
const handoff = site + '/handoff.html';
const id = 'fccbmenenimjnpoimmbdpjmdbelmikeo';
const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
// オフラインキャッシュでテスト用の配信処理を迂回させない。
const html = (await readFile(resolve(root, 'index.html'), 'utf8')).replace(/<link rel="manifest"[^>]*>/, '');
const context = await launchFixture('', resolve(process.env.TRUEFAV_BUILD || 'dist'), {
  width: 1366,
  height: 900,
});
const errors = [];
const first = '湖畔で夕日を撮る';
const second = '桟橋から対岸を眺める';
const edited = '拡張版で書き直した予定';
const extra = '帰りに喫茶店へ寄る';
const cards = (page) => page.locator('.post-grid .note-card');
const card = (page, text) => cards(page).filter({ hasText: text });

async function saveNote(page, text, previous) {
  if (previous) await card(page, previous).getByRole('button', { name: 'メモを編集', exact: true }).click();
  else await page.locator('.heading-actions .add-note').click();
  await page.locator('#note-form textarea[name=memo]').fill(text);
  await page.locator('dialog[open]').getByRole('button', { name: '保存する', exact: true }).click();
  await page.locator('#note-form').waitFor({ state: 'detached' });
  await card(page, text).waitFor();
}

// 一覧の描画を待たずに、承認前の書き込みや認証情報の混入も検出する。
async function snapshot(page, seedDrive = false) {
  return page.evaluate(async (seed) => {
    const read = (request) =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const db = await read(indexedDB.open('truefav'));
    try {
      const key = 'truefav:sync-credentials';
      if (seed) {
        const tx = db.transaction('meta', 'readwrite');
        tx.objectStore('meta').put(
          {
            provider: 'googledrive',
            clientId: 'handoff.apps.googleusercontent.com',
            address: 'fixture@example.invalid',
            accountId: 'fixture-owner',
            token: 'fixture-only',
            expiresAt: Date.now() - 60000,
          },
          key,
        );
        await new Promise((resolve, reject) => {
          tx.oncomplete = resolve;
          tx.onabort = () => reject(tx.error);
        });
      }
      const tx = db.transaction(['posts', 'meta']);
      const [posts, credentials] = await Promise.all([
        read(tx.objectStore('posts').getAll()),
        read(tx.objectStore('meta').get(key)),
      ]);
      return { posts, connected: !!credentials };
    } finally {
      db.close();
    }
  }, seedDrive);
}

try {
  await context.setOffline(true);
  context.on('page', (tab) => tab.on('pageerror', (error) => errors.push(error.message)));
  await context.route(/^https?:/, (route) => {
    const req = route.request();
    const { origin, pathname } = new URL(req.url());
    if (origin === site && req.method() === 'GET') {
      if (pathname === '/' || pathname === '/index.html')
        return route.fulfill({ contentType: 'text/html', body: html });
      if (req.url() === handoff)
        return route.fulfill({ contentType: 'text/html', path: resolve(root, 'handoff.html') });
      if (/^\/(?:assets|icons)\/[\w-]+\.(?:js|css|png)$/.test(pathname))
        return route.fulfill({ path: resolve(root, pathname.slice(1)) });
    }
    errors.push('想定外の通信 ' + req.method() + ' ' + origin);
    return route.abort();
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  assert.equal(new URL(worker.url()).host, id, 'ストアの公開鍵を設定したビルドを指定してください。');
  const web = await context.newPage();
  await web.goto(site + '/');
  // 起動時の行き先は browser-launcher-check で検査。ここでは両方の一覧を使う。
  if (!legacy) await web.locator('#launcher-web').click();
  await web.locator('.empty-state').waitFor();
  const ext = await context.newPage();
  await ext.goto(new URL('index.html', worker.url()).href);
  const empty = ext.locator('.empty-state');
  const confirm = ext.locator('#handoff-confirm');
  const modal = ext.locator('dialog[open]');
  await empty.waitFor();
  const shot = async (page, name) => {
    await page.screenshot({ path: 'test-results/handoff-' + name + '.png', animations: 'disabled' });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  };
  await shot(ext, 'start');
  assert.deepEqual(await snapshot(ext), { posts: [], connected: false });

  async function start(settings, page = ext) {
    if (settings) {
      await page.locator('.settings-button').click();
      await page.locator('#settings-tab-storage').click();
    }
    const button = settings
      ? page.locator('dialog[open]').locator('#handoff-open, .handoff-open')
      : empty.locator('#handoff-open');
    const [popup] = await Promise.all([page.waitForEvent('popup'), button.click()]);
    assert.equal(popup.url(), handoff);
    return popup;
  }

  // どちらの一覧も空なら、コピーや接続の操作を出さずに拡張へ戻れる。
  const blank = await start(false);
  await blank.locator('.handoff-card [role=status]').filter({ hasText: 'カードがありません' }).waitFor();
  await modal.locator('[role=status]').filter({ hasText: 'カードがありません' }).waitFor();
  assert.equal(await blank.locator('#handoff-copy, #handoff-cloud').count(), 0);
  await Promise.all([blank.waitForEvent('close'), blank.locator('#handoff-back').click()]);
  assert.equal(await modal.locator('#handoff-confirm, #handoff-sync').count(), 0);
  await ext.keyboard.press('Escape');
  await modal.waitFor({ state: 'hidden' });
  for (const page of [web, ext]) assert.deepEqual(await snapshot(page), { posts: [], connected: false });

  await saveNote(web, first);
  await saveNote(web, second);
  const initial = await snapshot(web);

  // URLを直接開いたタブには、件数やコピーの選択肢を出さない。
  const direct = await context.newPage();
  await direct.goto(handoff);
  await direct
    .locator('.handoff-card [role=status]')
    .filter({ hasText: '引き継ぎを完了できませんでした' })
    .waitFor();
  assert.equal(await direct.locator('#handoff-copy, #handoff-cloud').count(), 0);
  assert.doesNotMatch(await direct.locator('.handoff-card').innerText(), /2件|湖畔|桟橋/);
  await direct.close();

  async function copy(settings, cancel = false) {
    const before = await snapshot(ext);
    const popup = await start(settings);
    await popup.locator('#handoff-copy').waitFor();
    if (cancel) {
      await popup.setViewportSize({ width: 320, height: 760 });
      await shot(popup, 'mobile');
    }
    assert.deepEqual(await snapshot(ext), before);
    await choose(popup, '#handoff-copy');
    await confirm.waitFor();
    if (cancel) await shot(ext, 'confirm');
    assert.deepEqual(await snapshot(ext), before, '拡張版での承認前に保存した');
    await (cancel ? ext.locator('#handoff-cancel') : confirm).click();
    await modal.waitFor({ state: 'hidden' });
    if (cancel) assert.deepEqual(await snapshot(ext), before);
  }

  async function choose(popup, selector) {
    const closed = popup.waitForEvent('close');
    await popup.locator(selector).click();
    if (legacy) await popup.locator('#handoff-back').click();
    await closed;
  }

  await copy(false, true);
  await ext.reload();
  await empty.waitFor();
  await copy(false);
  await card(ext, first).waitFor();
  await card(ext, second).waitFor();
  assert.equal(await cards(ext).count(), 2);
  assert.deepEqual(await snapshot(web), initial);

  // 再度コピーするときに、追記したメモとゴミ箱を維持し、新しい1件だけを追加する。
  await saveNote(ext, edited, first);
  await card(ext, second).getByRole('button', { name: 'このメモを削除' }).click();
  await modal.getByRole('button', { name: 'ゴミ箱に移す', exact: true }).click();
  await card(ext, second).waitFor({ state: 'detached' });
  await saveNote(web, extra);
  const source = await snapshot(web);
  await copy(true);
  await card(ext, extra).waitFor();
  await ext.reload();
  await card(ext, edited).waitFor();
  await card(ext, extra).waitFor();
  assert.equal(await cards(ext).count(), 2);
  const after = await snapshot(ext);
  assert.equal(after.posts.length, 3);
  assert.ok(after.posts.find((post) => post.memo === second)?.trashedAt);
  assert.deepEqual(
    after.posts.map((post) => post.id),
    source.posts.map((post) => post.id),
  );
  await web.reload();
  await card(web, first).waitFor();
  await card(web, second).waitFor();
  assert.deepEqual(await snapshot(web), source);

  // 期限切れの模擬接続では保存先のタブだけを選ぶ。認証や同期、カードの追加は行わない。
  await snapshot(web, true);
  if (!legacy && !stress) {
    const transfer = await start(true);
    const cloud = transfer.locator('#handoff-cloud');
    await cloud.waitFor();
    // 専用タブが自動で閉じない環境でも、選んだ直後に元の拡張版が前面になる。
    await transfer.evaluate(() => {
      window.close = () => document.body.setAttribute('data-close-requested', 'true');
    });
    await transfer.bringToFront();
    assert.equal(await ext.evaluate(async () => (await chrome.tabs.getCurrent()).active), false);
    await cloud.click();
    await transfer.locator('body[data-close-requested=true]').waitFor({ state: 'attached' });
    assert.equal(
      await ext.evaluate(async () => (await chrome.tabs.getCurrent()).active),
      true,
      'handoff focus',
    );
    await modal.locator('#settings-tab-storage[aria-selected=true]').waitFor();
    await modal.locator('#provider-tab-googledrive[aria-selected=true]').waitFor();
    assert.deepEqual(await snapshot(ext), after);
    await card(web, first).waitFor();
    await transfer.close();
    await ext.keyboard.press('Escape');
    await modal.waitFor({ state: 'hidden' });
    console.log('PASS: cloud handoff reactivates the extension settings with the web library still open.');
  }
  await web.close();
  const popup = await start(true);
  await popup.locator('#handoff-cloud').waitFor();
  await shot(popup, 'cloud');
  await choose(popup, '#handoff-cloud');
  if (legacy) await ext.locator('#handoff-sync').click();
  await ext.locator('#provider-tab-googledrive[aria-selected=true]').waitFor();
  assert.doesNotMatch(await modal.innerText(), /fixture@example\.invalid|fixture-owner|fixture-only/);
  assert.deepEqual(await snapshot(ext), after);
  assert.equal(after.connected, false);
  if (stress) {
    await ext.keyboard.press('Escape');
    await modal.waitFor({ state: 'hidden' });
    const { stressHandoff } = await import('./handoff-media.mjs');
    await stressHandoff(context, ext, start, choose, site);
  }
  assert.deepEqual(errors, []);
  console.log(
    'PASS: empty library, handoff consent, cancellation, duplicate, edits, trash, Web retention and provider selection.',
  );
} finally {
  await context.close();
}
