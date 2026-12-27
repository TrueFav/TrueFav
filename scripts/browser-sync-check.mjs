import { launchFixture } from './extension-fixture.mjs';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';

// Actual bundled extension and rs.js; only the provider's HTTPS responses are
// replaced. A seeded fixture token skips the provider-specific authorization UI.
const profile = await mkdtemp(`${tmpdir()}/truefav-sync-check-`);
const extension = resolve(process.env.TRUEFAV_BUILD || 'dist');
const context = await launchFixture(profile, extension, { width: 1440, height: 1000 });
const errors = [];
let phase = 'startup';
context.on('page', (page) =>
  page.on('pageerror', (error) => errors.push({ phase, message: error.message, stack: error.stack })),
);
let revision = 1;
let providerRequests = 0;
let holdResponse;
const files = new Map();
const postId = '1900000000000000701';
const post = {
  id: postId,
  text: '実ブラウザで同期する投稿。',
  author: { name: '同期テスト', handle: 'sync_fixture' },
  url: `https://x.com/sync_fixture/status/${postId}`,
  postedAt: null,
  savedAt: '2026-10-30T01:00:00.000Z',
  updatedAt: '2026-10-30T01:00:00.000Z',
  kind: 'post',
  media: [],
  links: [],
  tags: ['この端末'],
  source: 'manual',
};
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, If-Match, If-None-Match',
  'Access-Control-Expose-Headers': 'ETag, Content-Type',
};
try {
  await context.route('https://provider.example.test/**', async (route) => {
    try {
      const request = route.request();
      const method = request.method();
      const path = new URL(request.url()).pathname.replace(/^\/storage\/alice\//, '');
      const headers = await request.allHeaders();
      const respond = (status, body = '', extra = {}) =>
        route.fulfill({ status, body, headers: { ...cors, ...extra } });
      if (method === 'OPTIONS') return respond(204);
      providerRequests++;
      assert.equal(headers.authorization, 'Bearer fixture-token');
      if (holdResponse) await holdResponse;
      const file = files.get(path);
      if (method === 'PUT') {
        if (
          (headers['if-none-match'] === '*' && file) ||
          (headers['if-match'] && headers['if-match'] !== `"${file?.revision}"`)
        )
          return respond(412);
        files.set(path, { value: JSON.parse(request.postData()), revision: ++revision });
        return respond(201, '', { ETag: `"${revision}"` });
      }
      assert.equal(method, 'GET');
      if (path.endsWith('/')) {
        if (headers['if-none-match'] === `"${revision}"`) return respond(304, '', { ETag: `"${revision}"` });
        const items = {};
        for (const [name, entry] of files)
          if (name.startsWith(path)) {
            const rest = name.slice(path.length),
              slash = rest.indexOf('/');
            const key = slash < 0 ? rest : rest.slice(0, slash + 1);
            items[key] = { ETag: String(slash < 0 ? entry.revision : revision) };
          }
        return respond(
          200,
          JSON.stringify({ '@context': 'http://remotestorage.io/spec/folder-description', items }),
          { ETag: `"${revision}"`, 'Content-Type': 'application/json' },
        );
      }
      if (!file) return respond(404);
      if (headers['if-none-match'] === `"${file.revision}"`)
        return respond(304, '', { ETag: `"${file.revision}"` });
      return respond(200, JSON.stringify(file.value), {
        ETag: `"${file.revision}"`,
        'Content-Type': 'application/json',
      });
    } catch (error) {
      errors.push(error.message);
      await route.fulfill({ status: 500, body: 'Fixture error', headers: cors });
    }
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const id = new URL(worker.url()).host;
  const page = await context.newPage();
  const appURL = `chrome-extension://${id}/index.html`;
  await page.goto(appURL);
  await page.locator('.empty-state .first-url').waitFor();
  assert.equal(providerRequests, 0);
  await page.evaluate(async (post) => {
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open('truefav', 1);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['posts', 'pending', 'meta'], 'readwrite');
      tx.objectStore('posts').put(post);
      tx.objectStore('pending').put({ id: post.id, updatedAt: post.updatedAt });
      tx.objectStore('meta').put(
        {
          provider: 'remotestorage',
          address: 'alice@provider.example.test',
          href: 'https://provider.example.test/storage/alice',
          authURL: 'https://provider.example.test/authorize',
          storageApi: 'draft-dejong-remotestorage-12',
          properties: {},
          token: 'fixture-token',
        },
        'truefav:sync-credentials',
      );
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, post);
  phase = 'credential restore and upload';
  await page.reload();
  await page.getByRole('button', { name: 'remoteStorageに接続済み' }).waitFor({ timeout: 30_000 });
  assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('fixture-token')), false);
  assert.deepEqual(files.get(`truefav/posts/${postId}.json`)?.value.tags, ['この端末']);
  const pendingCount = await page.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const open = indexedDB.open('truefav');
      open.onsuccess = () => resolve(open.result);
    });
    const count = await new Promise((resolve) => {
      const request = db.transaction('pending').objectStore('pending').count();
      request.onsuccess = () => resolve(request.result);
    });
    db.close();
    return count;
  });
  assert.equal(pendingCount, 0, 'uploaded version must be acknowledged');
  console.log(
    'PASS: bundled rs.js initializes in the real extension, uploads a pending post, and confirms persistence.',
  );

  phase = 'remote edit';
  const remote = files.get(`truefav/posts/${postId}.json`);
  files.set(`truefav/posts/${postId}.json`, {
    value: { ...remote.value, tags: ['別端末から更新'], updatedAt: '2099-01-01T00:00:00.000Z' },
    revision: ++revision,
  });
  await page.getByRole('button', { name: 'remoteStorageに接続済み' }).click();
  await page.getByRole('button', { name: '今すぐ同期', exact: true }).click();
  await page.getByText('別端末から更新', { exact: true }).first().waitFor({ timeout: 30_000 });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'remoteStorageに接続済み' }).waitFor();
  console.log('PASS: UI manual sync imports a remote edit into the local database and visible library.');

  phase = 'trash and restore';
  const waitForRemote = async (trashed) => {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      const record = files.get(`truefav/posts/${postId}.json`)?.value;
      if (record && Boolean(record.trashedAt) === trashed && !record.deletedAt) {
        assert.equal(record.text, post.text);
        assert.deepEqual(record.tags, ['別端末から更新']);
        return;
      }
      await page.waitForTimeout(100);
    }
    assert.fail('Remote trash state did not change to ' + trashed);
  };
  await page.getByRole('button', { name: 'この投稿を削除' }).click();
  await page.getByRole('button', { name: 'ゴミ箱に移す', exact: true }).click();
  await page.locator('.post-card').waitFor({ state: 'detached' });
  await waitForRemote(true);
  await page.locator('.trash-nav').click();
  await page.locator('.trash-row').getByText('復元', { exact: true }).click();
  await page.locator('.trash-row').waitFor({ state: 'detached' });
  await page.keyboard.press('Escape');
  await page.getByText(post.text, { exact: true }).waitFor();
  await waitForRemote(false);
  console.log('PASS: trash and restore sync while preserving the remote edit.');

  phase = 'standby tab';
  const standby = await context.newPage();
  await standby.goto(appURL);
  const connectedElsewhere = standby.getByRole('button', { name: '別のタブで接続済み', exact: true });
  await connectedElsewhere.waitFor();
  await standby.locator('.sync-tab-notice').waitFor();

  // 「同期中」は転送中だけ表示される。担当タブの通信を保留して通知を確かめ、完了まで待つ。
  await page.getByRole('button', { name: 'remoteStorageに接続済み' }).click();
  const pause = Promise.withResolvers();
  holdResponse = pause.promise;
  try {
    await page.getByRole('button', { name: '今すぐ同期', exact: true }).click();
    await standby.getByRole('button', { name: '別のタブで同期中', exact: true }).waitFor();
  } finally {
    holdResponse = undefined;
    pause.resolve();
  }
  await connectedElsewhere.waitFor();

  phase = 'owner handoff';
  const beforeHandoff = providerRequests;
  await page.close();
  await standby.getByRole('button', { name: 'remoteStorageに接続済み' }).waitFor({ timeout: 30_000 });
  assert.ok(providerRequests > beforeHandoff, '引き継いだタブが保存先を確認する');
  assert.ok(await standby.locator('.sync-tab-notice').isHidden());
  await standby.getByRole('button', { name: 'remoteStorageに接続済み' }).click();
  phase = 'disconnect';
  await standby.getByRole('button', { name: '接続を解除', exact: true }).click();
  await standby
    .locator('dialog .connection-status')
    .filter({ hasText: '現在はこの端末だけに保存' })
    .waitFor();
  await standby.keyboard.press('Escape');
  await standby.getByRole('button', { name: 'この端末に保存', exact: true }).waitFor();
  await standby.getByText(post.text, { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'PASS: a second tab stays standby, takes ownership on close, and disconnect preserves local posts; no page errors.',
  );
  console.log('Provider-specific OAuth screens are not covered by this fixture.');
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
