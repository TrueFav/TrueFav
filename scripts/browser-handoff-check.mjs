// ストア版と同じ公開鍵の拡張を一時プロファイルに読み込み、Web版も手元のビルドだけを使う。
import assert from 'node:assert/strict';
import { shortcutFixture } from './shortcut-fixture.mjs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { launchFixture } from './extension-fixture.mjs';

const site = 'https://truefav.github.io';
const legacy = process.argv[2] === 'legacy';
const shortcuts = process.argv[2] === 'shortcuts';
const stress = process.argv[2] === 'stress';
const cleanup = process.argv[2] === 'cleanup';
// 一方が 0.19.4 の組み合わせでは、従来の見出しだけの一覧を検証する。
const legacyComparison = process.env.TRUEFAV_LEGACY_COMPARISON === '1';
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
async function snapshot(page, options = {}) {
  return page.evaluate(async ({ seedDrive, details }) => {
    const read = (request) =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const db = await read(indexedDB.open('truefav'));
    try {
      const key = 'truefav:sync-credentials';
      if (seedDrive) {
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
      const tx = db.transaction(['posts', 'meta', 'pending']);
      const [posts, credentials, pending] = await Promise.all([
        read(tx.objectStore('posts').getAll()),
        read(tx.objectStore('meta').get(key)),
        details && read(tx.objectStore('pending').getAll()),
      ]);
      const result = { posts, connected: !!credentials };
      if (!details) return result;
      return {
        ...result,
        pending,
        preferred: localStorage.getItem('truefav:preferred-library'),
        wire: localStorage.getItem('remotestorage:wireclient'),
      };
    } finally {
      db.close();
    }
  }, options);
}

// 通常の一覧を起動せず、検査後の別の書き込みも再現する。件数・ID・更新日時は変えない。
async function changeFixture(page, changes) {
  await page.evaluate(async ({ post, disconnect, synced, sharing, extras }) => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('truefav');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      const tx = db.transaction(['posts', 'meta'], 'readwrite');
      if (post) tx.objectStore('posts').put(post);
      for (const added of extras || []) tx.objectStore('posts').add(added);
      if (sharing === true) tx.objectStore('meta').put({ fixture: true }, 'truefav-mcp-remote');
      if (sharing === false) tx.objectStore('meta').delete('truefav-mcp-remote');
      if (disconnect) tx.objectStore('meta').delete('truefav:sync-credentials');
      if (synced) tx.objectStore('meta').put(new Date().toISOString(), 'truefav:last-sync');
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }, changes);
}

