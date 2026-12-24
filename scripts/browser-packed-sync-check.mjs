// メインの同期を2つの独立したブラウザ領域で検証する。両方とも通信は禁止し、
// 保存先のAPI応答だけを模擬する。各呼び出しに固定の応答待ち時間を付けられる。
// node --import tsx scripts/browser-packed-sync-check.mjs googledrive 30000 80
// 末尾に migrate を付けると、個別形式で同期済みの端末からの自動移行を測る。
// resume は 0.21.1 の併存状態から移行中に削除の応答だけを失い、再起動で復帰する。
// resilience は同じ組への並行更新と、通信断・容量不足からの再起動を検証する。
// Dropboxは、試験用の複製で dropboxAppKey を packed-fixture にしてビルドする。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium } from 'playwright';
import { groupOf, packName, singleName } from '../src/lib/packed-format.ts';
import { normalizePost } from '../src/lib/validation.ts';

const [provider = 'googledrive', sizeText = '1024', delayText = '0', mode = 'fresh'] = process.argv.slice(2);
const size = Number(sizeText);
const delay = Number(delayText);
assert(['googledrive', 'dropbox'].includes(provider));
assert(['fresh', 'migrate', 'resume', 'resilience'].includes(mode));
assert(Number.isInteger(size) && size >= 3 && size <= 100_000);
assert(Number.isInteger(delay) && delay >= 0 && delay <= 2000);
const resume = mode === 'resume';
const resilience = mode === 'resilience';
const migrate = mode === 'migrate' || resume;
const google = provider === 'googledrive';
const site = 'https://packed.invalid';
const directory = process.env.TRUEFAV_WEB_BUILD || 'web-dist';
const clientId = google ? 'packed.apps.googleusercontent.com' : 'packed-fixture';
const html = (await readFile(join(directory, 'index.html'), 'utf8')).replace(
  '<head>',
  '<head><meta name="truefav-google-client" content="packed.apps.googleusercontent.com">',
);
const date = '2025-12-24T01:23:45.000Z';
const revised = '2026-01-04T12:34:56.000Z';
const changed = [0, Math.floor(size / 2), size - 1];
const cards = Array.from({ length: size }, (_, i) => {
  const url = 'https://notes.truefav.invalid/00000000-0000-4000-8000-' + String(i).padStart(12, '0');
  return normalizePost({
    kind: 'bookmark',
    id: 'web-' + createHash('sha256').update(url).digest('hex'),
    url,
    title: '栞' + i,
    text: '',
    memo: '喫茶店の記録 ' + i,
    tags: ['港町'],
    updatedAt: date,
    savedAt: date,
  });
});
const ordered = cards.map((card) => card.id).sort();
// 通常の回帰試験は全件の内容を比較する。大規模な計測では全IDと変更対象3件を検査する。
const inspected = size <= 1024 ? cards.map((_, i) => i) : changed;
const sample = changed.map((index) => cards[index].id);
const errors = [];
const files = new Map();
const byId = new Map();
const retired = new Set();
const readVersions = new Set();
const headers = {
  'Access-Control-Allow-Origin': site,
  'Access-Control-Expose-Headers': 'Location, Dropbox-API-Result',
};
let stats;
let revision = 0;
let fileNumber = 0;

function send(route, data, extra = {}, status = 200) {
  stats.responseBytes += Buffer.byteLength(JSON.stringify(data));
  return route.fulfill({ headers: { ...headers, ...extra }, json: data, status });
}

function store(name, request) {
  assert.match(name, /^[a-z0-9._-]+\.json$/);
  const body = request.postDataJSON();
  const bytes = request.postDataBuffer().length;
  stats.writes++;
  stats.sentBytes += bytes;
  assert(
    ['seed', 'interrupt', 'edit', 'parallel', 'retry'].includes(stats.step),
    '受信側で書き込みが発生しました',
  );
  return remember(name, body, bytes);
}

function remember(name, body, bytes) {
  const id = files.get(name)?.id ?? 'file-' + ++fileNumber;
  const rev = (++revision).toString(16).padStart(12, '0');
  const file = { id, name, body, bytes, rev };
  files.set(name, file);
  byId.set(id, file);
  return file;
}

