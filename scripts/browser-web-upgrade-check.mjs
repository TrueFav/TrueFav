// 第1引数に更新前のWeb版を指定する。両版を同じループバックURLで順に配信し、
// 実際のサービスワーカーの切り替えと、端末内にある未送信のメモを検査する。
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { chromium } from 'playwright';

if (!process.argv[2]) throw Error('更新前のWeb版のフォルダーを指定してください。');

async function edition(directory) {
  const root = resolve(directory);
  const html = await readFile(resolve(root, 'index.html'), 'utf8');
  const worker = await readFile(resolve(root, 'sw.js'), 'utf8');
  const revision = /const cacheName = prefix \+ "([0-9a-f]+)"/.exec(worker)?.[1];
  const client = /<meta name="truefav-google-client" content="([^"]*)">/.exec(html)?.[1];
  const script = /<script [^>]*src="\.\/(assets\/index-[\w-]+\.js)"/.exec(html)?.[1];
  assert.ok(revision && client !== undefined && script, 'Web版の設定とキャッシュ識別子を確認してください。');
  return { root, html, revision, client, script };
}

const previous = await edition(process.argv[2]);
const candidate = await edition(process.env.TRUEFAV_WEB_BUILD || 'web-dist');
assert.notEqual(previous.revision, candidate.revision, '同じビルド同士では更新の検査はできません。');
if (previous.client && candidate.client) {
  assert.ok(previous.client === candidate.client, 'GoogleのWeb用IDが変わっています。');
} else {
  // ローカル用の空設定が含まれる場合だけ、配信するHTMLの中で両方を同じ架空IDにする。
  for (const build of [previous, candidate])
    build.html = build.html.replace(
      /(<meta name="truefav-google-client" content=")[^"]*/,
      '$1qa.apps.googleusercontent.com',
    );
  console.log('Google Web ID: fixture');
}

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};
let serving = previous;
const server = createServer(async (req, res) => {
  try {
    if (req.method !== 'GET' || req.headers.host !== server.address().address + ':' + server.address().port)
      throw Error();
    if (req.url === '/outside') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end('<!doctype html><title>Outside TrueFav</title>');
    }
    if (!/^\/app\/(?:(?:assets|icons)\/)?[\w-]+\.\w+$/.test(req.url)) throw Error();
    const name = req.url.slice('/app/'.length);
    const type = mime[extname(name)];
    if (!type) throw Error();
    const body = name === 'index.html' ? serving.html : await readFile(resolve(serving.root, name));
    // ローカルの試験では引き継ぎ用HTMLの配信だけを調べ、別の一覧や同期を起動しない。
    if (name === 'handoff.html') res.setHeader('Content-Security-Policy', "script-src 'none'");
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});

// ワーカーの登録とキャッシュは非同期。Promiseではなく待ち合わせた結果で判定する。
async function waitForWorker(page, condition, arg) {
  const deadline = Date.now() + 12000;
  do {
    if (await page.evaluate(condition, arg)) return;
    await sleep(50);
  } while (Date.now() < deadline);
  throw Error('サービスワーカーの更新を確認できませんでした。');
}

