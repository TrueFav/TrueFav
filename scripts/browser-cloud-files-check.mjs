// node scripts/browser-cloud-files-check.mjs web-dist
// Web版の通常ビルドを使う。すべての通信を試験用レスポンスで置き換え、外部に接続しない。
import assert from 'node:assert/strict';
import { driveOriginals, privateItem } from './drive-originals-fixture.mjs';
import { readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const assets = await realpath(process.argv[2] || 'web-dist');
const app = 'https://file-cards.invalid';
const api = 'https://www.googleapis.com';
const clientId = 'fixture.apps.googleusercontent.com';
const address = 'qa@example.invalid';
const name = '観察ノート.txt';
const text = '架空の観測データだけを使います。';
const link = 'https://drive.google.com/file/d/item2/view';
const errors = [];
const originals = driveOriginals(text);
const { files, syncFolder } = originals;
let groupName;
const headers = { 'Access-Control-Allow-Origin': app, 'Access-Control-Expose-Headers': 'Location' };
function v2(item) {
  return {
    id: item.id,
    title: item.name,
    mimeType: item.mimeType,
    etag: '"test-' + item.id + '"',
    ...(item.pack && { downloadUrl: api + '/fixture-download/card' }),
  };
}

async function respond(route) {
  const request = route.request();
  const url = new URL(request.url());
  const path = url.pathname;
  const method = request.method();
  function json(value, extra = {}) {
    return route.fulfill({ headers: { ...headers, ...extra }, json: value });
  }
  if (url.origin === app) {
    if (path === '/index.html') {
      const page = await readFile(join(assets, 'index.html'), 'utf8');
      const head = '<meta name="truefav-google-client" content="' + clientId + '">';
      return route.fulfill({ contentType: 'text/html', body: page.replace('<head>', '<head>' + head) });
    }
    if (/^\/(?:manifest\.webmanifest|icons\/\d+\.png|assets\/[\w-]+\.(?:js|css))$/.test(path))
      return route.fulfill({ path: join(assets, path.slice(1)) });
  }
  assert.equal(url.origin, api);
  assert.equal(request.headers().authorization, 'Bearer fixture-only');
  // カードの自動同期が始まった場合も、v2とv3に同じ一覧を返す。
  if (path === '/drive/v2/files' && method === 'GET') {
    const query = url.searchParams.get('q');
    const parent = /^'([\w-]+)' in parents/.exec(query)?.[1];
    const title = /title = '([^']+)'/.exec(query)?.[1];
    assert.ok(parent);
    const items = [...files.values()].filter(
      (item) => item.parents.includes(parent) && (!title || item.name === title),
    );
    return json({ items: items.map(v2) });
  }
  if (path === '/drive/v2/files' && method === 'POST') {
    const metadata = request.postDataJSON();
    assert.ok(['posts', 'articles'].includes(metadata.title));
    assert.equal(metadata.parents[0].id, 'sync-truefav');
    return json(v2(syncFolder(metadata.title, metadata.parents[0].id)));
  }
  if (method === 'GET' && path === '/drive/v2/files/sync-card') return json(v2(files.get('sync-card')));
  if (method === 'GET' && path === '/fixture-download/card') return json(files.get('sync-card').pack);
  if (path === '/upload/drive/v2/files') {
    if (method === 'POST') {
      const metadata = request.postDataJSON();
      assert.equal(metadata.parents[0].id, 'sync-posts');
      assert.match(metadata.title, /^pack-v1-[0-3][0-9a-f]\.json$/);
      groupName = metadata.title;
      assert.ok(!files.has('sync-card'));
      return json({}, { Location: api + path + '?upload_id=card' });
    }
    if (method === 'PUT') {
      assert.equal(url.searchParams.get('upload_id'), 'card');
      const pack = request.postDataJSON();
      assert.equal(pack.format, 1);
      assert.equal(pack.name, groupName);
      assert.equal(pack.cards.length, 1);
      assert.deepEqual(pack.sources, []);
      const [card] = pack.cards;
      assert.match(card.id, /^web-[a-f0-9]{64}$/);
      assert.equal(card.url, link);
      assert.ok(!JSON.stringify(pack).includes(text));
      assert.equal(card.terms, undefined);
      assert.equal(card.sha256, undefined);
      const item = {
        ...privateItem,
        id: 'sync-card',
        name: pack.name,
        parents: ['sync-posts'],
        mimeType: 'application/json',
        pack,
      };
      files.set(item.id, item);
      return json(v2(item));
    }
  }
  return originals.serve(route, headers);
}