function download(route, current, extra) {
  stats.reads++;
  readVersions.add(current.rev);
  return send(route, current.body, extra);
}

function currentPacks() {
  return [...files.values()].filter((file) => packName.test(file.name));
}

// 最初の削除要求の時点で、全件を新形式から読めることを確認する。
function checkReadback() {
  const copies = new Map();
  for (const file of currentPacks()) {
    assert(readVersions.has(file.rev), '読み戻し前に個別ファイルを削除しました');
    for (const card of file.body.cards) {
      assert.equal(file.name, groupOf(card.id));
      assert(!copies.has(card.id));
      copies.set(card.id, card);
    }
  }
  assert.equal(copies.size, size);
  for (const card of cards) assert.deepEqual(copies.get(card.id), card);
}

function retire(route, file, response) {
  assert(migrate && ['seed', 'interrupt'].includes(stats.step));
  assert.match(file.name, singleName);
  assert.equal(file.name, file.body.id + '.json');
  assert(!retired.has(file.name));
  if (!retired.size) checkReadback();
  // 同時に送られた残りの削除要求も通信断の影響を受ける。
  if (stats.step === 'interrupt' && retired.size) return route.abort('internetdisconnected');
  assert(files.delete(file.name));
  assert(byId.delete(file.id));
  retired.add(file.name);
  stats.retired++;
  if (stats.step === 'interrupt') return route.abort('internetdisconnected');
  return send(route, response);
}

const drive = 'https://www.googleapis.com';
const folders = [
  ['base', 'remotestorage', 'root'],
  ['library', 'truefav', 'base'],
  ['cards', 'posts', 'library'],
  ['articles', 'articles', 'library'],
].map(([id, title, parent]) => ({
  id,
  title,
  parent,
  mimeType: 'application/vnd.google-apps.folder',
  etag: '"folder"',
}));
const tickets = {};
const sessions = new Map();
let fault,
  collisions = 0,
  rejections = 0;
// 同じ版を取得済みの2端末を送信直前で待ち合わせ、先に確定した版を後から上書きさせない。
let gate;
async function raceOrFail(route, name, expected) {
  if (!resilience || !expected) return false;
  if (fault) {
    rejections++;
    if (fault === 'offline') await route.abort('internetdisconnected');
    else if (google)
      await send(route, { error: { errors: [{ reason: 'storageQuotaExceeded' }], code: 403 } }, {}, 403);
    else
      await send(
        route,
        { error: { '.tag': 'insufficient_space' }, error_summary: 'insufficient_space/' },
        {},
        507,
      );
    return true;
  }
  if (gate?.name === name) {
    const wait = gate;
    if (++wait.count === 2) {
      gate = undefined;
      wait.release();
    } else {
      await Promise.race([wait.ready, pause(25000, undefined, { ref: false })]);
      assert.equal(wait.count, 2, '両端末が送信するまで待ちました');
    }
  }
  if (files.get(name)?.rev === expected) return false;
  collisions++;
  if (google) await send(route, { error: { code: 412 } }, {}, 412);
  else
    await send(
      route,
      {
        error: { '.tag': 'path', path: { '.tag': 'conflict', conflict: { '.tag': 'file' } } },
        error_summary: 'path/conflict/file/',
      },
      {},
      409,
    );
  return true;
}
let session = 0;

function driveFile(file) {
  return {
    id: file.id,
    parent: 'cards',
    title: file.name,
    mimeType: 'application/json',
    etag: '"' + file.rev + '"',
    fileSize: String(file.bytes),
    downloadUrl: drive + '/media/' + file.id,
  };
}