// node scripts/browser-handoff-check.mjs cleanup
async function checkCleanup(web, ext, start) {
  const probe = await context.newPage();
  await probe.route(site + '/fixture', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Cleanup fixture</title>' }),
  );
  await probe.goto(site + '/fixture');
  const state = (page) => snapshot(page, { details: true });
  const original = await state(probe);
  const imported = await state(ext);
  assert.equal(original.posts.length, 2);
  assert.equal(original.pending.length, 2);
  assert.equal(original.preferred, 'web');
  assert.equal(imported.posts.length, 2);
  const expectState = async (source = original, target = imported) => {
    assert.deepEqual(await state(probe), source, 'Web版の保存内容または設定が想定と異なる');
    assert.deepEqual(await state(ext), target, '拡張版の保存内容または設定が想定と異なる');
  };
  const inspect = async () => {
    const popup = await start(true, ext, '#handoff-release');
    await popup.locator('#cleanup-check').waitFor();
    assert.equal(await popup.locator('#cleanup-confirm:enabled').count(), 0);
    await popup.locator('#cleanup-check').click();
    return popup;
  };
  const close = async (popup, selector) => {
    await Promise.all([popup.waitForEvent('close'), popup.locator(selector).click()]);
    await ext.locator('dialog[open]').waitFor({ state: 'hidden' });
  };
  const blocked = async (popup, source = original, target = imported) => {
    await popup.locator('#cleanup-blocked').waitFor();
    assert.equal(await popup.locator('#cleanup-confirm:enabled, #cleanup-done').count(), 0);
    assert.doesNotMatch(
      await popup.locator('.handoff-card').innerText(),
      /fixture@example\.invalid|fixture-owner|fixture-only/,
    );
    await close(popup, '#cleanup-return');
    await expectState(source, target);
  };

  // 別のWeb版が開いている間は削除できない。閉じても、拡張版のメモが違えば削除できない。
  await blocked(await inspect());
  await web.close();
  const source = original.posts[0];
  const destination = imported.posts[0];
  await changeFixture(ext, { post: { ...destination, memo: edited } });
  const mismatch = await state(ext);
  const different = await inspect();
  const details = different.locator('#cleanup-differences');
  await details.waitFor();
  assert.match(await details.locator('summary').innerText(), /1件/);
  assert.equal(await details.locator('li').count(), 0);
  await details.locator('summary').click();
  await details.locator('li').waitFor();
  assert.ok((await details.locator('li').innerText()).includes(source.memo));
  assert.ok(!(await details.innerText()).includes(edited));
  const reasons = details.locator('.cleanup-reasons');
  if (legacyComparison) assert.equal(await reasons.count(), 0);
  else {
    assert.equal(await reasons.locator('strong').innerText(), '異なる項目');
    assert.equal(await reasons.locator('span').innerText(), 'メモ');
  }
  await blocked(different, original, mismatch);
  await changeFixture(ext, { post: destination });

  await changeFixture(probe, { post: { ...source, trashedAt: new Date().toISOString() } });
  const trash = await state(probe);
  await blocked(await inspect(), trash);
  await changeFixture(probe, { post: source });

  // 接続先があり、送信待ちが残っている場合も止める。試験用の認証情報は拡張に渡さない。
  const connected = await snapshot(probe, { seedDrive: true, details: true });
  assert.equal(connected.connected, true);
  await blocked(await inspect(), connected);
  await changeFixture(probe, { disconnect: true });

  // 移行の案内から設定を開くだけでは、一方の接続・データも変更しない。
  const toSettings = async (popup, button, tab) => {
    await Promise.all([popup.waitForEvent('close'), popup.locator(button).click()]);
    await ext.locator('#settings-tab-' + tab + '[aria-selected="true"]').waitFor();
    await ext.keyboard.press('Escape');
    await ext.locator('dialog[open]').waitFor({ state: 'hidden' });
    await expectState();
  };
  await changeFixture(probe, { sharing: true });
  const ai = await inspect();
  await ai.locator('#cleanup-blocked').waitFor();
  await ai.locator('#handoff-ai-guide[open] li').first().waitFor();
  assert.equal(await ai.locator('#cleanup-confirm').count(), 0);
  await toSettings(ai, '#cleanup-ai', 'ai');
  await changeFixture(probe, { sharing: false });
  for (const [button, tab] of [
    ['#cleanup-sync', 'storage'],
    ['#cleanup-backup', 'data'],
  ]) {
    const warn = await inspect();
    await warn.locator('#cleanup-backup-warning').waitFor();
    await toSettings(warn, button, tab);
  }

  const cancel = await inspect();
  await cancel.locator('#cleanup-confirm:enabled').waitFor();
  await cancel.setViewportSize({ width: 320, height: 760 });
  assert.ok(await cancel.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await cancel.screenshot({ path: 'test-results/cleanup-preview.png', fullPage: true });
  await expectState();
  await close(cancel, '#cleanup-cancel');
  await expectState();

  // 照合から削除の確定までの間にどちらかが書き換わったら、変更を残して止める。
  for (const [page, post] of [
    [probe, source],
    [ext, destination],
  ]) {
    const changed = await inspect();
    await changed.locator('#cleanup-confirm:enabled').waitFor();
    await changeFixture(page, { post: { ...post, memo: extra } });
    const latest = await state(page);
    await changed.locator('#cleanup-confirm').click();
    await blocked(changed, page === probe ? latest : original, page === ext ? latest : imported);
    await changeFixture(page, { post });
  }

  // 削除を明示した後だけ、Web版のカード・同期待ち・接続のキャッシュが消える。
  await probe.evaluate(() => localStorage.setItem('remotestorage:wireclient', 'fixture-only'));
  const ready = await inspect();
  await ready.locator('#cleanup-confirm:enabled').waitFor();
  await expectState({ ...original, wire: 'fixture-only' });
  await ready.locator('#cleanup-confirm').click();
  await ready.locator('#cleanup-done').waitFor();
  await close(ready, '#cleanup-return');
  await expectState({ posts: [], pending: [], connected: false, preferred: 'extension', wire: null });
  // 同期済みの模擬Driveでやり直す。確認中は接続を維持し、成功時にだけ外す。
  await changeFixture(probe, { post: source, synced: true });
  const synced = await snapshot(probe, { seedDrive: true, details: true });
  assert.ok(synced.connected);
  const cloud = await inspect();
  await cloud.locator('#cleanup-confirm:enabled').waitFor();
  await expectState(synced);
  await cloud.locator('#cleanup-confirm').click();
  await cloud.locator('#cleanup-done').waitFor();
  await close(cloud, '#cleanup-return');
  await expectState({ posts: [], pending: [], connected: false, preferred: 'extension', wire: null });
  const home = await context.newPage();
  await home.goto(site + '/');
  await home.locator('#launcher-opened').waitFor();
  await expectState({ posts: [], pending: [], connected: false, preferred: 'extension', wire: null });
  await home.close();
  const extras = Array.from({ length: 18 }, (_, i) => ({
    ...source,
    id: 'fixture-id-' + i,
    title: '観測記録 ' + String(i + 1).padStart(2, '0'),
    memo: i === 11 ? '<img src=x> 残すメモ' : '架空のメモ',
  }));
  await changeFixture(probe, { extras });
  const beforeFilter = await state(probe);
  const many = await inspect();
  const missing = many.locator('#cleanup-differences');
  await missing.locator('summary').click();
  const rows = missing.locator('li');
  await rows.first().waitFor();
  assert.equal(await rows.count(), 10);
  await missing.locator('button').click();
  assert.equal(await rows.count(), 18);
  if (legacyComparison) assert.equal(await missing.locator('.cleanup-reasons').count(), 0);
  else {
    assert.deepEqual(
      await missing.locator('.cleanup-reasons').allInnerTexts(),
      Array(18).fill('拡張版の一覧にありません'),
    );
    await many.setViewportSize({ width: 320, height: 760 });
    assert.ok(await many.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  const filter = missing.locator('input[type=search]');
  await filter.fill('観測記録 12');
  assert.equal(await rows.count(), 1);
  assert.match(await rows.innerText(), /残すメモ/);
  assert.equal(await missing.locator('img').count(), 0);
  await filter.fill('架空の検索条件');
  assert.equal(await rows.count(), 0);
  await filter.clear();
  assert.equal(await rows.count(), 10);
  await blocked(many, beforeFilter);
  await probe.close();
  return 'PASS: web-only cleanup, tab lock, changed cards, trash, pending sync, cancellation and local storage.';
}

async function run() {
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

  async function start(settings, page = ext, selector = '#handoff-open, .handoff-open') {
    if (settings) {
      await page.locator('.settings-button').click();
      await page.locator('#settings-tab-storage').click();
    }
    const button = settings ? page.locator('dialog[open]').locator(selector) : empty.locator('#handoff-open');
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

  if (process.argv[2] === 'cleanup-media') {
    await web.close();
    const { stressHandoff } = await import('./handoff-media.mjs');
    await stressHandoff(context, ext, start, choose, site, true);
    return 'PASS: web-only cleanup with articles and image attachments.';
  }
  await saveNote(web, first);
  await saveNote(web, second);
  if (shortcuts) {
    await card(web, first).locator('.card-pin').click();
    await card(web, first).locator('.card-pin[aria-pressed=true]').waitFor();
  }
  const savedFilters = shortcuts ? await shortcutFixture(web, true) : undefined;
  const initial = await snapshot(web);

  // URLを直接開いたタブには、件数やコピーの選択肢を出さない。
  const direct = await context.newPage();
  await direct.goto(handoff);
  await direct
    .locator('.handoff-card [role=status]')
    .filter({ hasText: '引き継ぎを完了できませんでした' })
    .waitFor();
  assert.equal(await direct.locator('#handoff-copy, #handoff-cloud').count(), 0);
  if (cleanup) assert.equal(await direct.locator('#cleanup-check, #cleanup-confirm').count(), 0);
  assert.doesNotMatch(await direct.locator('.handoff-card').innerText(), /2件|湖畔|桟橋/);
  await direct.close();

  async function copy(settings, cancel = false) {
    const before = await snapshot(ext);
    const popup = await start(settings);
    await popup.locator('#handoff-copy').waitFor();
    if (shortcuts) {
      assert.equal(await popup.locator('#handoff-shortcuts').isChecked(), false);
      await popup.locator('#handoff-shortcuts').check();
    }
    if (cancel) {
      await popup.setViewportSize({ width: 320, height: 760 });
      if (cleanup) {
        await popup.locator('#handoff-ai-guide summary').click();
        assert.equal(await popup.locator('#handoff-ai-guide li').count(), 4);
        await popup.locator('#handoff-ai-guide summary').click();
      }
      await shot(popup, 'mobile');
    }
    assert.deepEqual(await snapshot(ext), before);
    await choose(popup, '#handoff-copy');
    await confirm.waitFor();
    if (shortcuts) {
      assert.match(await modal.textContent(), /検索条件1件、カードのピン留め1件、タグのピン留め1件/);
      assert.equal(await shortcutFixture(ext), undefined);
    }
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
  if (shortcuts) {
    await card(ext, first).locator('.card-pin[aria-pressed=true]').waitFor();
    assert.deepEqual(await shortcutFixture(ext), savedFilters);
    assert.deepEqual(await shortcutFixture(web), savedFilters);
    return 'PASS: optional searches and pins, preview, cancellation and confirmed copy.';
  }
  if (cleanup) return checkCleanup(web, ext, start);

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
  await snapshot(web, { seedDrive: true });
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
  return 'PASS: empty library, handoff consent, cancellation, duplicate, edits, trash, Web retention and provider selection.';
}

try {
  const summary = await run();
  assert.deepEqual(errors, []);
  console.log(summary);
} finally {
  await context.close();
}
