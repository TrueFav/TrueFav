// Web版の管理画面を2つ開き、保存先だけを共通にして自動同期を調べる。
// --concurrent を付けると、同じリンクを両方で初めて登録する状況を再現する。
// --recovery を付けると、初回同期後にメモの送信前後で通信を切り、自動復旧を待つ。
// --restart では、同じ通信断の後に送信側の Chromium を完全に終了し、起動し直す。
import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';

const concurrent = process.argv.includes('--concurrent');
const recovery = process.argv.includes('--recovery');
const restart = process.argv.includes('--restart');
const webRoot = process.env.TRUEFAV_WEB_BUILD || 'web-dist';
const site = 'https://pair.invalid';
// プロジェクト単位で配信したときも、ページと資材を同じサブディレクトリから読み込む。
const base = '/truefav-qa/';
const api = 'https://www.googleapis.com';
const clientId = 'pair.apps.googleusercontent.com';
const link = 'https://drive.google.com/file/d/fixture/view';
const title = '湖畔の観察記録.txt';
const memo = '試験用メモ';
const errors = [];
const downloads = new Set();
const sessions = new Map();
const files = [];
const bodies = new Map();
const tickets = {};
const arrivals = new Set();
const bothStarted = Promise.withResolvers();
const packName = /^pack-v1-[0-3][0-9a-f]\.json$/;
let revision = 0;
let interruption;

// 2端末が同じリンクを登録しても、保存先のグループとカードは各1件になる。
function uploadedCard(body, name) {
  assert.match(name, packName);
  assert.equal(body.name, name);
  assert.equal(body.format, 1);
  assert.match(body.digest, /^[a-f0-9]{64}$/);
  assert.deepEqual(body.sources, []);
  assert.equal(body.cards.length, 1);
  const [card] = body.cards;
  assert.match(card.id, /^web-[a-f0-9]{64}$/);
  assert.equal(card.url, link);
  assert.equal(card.title, title);
  assert.ok(!Object.hasOwn(card, 'memoBase') && !Object.hasOwn(card, 'unverifiedMemo'));
  return card;
}

function folder(id, title, parent) {
  return { id, title, parent, mimeType: 'application/vnd.google-apps.folder', etag: '"folder"' };
}

// 既存のフォルダーにカードがまだ1件もない状態から始める。
files.push(
  folder('base', 'remotestorage', 'root'),
  folder('library', 'truefav', 'base'),
  folder('cards', 'posts', 'library'),
  folder('articles', 'articles', 'library'),
);