async function snapshot(page, seed = false) {
  return page.evaluate(async (seed) => {
    const key = 'truefav:sync-credentials';
    const read = (req) =>
      new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    const db = await read(indexedDB.open('truefav'));
    try {
      if (seed) {
        const tx = db.transaction('meta', 'readwrite');
        tx.objectStore('meta').put(
          {
            provider: 'googledrive',
            clientId: document.querySelector('meta[name=truefav-google-client]').content,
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
      const tx = db.transaction(['posts', 'pending', 'meta']);
      const data = await Promise.all([
        read(tx.objectStore('posts').getAll()),
        read(tx.objectStore('pending').getAll()),
        read(tx.objectStore('meta').get(key)),
      ]);
      const sync = data[2];
      if (sync?.sealedTokens) {
        const { version, iv, bytes } = sync.sealedTokens;
        if (
          'token' in sync ||
          'refreshToken' in sync ||
          version !== 1 ||
          !(iv instanceof Uint8Array) ||
          iv.length !== 12 ||
          !(bytes instanceof ArrayBuffer) ||
          bytes.byteLength <= 16
        )
          throw new Error('Invalid saved credential envelope');
        sync.sealedTokens = true;
      }
      return data;
    } finally {
      db.close();
    }
  }, seed);
}

const errors = [];
let browser;
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const scope = origin + '/app/';
  const url = scope + 'index.html';
  browser = await chromium.launch({
    headless: true,
    ...(process.env.TRUEFAV_CHROME
      ? { executablePath: process.env.TRUEFAV_CHROME }
      : { channel: process.platform === 'win32' ? 'chrome' : 'chromium' }),
    proxy: { server: 'http://127.0.0.1:1', bypass: '127.0.0.1' },
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  });
  const context = await browser.newContext({ locale: 'ja-JP' });
  context.setDefaultTimeout(12000);
  await context.route('**/*', (route) => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    errors.push('外部への通信が発生しました');
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.name));
  page.on('popup', () => errors.push('予期しない別ウィンドウが開きました'));
  const memo = '更新前の未送信メモ';
  const share = new URLSearchParams({ share: 'https://example.invalid/upgrade', title: '更新の試験' });
  await page.goto(url + '#' + share);
  await page.locator('#bookmark-form textarea[name=memo]').fill(memo);
  await page.locator('#bookmark-form').evaluate((form) => form.requestSubmit());
  const card = page.locator('.post-card').filter({ hasText: memo });
  await card.waitFor();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  // 旧版で認証期限を過ぎた状態を作る。接続は解除せず、ログイン操作も行わない。
  const before = await snapshot(page, true);
  await page.reload();
  await page.locator('.sync-pill.sync-error').waitFor();
  await card.waitFor();
  assert.equal(before[0].length, 1);
  assert.equal(before[0][0].memo, memo);
  assert.equal(before[1].length, 1);
  assert.equal(before[2].accountId, 'fixture-owner');
  assert.equal(before[2].token, 'fixture-only');
  delete before[2].token;
  before[2].sealedTokens = true;

  serving = candidate;
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.ready).update();
  });
  await waitForWorker(page, async () => (await navigator.serviceWorker.ready).waiting?.state === 'installed');
  assert.equal(await page.locator('script[type=module][src]').getAttribute('src'), './' + previous.script);
  // 旧ワーカーの制御下でも、引き継ぎの入口だけは配信中の新しいHTMLを取得する。
  const handoff = await context.newPage();
  const response = await handoff.goto(scope + 'handoff.html');
  assert.ok(response?.ok() && !response.fromServiceWorker());
  assert.equal(
    await handoff.locator('script[type=module][src]').getAttribute('src'),
    './' + candidate.script,
  );
  await handoff.close();
  // 古いタブを閉じる代わりに、同じ生成元のサービスワーカーの範囲外へ移る。
  // 新版が準備できたら回線を切り、残ったキャッシュだけで起動できることを確認する。
  await page.goto(origin + '/outside');
  await waitForWorker(
    page,
    async ({ scope, revision }) => {
      const reg = await navigator.serviceWorker.getRegistration(scope);
      const names = await caches.keys();
      return (
        reg?.active?.state === 'activated' &&
        !reg.waiting &&
        names.length === 1 &&
        names[0] === 'truefav:' + scope + ':' + revision
      );
    },
    { scope, revision: candidate.revision },
  );
  // 回線が復帰した後の再読み込みでも、操作なしに認証が始まらないことを調べる。
  for (const offline of [true, false]) {
    await context.setOffline(offline);
    const response = offline ? await page.goto(url) : await page.reload();
    assert.ok(response?.fromServiceWorker());
    assert.equal(await page.locator('script[type=module][src]').getAttribute('src'), './' + candidate.script);
    await page.locator('.sync-pill').filter({ hasText: 'Google Driveに再接続' }).waitFor();
    await card.waitFor();
    assert.ok(await page.evaluate(() => !sessionStorage.getItem('truefav:web-authorization')));
    assert.ok(isDeepStrictEqual(await snapshot(page), before), 'カード、送信待ち、接続設定が変化しました。');
  }
  await page.locator('.settings-button').click();
  await page.locator('#settings-tab-storage').click();
  await page.locator('.connection-status').filter({ hasText: 'fixture@example.invalid' }).waitFor();
  const button = page.locator('#provider-panel button[type=submit]');
  assert.equal(await button.innerText(), 'Google Driveに再接続');
  assert.ok(await button.isEnabled());
  assert.deepEqual(errors, []);
  console.log(
    'OK Web upgrade:',
    previous.revision,
    '->',
    candidate.revision,
    'handoff bypassed legacy cache, offline, pending note and expired Drive connection preserved',
  );
} finally {
  await browser?.close();
  server.close();
}