// Drive の新規作成は親フォルダーでの予約、同名検索、送信開始、本文送信を区別する。
async function googleResponse(route, url, request) {
  assert.equal(url.origin, drive);
  const path = url.pathname;
  const method = request.method();
  if (path === '/drive/v3/files/cards') {
    if (method === 'PATCH') {
      for (const [key, value] of Object.entries(request.postDataJSON().appProperties)) {
        assert.match(key, /^tfq1-/);
        if (value === null) delete tickets[key];
        else tickets[key] = value;
      }
    } else assert.equal(method, 'GET');
    return send(route, {
      id: 'cards',
      name: 'posts',
      mimeType: folders[0].mimeType,
      ownedByMe: true,
      shared: false,
      trashed: false,
      appProperties: tickets,
    });
  }
  if (path === '/drive/v3/files') {
    const name = /^trashed = false and 'cards' in parents and name = '([\w.-]+)'$/.exec(
      url.searchParams.get('q'),
    )?.[1];
    assert(name);
    return send(route, { files: files.has(name) ? [{ id: files.get(name).id }] : [] });
  }
  if (path === '/drive/v2/files') {
    const parent = /^'(\w+)' in parents/.exec(url.searchParams.get('q'))?.[1];
    assert(parent);
    if (parent !== 'cards') return send(route, { items: folders.filter((f) => f.parent === parent) });
    const start = Number(url.searchParams.get('pageToken') || 0);
    const rows = [...files.values()].slice(start, start + 1000).map((file) => {
      const item = driveFile(file);
      delete item.downloadUrl;
      return item;
    });
    stats.lists++;
    return send(route, {
      items: rows,
      ...(start + 1000 < files.size && { nextPageToken: String(start + 1000) }),
    });
  }
  const current = byId.get(path.split('/').at(-1));
  if (method === 'PATCH') {
    assert(current);
    assert.equal(path, '/drive/v2/files/' + current.id);
    assert.deepEqual(request.postDataJSON(), { labels: { trashed: true } });
    assert.equal(request.headers()['if-match'], driveFile(current).etag);
    return retire(route, current, { id: current.id, title: current.name, labels: { trashed: true } });
  }
  if (method === 'GET') {
    assert(current);
    if (path === '/media/' + current.id) return download(route, current);
    assert.equal(path, '/drive/v2/files/' + current.id);
    return send(route, driveFile(current));
  }
  assert.equal(path, '/upload/drive/v2/files' + (current ? '/' + current.id : ''));
  const id = url.searchParams.get('upload_id');
  if (id) {
    assert.equal(method, 'PUT');
    const { name, rev } = sessions.get(id);
    assert(name);
    sessions.delete(id);
    if (await raceOrFail(route, name, rev)) return;
    return send(route, driveFile(store(name, request)));
  }
  const body = request.postDataJSON();
  if (current) {
    assert.equal(method, 'PUT');
    assert.equal(request.headers()['if-match'], driveFile(current).etag);
  } else {
    assert.equal(method, 'POST');
    assert.equal(body.parents[0].id, 'cards');
    assert(!files.has(body.title));
  }
  sessions.set(String(++session), { name: current?.name ?? body.title, rev: current?.rev });
  return send(route, {}, { Location: drive + path + '?uploadType=resumable&upload_id=' + session });
}

const parent = '/remotestorage/truefav/posts';
function dropboxFile(file) {
  const path = parent + '/' + file.name;
  return {
    '.tag': 'file',
    id: 'id:' + file.id,
    name: file.name,
    path_lower: path,
    path_display: path,
    size: file.bytes,
    rev: file.rev,
    client_modified: date,
    server_modified: date,
  };
}

