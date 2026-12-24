// 設定を開いたまま、起動時の全件照合・別タブでの追加・確認の進行・完了を追う。
// browser-drive-pair-check と同じく、Web版と同期処理は実物、Driveの応答だけを模擬する。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const root = resolve(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
const site = 'https://sync-status.invalid';
const api = 'https://www.googleapis.com';
const clientId = 'sync-status.apps.googleusercontent.com';
const previous = '2025-12-24T01:23:45.000Z';
const html = (await readFile(resolve(root, 'index.html'), 'utf8')).replace(
  '<head>',
  '<head><meta name="truefav-google-client" content="' + clientId + '">',
);
const folder = 'application/vnd.google-apps.folder';
const files = [
  ['base', 'remotestorage', 'root'],
  ['library', 'truefav', 'base'],
  ['cards', 'posts', 'library'],
  ['articles', 'articles', 'library'],
].map(([id, title, parent]) => ({ id, title, parent, mimeType: folder, etag: '"folder"' }));
const bodies = new Map();
const tickets = {};
const listing = Promise.withResolvers();
const receiving = Promise.withResolvers();
const retiring = Promise.withResolvers();
const sending = Promise.withResolvers();
const verification = Promise.withResolvers();
const articles = Promise.withResolvers();
let rereads = 0;
const uploads = new Set();
const retired = new Set();
let revision = 0;

function store(card, existing) {
  const id = existing?.id ?? 'file-' + revision;
  const file = {
    id,
    parent: 'cards',
    title: card.name ?? card.id + '.json',
    etag: '"rev-' + ++revision + '"',
    mimeType: 'application/json',
    downloadUrl: api + '/media/' + id,
    fileSize: String(Buffer.byteLength(JSON.stringify(card))),
  };
  if (existing) files[files.indexOf(existing)] = file;
  else files.push(file);
  bodies.set(id, card);
  return file;
}

async function respond(route) {
  const request = route.request();
  const url = new URL(request.url());
  const path = url.pathname;
  if (url.origin === 'https://walk.example') return route.fulfill({ status: 204 });
  if (url.origin === site) {
    if (path === '/index.html') return route.fulfill({ contentType: 'text/html', body: html });
    assert.match(path, /^\/(manifest\.webmanifest|icons\/\d+\.png|assets\/[\w-]+\.(js|css))$/);
    return route.fulfill({ path: resolve(root, path.slice(1)) });
  }
  assert.equal(url.origin, api);
  assert.equal(request.headers().authorization, 'Bearer fixture-only');
  const headers = { 'Access-Control-Allow-Origin': site, 'Access-Control-Expose-Headers': 'Location' };
  const json = (data, extra) => route.fulfill({ headers: { ...headers, ...extra }, json: data });
  // 個別の3件と追加の1件をまとめるための予約、同名ファイルの確認、アップロード。
  if (path === '/drive/v3/files/cards') {
    if (request.method() === 'PATCH') {
      for (const [key, value] of Object.entries(request.postDataJSON().appProperties)) {
        if (value === null) delete tickets[key];
        else tickets[key] = value;
      }
    }
    return json({
      id: 'cards',
      name: 'posts',
      mimeType: folder,
      ownedByMe: true,
      shared: false,
      trashed: false,
      appProperties: tickets,
    });
  }
  if (path === '/drive/v3/files') {
    const target = /name = '(pack-v1-[0-3][a-f0-9]\.json)'$/.exec(url.searchParams.get('q'))?.[1];
    assert.ok(target);
    return json({ files: files.filter((item) => item.title === target).map(({ id }) => ({ id })) });
  }
  const target = files.find((item) => item.id === path.split('/').at(-1));
  if (path === '/upload/drive/v2/files' || path === '/upload/drive/v2/files/' + target?.id) {
    const body = request.postDataJSON();
    if (!url.searchParams.has('upload_id')) {
      assert.equal(request.method(), target ? 'PUT' : 'POST');
      if (target) assert.equal(request.headers()['if-match'], target.etag);
      const title = target?.title ?? body.title;
      assert(!uploads.has(title));
      uploads.add(title);
      return json({}, { Location: api + path + '?uploadType=resumable&upload_id=' + title });
    }
    assert.equal(request.method(), 'PUT');
    assert.equal(body.name, url.searchParams.get('upload_id'));
    assert.ok(uploads.delete(body.name));
    assert([1, 2].includes(body.format));
    assert.ok(body.cards.length);
    // 移行中のグループはすぐ返し、通常の同期に戻ってから送信と確認を待たせる。
    if (body.format === 1) await sending.promise;
    return json(store(body, target));
  }
  if (request.method() === 'PATCH') {
    assert(target && bodies.has(target.id));
    assert.equal(path, '/drive/v2/files/' + target.id);
    assert.equal(request.headers()['if-match'], target.etag);
    assert.deepEqual(request.postDataJSON(), { labels: { trashed: true } });
    assert.equal(target.title, bodies.get(target.id).id + '.json');
    if (retired.size) await retiring.promise;
    retired.add(target.title);
    files.splice(files.indexOf(target), 1);
    bodies.delete(target.id);
    return json({ id: target.id, title: target.title, labels: { trashed: true } });
  }
  assert.equal(request.method(), 'GET');
  if (path === '/drive/v2/files') {
    const parent = /^'([\w-]+)' in parents/.exec(url.searchParams.get('q'))?.[1];
    assert.ok(parent);
    if (parent === 'cards') await listing.promise;
    if (parent === 'articles') await articles.promise;
    return json({ items: files.filter((item) => item.parent === parent) });
  }
  const file = target;
  assert.ok(file && bodies.has(file.id));
  if (url.href === file.downloadUrl) {
    await receiving.promise;
    if (bodies.get(file.id).format === 1) {
      rereads++;
      await verification.promise;
    }
    return json(bodies.get(file.id));
  }
  assert.equal(path, '/drive/v2/files/' + file.id);
  return json(file);
}