async function respond(route, device) {
  const req = route.request();
  const url = new URL(req.url());
  const path = url.pathname;
  if (url.origin === site) {
    assert.ok(path.startsWith(base));
    const asset = path.slice(base.length);
    // 再起動直後、アプリが同期を始める前に同じオリジンの IndexedDB だけを読む。
    if (restart && asset === 'inspect.html') return route.fulfill({ contentType: 'text/html', body: '' });
    if (asset === 'index.html') {
      const html = await readFile(join(webRoot, 'index.html'), 'utf8');
      const head = '<meta name="truefav-google-client" content="' + clientId + '">';
      return route.fulfill({ contentType: 'text/html', body: html.replace('<head>', '<head>' + head) });
    }
    assert.match(asset, /^(?:manifest\.webmanifest|icons\/\d+\.png|assets\/[\w-]+\.(?:js|css))$/);
    return route.fulfill({ path: join(webRoot, asset) });
  }
  assert.equal(url.origin, api);
  assert.equal(req.headers().authorization, 'Bearer fixture-only');
  const headers = { 'Access-Control-Allow-Origin': site, 'Access-Control-Expose-Headers': 'Location' };
  const json = (data, extra = {}) => route.fulfill({ headers: { ...headers, ...extra }, json: data });
  if (path === '/drive/v3/files/cards') {
    if (req.method() === 'PATCH') {
      const patch = req.postDataJSON().appProperties;
      for (const [key, value] of Object.entries(patch)) {
        assert.match(key, /^tfq1-/);
        if (value === null) delete tickets[key];
        else tickets[key] = value;
      }
      // 両側が空の一覧を読み、新規作成の予約を出したところで同時に再開する。
      if (concurrent && !arrivals.has(device)) {
        arrivals.add(device);
        if (arrivals.size === 2) bothStarted.resolve();
        const timer = setTimeout(bothStarted.resolve, 3000);
        await bothStarted.promise;
        clearTimeout(timer);
      }
    } else assert.equal(req.method(), 'GET');
    return json({
      id: 'cards',
      name: 'posts',
      mimeType: 'application/vnd.google-apps.folder',
      ownedByMe: true,
      shared: false,
      trashed: false,
      appProperties: tickets,
    });
  }
  if (path === '/drive/v3/files') {
    assert.equal(req.method(), 'GET');
    const target = /^trashed = false and 'cards' in parents and name = '([^']+)'$/.exec(
      url.searchParams.get('q'),
    )?.[1];
    assert.match(target, packName);
    return json({
      files: files.filter((f) => f.parent === 'cards' && f.title === target).map(({ id }) => ({ id })),
    });
  }
  if (req.method() === 'GET') {
    if (path === '/drive/v2/files') {
      const parent = /^'([\w-]+)' in parents/.exec(url.searchParams.get('q'))?.[1];
      assert.ok(parent);
      return json({ items: files.filter((item) => item.parent === parent) });
    }
    const file = files.find((item) => item.id === path.split('/').at(-1));
    assert.ok(file && bodies.has(file.id));
    if (url.href === file.downloadUrl) {
      downloads.add(device);
      return json(bodies.get(file.id));
    }
    assert.equal(path, '/drive/v2/files/' + file.id);
    return json(file);
  }

  const body = req.postDataJSON();
  // 自動照合で一方の版を選んだ後、既存ファイルへの更新が続くことがある。
  // 同じ名前のファイルが残っていないか、IDごとに本文を保持して数える。
  const existing = files.find((item) => path === '/upload/drive/v2/files/' + item.id);
  if (existing) {
    assert.equal(req.method(), 'PUT');
    assert.ok(bodies.has(existing.id));
    if (interruption) assert.equal(device, 'A', '受信側から更新を送り返しました');
    if (!url.searchParams.has('upload_id')) {
      if (interruption) interruption.starts++;
      const match = req.headers()['if-match'];
      assert.ok(match);
      if (match !== existing.etag) return route.fulfill({ status: 412, headers });
      // 更新の開始要求で切断すれば、カードの本文はまだ送られていない。
      if (interruption?.when === 'before' && interruption.starts === 1)
        return route.abort('internetdisconnected');
      return json({}, { Location: api + path + '?uploadType=resumable&upload_id=update-' + device });
    }
    assert.equal(url.searchParams.get('upload_id'), 'update-' + device);
    const card = uploadedCard(body, existing.title);
    existing.etag = '"updated-' + device + '-' + ++revision + '"';
    existing.fileSize = String(req.postDataBuffer().length);
    bodies.set(existing.id, body);
    // 書き込みを確定した後で応答だけを落とす。以後は通常どおり読み直せる。
    if (interruption) {
      // 前の版の取得は数えず、両端末がこの更新を読み戻すことを調べる。
      downloads.clear();
      interruption.writes++;
      assert.equal(card.memo, interruption.memo);
      if (interruption.when === 'after' && interruption.writes === 1)
        return route.abort('internetdisconnected');
    }
    return json(existing);
  }
  assert.equal(path, '/upload/drive/v2/files');
  if (req.method() === 'POST') {
    assert.ok(concurrent || device === 'A', '受信側で新規作成が発生しました');
    assert.equal(body.parents[0].id, 'cards');
    assert.match(body.title, packName);
    assert.ok(!sessions.has(device), '同じ端末から再送されました');
    sessions.set(device, body.title);

    return json({}, { Location: api + path + '?uploadType=resumable&upload_id=' + device });
  }
  assert.equal(req.method(), 'PUT');
  assert.equal(url.searchParams.get('upload_id'), device);
  const card = uploadedCard(body, sessions.get(device));
  assert.equal(card.memo, memo);
  const id = 'file-' + device;
  const item = {
    id,
    parent: 'cards',
    title: body.name,
    mimeType: 'application/json',
    etag: '"revision-' + device + '"',
    downloadUrl: api + '/media/' + id,
    fileSize: String(req.postDataBuffer().length),
  };
  assert.ok(!bodies.has(id));
  bodies.set(id, body);
  files.push(item);
  return json(item);
}

const launch = {
  headless: true,
  ...(process.env.TRUEFAV_CHROME
    ? { executablePath: process.env.TRUEFAV_CHROME }
    : { channel: process.platform === 'win32' ? 'chrome' : 'chromium' }),
  proxy: { server: 'http://127.0.0.1:1' },
  args: [
    '--lang=ja',
    '--disable-quic',
    '--disable-background-networking',
    '--host-resolver-rules=MAP * ~NOTFOUND',
  ],
};

const browser = await chromium.launch(launch);
const temporary = await realpath(tmpdir());
let profile;
let sender;