async function dropboxResponse(route, url, request) {
  const path = url.pathname;
  const content = url.origin === 'https://content.dropboxapi.com';
  if (!content) assert.equal(url.origin, 'https://api.dropboxapi.com');
  const args = content ? JSON.parse(request.headers()['dropbox-api-arg']) : request.postDataJSON();
  if (path === '/2/files/list_folder/get_latest_cursor') return send(route, { cursor: 'delta-end' });
  if (path === '/2/files/list_folder' || path === '/2/files/list_folder/continue') {
    if (args.path === '/remotestorage/truefav/articles')
      return send(route, { entries: [], cursor: 'articles-end', has_more: false });
    if (args.cursor === 'delta-end')
      return send(route, { entries: [], cursor: 'delta-end', has_more: false });
    const delta = args.cursor ? args.cursor.startsWith('delta-') : args.recursive;
    if (!args.cursor) assert.equal(args.path, delta ? '/remotestorage' : parent);
    const start = args.cursor ? Number(args.cursor.split('-')[1]) : 0;
    const more = start + 1000 < files.size;
    stats.lists++;
    return send(route, {
      entries: [...files.values()].slice(start, start + 1000).map(dropboxFile),
      cursor: (delta ? 'delta-' : 'posts-') + (more ? start + 1000 : 'end'),
      has_more: more,
    });
  }
  const name = args.path.slice(parent.length + 1);
  assert.equal(args.path, parent + '/' + name);
  const current = files.get(name);
  if (path === '/2/files/delete_v2') {
    assert(!content && current);
    assert.equal(request.method(), 'POST');
    assert.deepEqual(args, { path: parent + '/' + name, parent_rev: current.rev });
    return retire(route, current, { metadata: dropboxFile(current) });
  }
  if (path === '/2/files/get_metadata') {
    if (current) return send(route, dropboxFile(current));
    return send(
      route,
      { error: { '.tag': 'path', path: { '.tag': 'not_found' } }, error_summary: 'path/not_found/' },
      {},
      409,
    );
  }
  assert(content);
  if (path === '/2/files/download') {
    assert(current);
    return download(route, current, { 'Dropbox-API-Result': JSON.stringify(dropboxFile(current)) });
  }
  assert.equal(path, '/2/files/upload');
  assert.equal(args.autorename, false);
  assert.equal(args.strict_conflict, true);
  if (await raceOrFail(route, name, args.mode?.update)) return;
  assert.deepEqual(args.mode, current ? { '.tag': 'update', update: current.rev } : { '.tag': 'add' });
  return send(route, dropboxFile(store(name, request)));
}

async function respond(route) {
  const request = route.request();
  const url = new URL(request.url());
  const path = url.pathname;
  if (url.origin === site) {
    if (path === '/park') return route.fulfill({ contentType: 'text/html', body: '' });
    if (path === '/index.html') return route.fulfill({ contentType: 'text/html', body: html });
    assert.match(path, /^\/(manifest\.webmanifest|icons\/\d+\.png|assets\/[\w-]+\.(js|css))$/);
    return route.fulfill({ path: join(directory, path.slice(1)) });
  }
  assert.equal(request.headers().authorization, 'Bearer test-only');
  stats.requests++;
  if (delay) await pause(delay);
  return google ? googleResponse(route, url, request) : dropboxResponse(route, url, request);
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.TRUEFAV_CHROME,
  proxy: { server: 'http://127.0.0.1:1' },
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
});