async function addNote(page, text) {
  await page.locator('.heading-actions .add-note').click();
  await page.locator('#note-form textarea[name=memo]').fill(text);
  await page.locator('dialog[open]').getByRole('button', { name: '保存する', exact: true }).click();
  await page.locator('.note-card').filter({ hasText: text }).waitFor();
}

// 先に3件の保存を終えた端末を用意する。再読込後は確認待ちの件数や時刻を書き換えない。
function snapshot(page, seed = false) {
  return page.evaluate(
    async ({ seed, clientId, previous }) => {
      const read = (req) =>
        new Promise((resolve, reject) => {
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
      const db = await read(indexedDB.open('truefav'));
      try {
        const tx = db.transaction(['posts', 'pending', 'meta'], seed ? 'readwrite' : 'readonly');
        const meta = tx.objectStore('meta');
        const pending = tx.objectStore('pending');
        if (seed) {
          pending.clear();
          meta.put(previous, 'truefav:last-sync');
          meta.put(
            {
              clientId,
              address: 'qa@example.invalid',
              token: 'fixture-only',
              provider: 'googledrive',
              expiresAt: Date.now() + 3600000,
            },
            'truefav:sync-credentials',
          );
        }
        const [cards, count, last] = await Promise.all([
          read(tx.objectStore('posts').getAll()),
          read(pending.count()),
          read(meta.get('truefav:last-sync')),
          new Promise((resolve, reject) => {
            tx.oncomplete = resolve;
            tx.onabort = () => reject(tx.error);
          }),
        ]);
        return { cards, count, last, stamp: new Date(last).toLocaleString('ja') };
      } finally {
        db.close();
      }
    },
    { seed, clientId, previous },
  );
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.TRUEFAV_CHROME,
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});
const errors = [];
try {
  const context = await browser.newContext({
    offline: true,
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
    serviceWorkers: 'block',
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  context.setDefaultTimeout(12000);
  context.on('page', (tab) => tab.on('pageerror', (error) => errors.push(error.message)));
  await context.route('**/*', (route) =>
    respond(route).catch((error) => {
      errors.push(error.message);
      return route.abort();
    }),
  );
  const page = await context.newPage();
  await page.goto(site + '/index.html#share=' + encodeURIComponent('https://walk.example/sakura'));
  await page.locator('#bookmark-form').evaluate((el) => el.requestSubmit());
  await page.locator('.post-card').first().waitFor();
  for (const memo of ['灯台', '喫茶店']) await addNote(page, memo);
  const before = await snapshot(page, true);
  assert.equal(before.count, 0);
  before.cards.forEach((card) => store(card));
  await page.reload();
  await page.locator('.sync-pill').filter({ hasText: '起動時の全件照合中' }).waitFor({ state: 'attached' });
  if (!(await page.locator('.settings-button').isVisible()))
    await page.locator('.breadcrumbs button').first().click();
  await page.locator('.settings-button').click();
  await page
    .locator('.storage-health .pending-changes')
    .filter({ hasText: 'カードの確認待ちは0件' })
    .waitFor();
  await page.locator('#settings-tab-data').click();
  await page.locator('#protection-count').filter({ hasText: '同期中です' }).waitFor();
  await page.locator('.issue-trigger').click();
  const report = page.locator('#issue-preview textarea');
  await page.locator('#issue-preview button:enabled').waitFor();
  assert.match(await report.inputValue(), /Sync: syncing \/ googledrive\nSync queue: no/);
  assert.match(await report.inputValue(), /Sync phase: checking \/ startup\nQueue contents: none/);
  await page.locator('#settings-tab-storage').click();
  const status = page.locator('dialog[open] .connection-status');
  const line = status.locator('.pending-changes');
  async function waiting(count) {
    await line
      .filter({ hasText: count ? '保存先との確認待ち：' + count + '件' : 'カードの確認待ちは0件' })
      .waitFor();
    const state = await snapshot(page);
    assert.equal(state.count, count);
    assert.equal(state.last, previous);
    assert.ok((await status.innerText()).includes('前回の同期完了：' + before.stamp));
  }
  await waiting(0);
  assert.match(await status.innerText(), /起動時の全件照合中/);
  assert.equal(before.cards.length, 3, '起動時の未変更カードは同期待ちに入れない');
  const progress = status.locator('.sync-progress');
  assert.equal(await progress.innerText(), 'カードを照合中…');
  assert.equal(await line.evaluate((el) => el.classList.contains('health-warning')), false);

  const other = await context.newPage();
  await other.goto(site + '/index.html');
  await other.locator('.sync-tab-notice').waitFor();
  await addNote(other, '同期中に追加');
  await page.bringToFront();
  await waiting(1);
  await page.locator('.issue-trigger').click();
  await page.locator('#issue-preview button:enabled').waitFor();
  assert.match(await report.inputValue(), /Sync phase: checking \/ startup\nQueue contents: changes/);
  await page.locator('.issue-trigger').click();
  listing.resolve();
  await progress.filter({ hasText: 'カードを受信中… 受信済み 0件' }).waitFor();
  assert.match(await page.locator('.sync-pill').textContent(), /カードを受信中/);
  receiving.resolve();
  await progress.filter({ hasText: '同期データを最適化しています… 1 / 3件' }).waitFor();
  assert.match(await page.locator('.sync-pill').textContent(), /同期データを最適化しています/);
  await waiting(1);
  retiring.resolve();
  await progress.filter({ hasText: 'カードを送信中… 送信対象 1件' }).waitFor();
  assert.equal((await snapshot(page)).last, previous);
  sending.resolve();
  await progress.filter({ hasText: '保存先を確認中… 確認済み 0 / 4件' }).waitFor();
  await waiting(1);
  assert.ok(rereads >= 1);
  // 同じ処理で複数回件数が進んだあとに通信が遅れても、監視が続いていること。
  // 通信は遮断してあるが、ブラウザのオフライン判定は環境によって異なる。
  const advice = status.locator('.sync-advice');
  // 応答を保留したまま実時間で測る。仮想時計を進めると別タブの通知や残りの
  // 通信完了が割り込み、最後に進捗があった時刻が実際とずれる。
  const online = await page.evaluate(() => navigator.onLine);
  await advice.filter({ hasText: online ? '15秒以上' : 'オフライン' }).waitFor({ timeout: 19_500 });
  assert.match(await page.locator('.sync-pill').textContent(), /同期に時間がかかっています/);
  await waiting(1);
  verification.resolve();

  // カードが揃っても本文の確認が残っていれば、前回時刻を保ち、同期完了と表示しない。
  await line.filter({ hasText: 'カードの確認待ちは0件' }).waitFor();
  await progress.filter({ hasText: '記事本文を照合中…' }).waitFor();
  await advice.waitFor({ state: 'hidden' });
  assert.equal((await snapshot(page)).last, previous);
  assert.ok((await status.innerText()).includes('前回の同期完了：' + before.stamp));
  assert.match(await status.innerText(), /起動時の全件照合中/);
  articles.resolve();

  await line.filter({ hasText: 'この端末で送信待ちの変更はありません。' }).waitFor();
  await status.filter({ hasText: '最終同期：' }).waitFor();
  const after = await snapshot(page);
  assert.equal(after.count, 0);
  assert.equal(after.cards.length, 4);
  const groups = [...bodies.values()].filter((file) => file.format === 1);
  assert.equal(uploads.size, 0);
  assert.equal(bodies.size, groups.length);
  assert.deepEqual(retired, new Set(before.cards.map((card) => card.id + '.json')));
  for (const group of groups) assert.deepEqual(group.sources, []);
  assert.deepEqual(
    groups.flatMap((g) => g.cards).sort((a, b) => (a.id < b.id ? -1 : 1)),
    after.cards,
  );
  assert.ok(after.last > previous);
  assert.ok((await status.innerText()).includes('最終同期：' + after.stamp));
  assert.doesNotMatch(await status.innerText(), /前回の同期完了|変更のないカード|全件照合中/);
  assert.equal(await progress.count(), 0);
  assert.ok(await status.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await page.locator('.issue-trigger').click();
  await page.locator('#issue-preview button:enabled').waitFor();
  assert.match(await report.inputValue(), /Sync: connected \/ googledrive\nSync queue: no/);
  assert.match(await report.inputValue(), /Sync phase: idle\nQueue contents: none/);
  await page.locator('.issue-trigger').click();
  const summary = status.locator('.sync-summary');
  await summary.locator('summary').click();
  assert.match(await summary.innerText(), /前回の完了まで [0-9.,]+秒/);
  assert.match(await summary.innerText(), /送信 1件・受信 0件・変更なしで省略 3件/);

  // 移行後、旧端末から別の内容が届いた場合も、設定で選ぶまでは両方を残す。
  const find = page.locator('dialog[open] .settings-find input');
  const conflicts = page
    .locator('dialog[open] .settings-match')
    .filter({ hasText: 'クラウドの2つの版を比較' });
  await find.fill('競合');
  assert.equal(await conflicts.count(), 0);
  await find.fill('');
  const note = after.cards.find((card) => card.memo === '灯台');
  assert(note);
  const old = store({ ...note, memo: '古いメモ <img src=x>' });
  const priorRevision = revision;
  await page.locator('.storage-actions').getByRole('button', { name: '今すぐ同期' }).click();
  const comparison = page.locator('dialog[open] .migration-review');
  await comparison.waitFor();
  await find.fill('競合');
  await conflicts.click();
  assert(await comparison.evaluate((el) => el.open));
  assert.equal(revision, priorRevision);
  assert.equal((await snapshot(page)).last, after.last);
  assert.equal(await comparison.locator('img').count(), 0);
  assert.doesNotMatch(await status.innerText(), /古いメモ/);
  const resume = comparison.getByRole('button', { name: '選んだ版で同期を再開' });
  const confirmation = comparison.getByRole('checkbox');
  assert(await resume.isDisabled());
  assert(await confirmation.isDisabled());
  await comparison.getByRole('radio', { name: '旧形式の個別ファイル' }).check();
  assert(await resume.isDisabled());
  await confirmation.check();
  await comparison.getByRole('radio', { name: '新形式のファイル' }).check();
  assert(await resume.isDisabled());
  await confirmation.check();
  assert.ok(await comparison.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await resume.click();
  await comparison.waitFor({ state: 'detached' });
  await find.fill('競合');
  assert.equal(await conflicts.count(), 0);
  await find.fill('');
  await status.filter({ hasText: '最終同期：' }).waitFor();
  const resolved = await snapshot(page);
  assert.ok(resolved.last > after.last);
  assert.equal(resolved.cards.find((card) => card.id === note.id).memo, '灯台');
  assert.equal(bodies.has(old.id), false);
  assert.match(await summary.innerText(), /このタブで最後に失敗した日時と理由/);
  assert.doesNotMatch(await summary.innerText(), /古いメモ/);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.locator('.topbar .profile-menu').click();
  const main = page.locator('.profile-entry.active');
  const sync = main.locator('.profile-sync-summary');
  await sync.filter({ hasText: '最終同期' }).waitFor();
  assert.match(await sync.innerText(), /クラウド同期.*Google Drive.*接続済み/);
  assert.ok((await sync.innerText()).includes(resolved.stamp));
  await main.locator('.profile-backup-warning').filter({ hasText: '同期とは別' }).waitFor();
  console.log('PASS 集計と失敗理由、旧・新形式の比較、確認前は無変更、選択して同期再開');
  assert.deepEqual(errors, []);
  console.log(
    'PASS モバイルWeb版、Driveの確認待ち0→1→0件、照合・受信・旧ファイルの整理・送信・本文の進捗、遅延案内と復帰、同期の完了時だけ時刻を更新',
  );
} catch (error) {
  console.error(errors);
  throw error;
} finally {
  listing.resolve();
  receiving.resolve();
  retiring.resolve();
  sending.resolve();
  verification.resolve();
  articles.resolve();
  await browser.close();
}