const browser = await chromium.launch({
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
});
try {
  const context = await browser.newContext({ offline: true, locale: 'ja-JP', serviceWorkers: 'block' });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', (error) => errors.push(error.message));
  await context.route(/^https?:/, (route) =>
    respond(route).catch((error) => {
      errors.push(error.message);
      return route.abort();
    }),
  );
  await page.goto(app + '/index.html');
  await page.locator('.empty-state').waitFor();
  // 新規コンテキストの架空オリジンにだけ、接続済みを表す試験データを用意する。
  await page.evaluate(
    async ({ clientId, address }) => {
      if (location.origin !== 'https://file-cards.invalid') throw new Error('Unexpected origin');
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open('truefav');
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      const tx = db.transaction('meta', 'readwrite');
      tx.objectStore('meta').put(
        {
          clientId,
          address,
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
    },
    { clientId, address },
  );
  await page.reload();
  await page.getByText('Google Driveに接続済み', { exact: true }).first().waitFor({ state: 'attached' });
  const modal = page.getByRole('dialog');
  const add = page.locator('.add-file');
  await add.click();
  const input = modal.locator('input[type=file]');
  const file = { name, mimeType: 'text/plain', buffer: Buffer.from(text) };
  await input.setInputFiles(file);
  await modal.getByRole('button', { name: 'Driveにアップロード' }).click();
  assert.equal(await modal.locator('[name=title]').inputValue(), '');
  assert.ok((await modal.innerText()).includes(address));
  const send = modal.getByRole('button', { name: 'Driveに保存して登録' });
  assert.equal(await send.isDisabled(), true);
  // 送信用にはファイル選択画面で明示的に選び直す。
  await page.evaluate(
    async ({ name, text }) => {
      const dir = await navigator.storage.getDirectory();
      const handle = await dir.getFileHandle(name, { create: true });
      const dest = await handle.createWritable();
      await dest.write(text);
      await dest.close();
      window.showOpenFilePicker = async () => [handle];
    },
    { name, text },
  );
  await modal.locator('.file-choice').click();
  await modal.locator('.picked-file .file-details').waitFor();
  assert.equal(originals.stats.originalCalls, 0);
  for (const [width, height] of [
    [360, 680],
    [1280, 720],
  ]) {
    await page.setViewportSize({ width, height });
    const box = await send.boundingBox();
    assert.ok(box && box.y >= 0 && box.y + box.height <= height && box.x + box.width <= width);
  }
  // 原本を送信する前にタグを検査し、入力を直すだけで同じファイルを登録できる。
  const tags = modal.locator('.draft-tags input[name=tags]');
  const excessive = 'あ'.repeat(81);
  await tags.fill(excessive);
  await send.click();
  await modal.locator('.toast.error').filter({ hasText: '80文字' }).waitFor();
  assert.equal(originals.stats.originalCalls, 0);
  assert.equal(await tags.inputValue(), excessive);
  assert.ok(await modal.locator('.picked-file .file-details').isVisible());
  await tags.fill('観測記録');
  // 原本送信とは別に、カードのグループを書き戻して照合するまで確認する。
  await Promise.all([page.waitForResponse(api + '/fixture-download/card', { timeout: 30000 }), send.click()]);
  await modal.waitFor({ state: 'hidden' });
  const card = page.locator('.post-card').filter({ hasText: name });
  await card.waitFor();
  assert.equal(await card.locator('.page-title').getAttribute('href'), link);
  assert.deepEqual(await card.locator('.card-tags .tag-pill').allTextContents(), ['観測記録']);
  assert.equal(originals.stats.uploads, 1);
  assert.equal(originals.stats.downloads, 0);
  await card.locator('.file-data-open').click();
  await modal.getByRole('button', { name: 'この端末から消す' }).click();
  await modal.waitFor({ state: 'hidden' });
  await card.locator('.file-data-open').click();
  assert.equal(originals.stats.downloads, 0);
  await modal.getByRole('button', { name: /Driveから作成/ }).click();
  await modal.waitFor({ state: 'hidden' });
  assert.equal(originals.stats.downloads, 1);
  await page.getByRole('checkbox', { name: 'ファイルの検索情報も使う' }).check();
  await page.getByRole('searchbox').fill('架空の観測');
  await page.locator('.post-grid:not([aria-busy="true"])').waitFor();
  await card.waitFor();
  assert.equal(originals.stats.uploads, 1);
  assert.equal(originals.stats.downloads, 1);
  assert.deepEqual(errors, []);
  console.log('PASS: private Drive upload, explicit read and search with simulated responses only');
} finally {
  if (errors.length) console.error(errors);
  await browser.close();
}