async function openPage(device, width) {
  const options = {
    offline: true,
    locale: 'ja-JP',
    serviceWorkers: 'block',
    isMobile: device === 'B',
    hasTouch: device === 'B',
    viewport: { width, height: 850 },
  };
  let context;
  if (device === 'A' && profile) {
    // プロファイルはこの実行で作ったものだけを使用する。受信側は別のブラウザで開いたままにする。
    sender = await chromium.launchPersistentContext(profile, { ...launch, ...options });
    context = sender;
  } else {
    context = await browser.newContext(options);
  }
  await context.route(/^https?:/, (route) =>
    respond(route, device).catch((error) => {
      errors.push(error.message);
      return route.abort();
    }),
  );
  const page = context.pages()[0] ?? (await context.newPage());
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(12000);
  return page;
}

async function openLibrary(device, width) {
  const page = await openPage(device, width);
  await page.goto(site + base + 'index.html');
  await page.locator('.empty-state').waitFor();
  // 2つの独立した空のブラウザに、同じ架空の接続先を設定する。
  await page.evaluate(async (clientId) => {
    if (location.origin !== 'https://pair.invalid') throw Error('試験用の画面だけで実行できます');
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('truefav');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put(
      {
        clientId,
        address: 'qa@example.invalid',
        token: 'fixture-only',
        provider: 'googledrive',
        expiresAt: Date.now() + 3600000,
      },
      'truefav:sync-credentials',
    );
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, clientId);
  await page.reload();
  await page.getByText('Google Driveに接続済み', { exact: true }).first().waitFor({ state: 'attached' });
  assert.equal(await page.locator('.post-card').count(), 0);
  return page;
}

async function fillCard(page) {
  await page.locator('.add-file').click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('[name=url]').fill(link);
  await dialog.locator('[name=title]').fill(title);
  await dialog.locator('[name=memo]').fill(memo);
  return dialog.getByRole('button', { name: 'リンクを登録' });
}

// 同じIDが画面に1件見えるだけでは、片方に未送信の編集が残っていることがある。
function readLocal(page) {
  return page.evaluate(async () => {
    const read = (request) =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const db = await read(indexedDB.open('truefav'));
    try {
      const tx = db.transaction(['posts', 'pending', 'meta']);
      const [rows, waiting, last] = await Promise.all([
        read(tx.objectStore('posts').getAll()),
        read(tx.objectStore('pending').getAll()),
        read(tx.objectStore('meta').get('truefav:last-sync')),
      ]);
      return { rows, waiting, pending: waiting.length, last };
    } finally {
      db.close();
    }
  });
}

async function checkSynced(a, b, first, elapsed) {
  const deadline = Date.now() + 48000;
  let states;
  do {
    await new Promise((done) => setTimeout(done, 250));
    states = await Promise.all([readLocal(a), readLocal(b)]);
    if (errors.length || bodies.size > 1) break;
    const [pack] = bodies.values();
    const saved = pack?.cards[0];
    if (
      saved &&
      downloads.size === 2 &&
      states.every(
        ({ rows, pending, last }, i) =>
          !pending && last && last !== first[i].last && rows[0]?.updatedAt === saved.updatedAt,
      )
    )
      break;
  } while (Date.now() < deadline);
  const cards = [...bodies.values()].flatMap((pack) => pack.cards);
  console.log({
    concurrent,
    ...(interruption && {
      cut: interruption.when,
      uploadStarts: interruption.starts,
      updates: interruption.writes,
    }),
    elapsedMs: elapsed,
    created: sessions.size,
    files: bodies.size,
    distinctIds: new Set(cards.map((card) => card.id)).size,
    readers: downloads.size,
    pending: states.map((state) => state.pending),
  });
  assert.deepEqual(errors, []);
  if (concurrent) assert.equal(arrivals.size, 2, '2つの保存要求が競合していません');
  assert.deepEqual(tickets, {});
  assert.equal(sessions.size, 1);
  assert.equal(bodies.size, 1, '模擬Drive上のグループは1件だけのはずです');
  assert.equal(cards.length, 1, '同じリンクは1件だけのはずです');
  assert.equal(downloads.size, 2, '両端末の読み戻しを確認できませんでした');
  for (const [i, state] of states.entries()) {
    assert.equal(state.rows.length, 1);
    assert.equal(state.pending, 0);
    assert.ok(state.last && state.last !== first[i].last);
    for (const key of ['id', 'url', 'title', 'memo', 'tags', 'updatedAt'])
      assert.deepEqual(state.rows[0][key], cards[0][key]);
  }
  return states;
}

async function restartSender(page) {
  const before = await readLocal(page);
  assert.equal(before.pending, 1);
  assert.equal(before.rows[0].memo, interruption.memo);
  assert.equal(before.waiting[0].id, before.rows[0].id);
  assert.equal(before.waiting[0].updatedAt, before.rows[0].updatedAt);
  await page.context().close();
  assert.ok(page.isClosed());

  // 端末側に何も書き戻さず、実際に残ったカードと同期待ちの版を比較する。
  const reopened = await openPage('A', 1280);
  await reopened.goto(site + base + 'inspect.html');
  assert.deepEqual(await readLocal(reopened), before);
  downloads.delete('A');
  await reopened.goto(site + base + 'index.html');
  await reopened.locator('.post-card .memo-text').filter({ hasText: interruption.memo }).waitFor();
  return reopened;
}

async function editMemo(page, value) {
  await page.locator('.post-card .memo-edit').click();
  const editor = page.locator('.memo-editor');
  await editor.locator('[name=memo]').fill(value);
  return editor.getByRole('button', { name: '保存', exact: true });
}

async function checkRecovery(a, b, when) {
  const first = await Promise.all([readLocal(a), readLocal(b)]);
  const original = first[0].rows[0].memo;
  let next = when === 'after' ? '応答が届かなかったメモ' : '送信前に切断したメモ';
  interruption = { when, memo: next, starts: 0, writes: 0 };
  const save = await editMemo(a, next);
  const start = Date.now();
  const [failed] = await Promise.all([a.waitForEvent('requestfailed', { timeout: 40000 }), save.click()]);
  assert.equal(failed.method(), 'PUT');
  assert.equal(failed.failure().errorText, 'net::ERR_INTERNET_DISCONNECTED');
  assert.equal(new URL(failed.url()).searchParams.has('upload_id'), when === 'after');
  await a.getByText('同期を確認してください', { exact: true }).first().waitFor({ state: 'attached' });
  const interrupted = await readLocal(a);
  assert.equal(interrupted.rows[0].memo, next);
  assert.equal(interrupted.pending, 1);
  const [pack] = bodies.values();
  assert.equal(pack.cards[0].memo, when === 'after' ? next : original);

  if (restart) {
    if (when === 'before') {
      // 未送信のまま追加の編集を保存。再起動後に初稿まで送信してしまわないか確認する。
      next += '　切断中の追記';
      interruption.memo = next;
      const update = await editMemo(a, next);
      await update.click();
      await a.locator('.post-card .memo-text').filter({ hasText: next }).waitFor();
      assert.equal(interruption.writes, 0);
    }
    a = await restartSender(a);
  }

  // 手動同期や画面の再読み込みは行わず、実時間で送信側の再試行と受信側の更新を待つ。
  await b.locator('.post-card .memo-text').filter({ hasText: next }).waitFor({ timeout: 85000 });
  const received = Date.now() - start;
  const states = await checkSynced(a, b, first, received);
  for (const state of states) assert.equal(state.rows[0].memo, next);
  assert.equal(interruption.writes, 1, '同じ内容の本文が再送されました');
  assert.equal(interruption.starts, when === 'after' ? 1 : 2);
  console.log({ cut: when, restart, receivedMs: received, recoveredMs: Date.now() - start });
  interruption = undefined;
  return a;
}

try {
  if (restart) profile = await mkdtemp(join(temporary, 'truefav-restart-'));
  const [a, b] = await Promise.all([openLibrary('A', 1280), openLibrary('B', 390)]);
  const inputs = await Promise.all((concurrent ? [a, b] : [a]).map(fillCard));
  const first = await Promise.all([readLocal(a), readLocal(b)]);
  const start = Date.now();
  await Promise.all(inputs.map((input) => input.click()));
  // 初回接続以降は再読み込みも同期ボタンの操作も行わない。
  for (const page of [a, b]) {
    const card = page.locator('.post-card').filter({ hasText: title });
    await card.waitFor({ timeout: 80000 });
    assert.equal(await card.locator('.page-title').getAttribute('href'), link);
    assert.equal(await page.locator('.post-card').count(), 1);
  }
  await checkSynced(a, b, first, Date.now() - start);
  if (recovery || restart) {
    const active = await checkRecovery(a, b, 'after');
    await checkRecovery(active, b, 'before');
  }
} finally {
  if (errors.length) console.error(errors);
  await Promise.all([sender?.close(), browser.close()]);
  if (profile) {
    if (dirname(profile) !== temporary || (await realpath(profile)) !== profile)
      throw new Error('Unexpected profile path');
    await rm(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 });
  }
}