async function prepare() {
  const context = await browser.newContext({
    offline: true,
    serviceWorkers: 'block',
    locale: 'ja-JP',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  await context.route('**/*', (route) =>
    respond(route).catch((error) => {
      errors.push(error.message);
      return route.abort();
    }),
  );
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const stages = (window.stages = []);
    new MutationObserver(() => {
      const label = document.querySelector('.sync-pill')?.textContent;
      if (label && label !== stages.at(-1)?.[0]) stages.push([label, Math.round(performance.now())]);
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  await page.goto(site + '/index.html');
  await page.locator('.empty-state').waitFor();
  await page.goto(site + '/park');
  await page.evaluate(
    async (data) => {
      if (location.origin !== 'https://packed.invalid') throw Error('模擬環境だけで実行できます');
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open('truefav');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction('meta', 'readwrite');
      const meta = tx.objectStore('meta');
      meta.put(
        {
          provider: data.provider,
          clientId: data.clientId,
          address: 'packed@example.invalid',
          accountId: 'simulated',
          token: 'test-only',
          expiresAt: Date.now() + 3600000,
        },
        'truefav:sync-credentials',
      );
      await new Promise((ok, fail) => {
        tx.oncomplete = ok;
        tx.onabort = () => fail(tx.error);
      });
      db.close();
    },
    { provider, clientId },
  );
  return page;
}

// 実際の投稿や個人のアカウントを使わず、この試験専用の端末データを用意する。
async function populate(page, items, editing = false) {
  await page.evaluate(
    async ({ items, editing }) => {
      const db = await new Promise((ok, fail) => {
        const req = indexedDB.open('truefav');
        req.onsuccess = () => ok(req.result);
        req.onerror = () => fail(req.error);
      });
      const tx = db.transaction(['posts', 'pending'], 'readwrite');
      const posts = tx.objectStore('posts'),
        pending = tx.objectStore('pending');
      for (const item of items) {
        const version = { id: item.id, updatedAt: item.updatedAt };
        if (!editing) {
          posts.add(item);
          pending.put(version);
        } else {
          const old = posts.get(item.id);
          old.onsuccess = () => {
            const { memo, updatedAt, tags } = old.result;
            posts.put(item);
            pending.put({ ...version, memoBase: { memo, updatedAt, tags } });
          };
        }
      }
      await new Promise((ok, fail) => {
        tx.oncomplete = ok;
        tx.onabort = () => fail(tx.error);
      });
      db.close();
    },
    { items, editing },
  );
}

// 個別同期を終えた端末の照合記録を、架空のクラウドに置いた版から作る。
async function seedReceipts(page) {
  const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const account = hash([provider, clientId, 'packed@example.invalid', 'simulated']);
  const rows = cards.map((card) => {
    const file = files.get(card.id + '.json');
    return [card.id, { revision: file.rev, digest: hash(card), ...(google && { file: file.id }) }];
  });
  await page.evaluate(async (text) => {
    const db = await new Promise((ok, fail) => {
      const req = indexedDB.open('truefav');
      req.onsuccess = () => ok(req.result);
      req.onerror = () => fail(req.error);
    });
    const tx = db.transaction(['meta', 'pending'], 'readwrite');
    tx.objectStore('pending').clear();
    tx.objectStore('meta').put(JSON.parse(text), 'truefav:card-versions-v1');
    await new Promise((ok, fail) => {
      tx.oncomplete = ok;
      tx.onabort = () => fail(tx.error);
    });
    db.close();
  }, JSON.stringify({ account, rows }));
}

// 旧版が生成したグループと個別ファイルの組み合わせを現行のエンコーダーに依存せず用意する。
function seedMixedFiles() {
  for (const [name, group] of Map.groupBy(cards, (card) => groupOf(card.id))) {
    const sorted = group.sort((a, b) => (a.id < b.id ? -1 : 1));
    const sources = sorted.map(({ id }) => {
      const file = files.get(id + '.json');
      return [id, file.rev, google ? file.id : null];
    });
    const body = { format: 1, name, cards: sorted, sources };
    body.digest = createHash('sha256').update(JSON.stringify(body)).digest('hex');
    remember(name, body, Buffer.byteLength(JSON.stringify(body)));
  }
}

// 通信エラー時は、次の起動で送信し直せることまで調べる。
async function failedWrite(page, item, cause) {
  await populate(page, [item], true);
  fault = cause;
  const prior = rejections;
  await runSync(page, cause);
  assert(rejections > prior);
  fault = undefined;
  await page.goto(site + '/park');
  const change = await page.evaluate(async (id) => {
    const read = (request) =>
      new Promise((ok, fail) => {
        request.onsuccess = () => ok(request.result);
        request.onerror = () => fail(request.error);
      });
    const db = await read(indexedDB.open('truefav'));
    try {
      const t = db.transaction(['posts', 'pending']);
      return await Promise.all([
        read(t.objectStore('posts').get(id)),
        read(t.objectStore('pending').get(id)),
      ]);
    } finally {
      db.close();
    }
  }, item.id);
  assert.deepEqual(change[0], item);
  assert.equal(change[1]?.id, item.id);
  console.log('PASS', cause, 'preserved pending edit');
}

async function checkResilience(sender, receiver, packs) {
  const target = packs.find((p) => p.body.cards.length >= 2);
  assert(target);
  const [a, b] = target.body.cards.map((c) => cards.findIndex((x) => x.id === c.id));
  for (const i of [a, b])
    cards[i] = { ...cards[i], updatedAt: '2026-01-05T01:00:00.000Z', memo: '同時編集 ' + i };
  await populate(sender, [cards[a]], true);
  await populate(receiver, [cards[b]], true);
  const barrier = { name: target.name, count: 0 };
  barrier.ready = new Promise((ok) => (barrier.release = ok));
  gate = barrier;
  await Promise.all(
    [sender, receiver].map(async (page) => {
      await runSync(page, 'parallel');
      await page.goto(site + '/park');
    }),
  );
  assert.equal(barrier.count, 2);
  assert.equal(collisions, 1);
  // APIによって競合を同じセッションで再試行する場合と再起動で回復する場合を両方確認。
  for (const device of [sender, receiver]) {
    await runSync(device, 'retry');
    await device.goto(site + '/park');
  }
  const checkAll = () => {
    const actual = new Map(currentPacks().flatMap((p) => p.body.cards.map((c) => [c.id, c])));
    assert.equal(actual.size, cards.length);
    for (const card of cards) assert.deepEqual(actual.get(card.id), card);
  };
  checkAll();
  for (const [i, cause] of [
    [a, 'offline'],
    [b, 'quota'],
  ]) {
    const item = { ...cards[i], updatedAt: '2026-01-06T01:00:00.000Z', memo: '再送 ' + cause };
    await failedWrite(sender, item, cause);
    checkAll();
    cards[i] = item;
    await measure(sender, 'retry');
    checkAll();
    await measure(receiver, 'receive');
  }
  // 両端末で全レコードの内容を照合。全件を一度にブラウザから取り出さない。
  const map = new Map(cards.map((c) => [c.id, c]));
  for (const page of [sender, receiver]) {
    for (let i = 0; i < size; i += 1000) {
      const rows = await page.evaluate(async (offset) => {
        const read = (request) =>
          new Promise((ok, fail) => {
            request.onsuccess = () => ok(request.result);
            request.onerror = () => fail(request.error);
          });
        const db = await read(indexedDB.open('truefav'));
        try {
          return await read(
            db.transaction('posts').objectStore('posts').getAll(IDBKeyRange.lowerBound(offset), 1000),
          );
        } finally {
          db.close();
        }
      }, ordered[i]);
      const expected = ordered.slice(i, i + 1000).map((id) => map.get(id));
      assert.deepEqual(rows, expected);
    }
  }
  console.log('PASS parallel, offline, quota and full verification on two devices', size);
}

async function runSync(page, step) {
  stats = { step, requests: 0, writes: 0, retired: 0, reads: 0, lists: 0, sentBytes: 0, responseBytes: 0 };
  await page.goto(site + '/index.html');
  await page.waitForFunction(
    () => window.stages.some(([state]) => /接続済み|同期を確認|再接続/.test(state)),
    null,
    // 旧版の個別ファイルの片付けは件数分の応答待ち時間が掛かる。
    { polling: 100, timeout: 240000 + (migrate && step === 'seed' ? size * delay : 0) },
  );
  const stages = await page.evaluate(() => window.stages);
  const [label, finishedMs] = stages.at(-1);
  assert.deepEqual(errors, []);
  const full = stages.find(([state]) => state.includes('全件照合'));
  assert(full);
  if (fault) assert(!label.includes('接続済み'));
  return { label, finishedMs, full };
}

async function measure(page, step) {
  const { label, finishedMs, full } = await runSync(page, step);
  if (step === 'interrupt') {
    assert(!label.includes('接続済み'), '削除結果を確認する前に同期を完了しました');
    assert.equal(retired.size, 1);
    assert.equal([...files.keys()].filter((name) => singleName.test(name)).length, size - 1);
    await page.goto(site + '/park');
    return;
  }
  if (!label.includes('接続済み')) {
    await page.locator('.sync-pill').evaluate((button) => button.click());
    const timeout = await page
      .getByText(/時間切れになりました/)
      .first()
      .textContent({ timeout: 2000 })
      .catch(() => null);
    throw Error(label + ' ' + (timeout ?? ''));
  }
  await page.goto(site + '/park');

  const result = await page.evaluate(
    async (ids) => {
      const read = (req) =>
        new Promise((ok, fail) => {
          req.onsuccess = () => ok(req.result);
          req.onerror = () => fail(req.error);
        });
      const db = await read(indexedDB.open('truefav'));
      try {
        const tx = db.transaction(['posts', 'pending', 'meta']);
        const posts = tx.objectStore('posts');
        const [keys, pending, last, samples] = await Promise.all([
          read(posts.getAllKeys()),
          read(tx.objectStore('pending').count()),
          read(tx.objectStore('meta').get('truefav:last-sync')),
          Promise.all(ids.map((id) => read(posts.get(id)))),
        ]);
        return { keys, pending, last, samples };
      } finally {
        db.close();
      }
    },
    inspected.map((i) => cards[i].id),
  );
  assert.equal(result.keys.length, size);
  assert(result.keys.every((id, i) => id === ordered[i]));
  assert.equal(result.pending, 0);
  assert(result.last);
  assert.deepEqual(
    result.samples,
    inspected.map((i) => cards[i]),
  );
  const report = { ...stats, files: files.size, finishedMs, checkMs: finishedMs - full[1] };
  console.log(JSON.stringify(report));
  return report;
}

try {
  console.log(
    JSON.stringify({
      provider,
      mode,
      size,
      delayMs: delay,
      version: JSON.parse(await readFile('package.json', 'utf8')).version,
    }),
  );
  if (migrate) {
    for (const card of cards) remember(card.id + '.json', card, Buffer.byteLength(JSON.stringify(card)));
  }
  if (resume) seedMixedFiles();
  const sender = await prepare();
  const receiver = await prepare();
  for (let i = 0; i < cards.length; i += 1000) await populate(sender, cards.slice(i, i + 1000));
  if (migrate) await seedReceipts(sender);
  if (resume) await measure(sender, 'interrupt');
  const initial = await measure(sender, 'seed');
  const packs = currentPacks();
  assert(packs.length > 0 && packs.length <= 64);
  assert.equal(initial.files, packs.length);
  assert.equal(retired.size, migrate ? size : 0);
  assert.equal(initial.retired, resume ? size - 1 : retired.size);
  if (!resume) assert.equal(initial.writes, packs.length * (migrate ? 2 : 1));
  if (!migrate) assert.equal(initial.reads, packs.length);
  for (const { body, rev } of packs) {
    assert.equal(body.format, 1);
    assert.deepEqual(body.sources, []);
    assert(readVersions.has(rev));
  }
  assert.deepEqual(packs.flatMap((file) => file.body.cards.map((card) => card.id)).sort(), ordered);
  const restore = await measure(receiver, 'restore');
  assert.equal(restore.reads, packs.length);
  assert.equal((await measure(receiver, 'unchanged')).reads, 0);
  for (const i of changed) cards[i] = { ...cards[i], updatedAt: revised, memo: '変更後 ' + i };
  await populate(
    sender,
    changed.map((i) => cards[i]),
    true,
  );
  const edit = await measure(sender, 'edit');
  const affected = packs.filter((file) => file.body.cards.some((card) => sample.includes(card.id)));
  const rewritten = packs.filter((file) => files.get(file.name)?.rev !== file.rev);
  assert.deepEqual(rewritten, affected);
  assert.equal(edit.writes, affected.length);
  assert.equal(edit.files, packs.length);
  const receive = await measure(receiver, 'receive');
  assert.equal(receive.reads, affected.length);
  assert.equal(receive.writes, 0);
  if (resilience) await checkResilience(sender, receiver, currentPacks());
  assert.equal(Object.keys(tickets).length, 0);
  assert.equal(sessions.size, 0);
  console.log('PASS');
} catch (error) {
  console.error(JSON.stringify({ stats, errors: errors.slice(0, 3) }));
  throw error;
} finally {
  await browser.close();
}
