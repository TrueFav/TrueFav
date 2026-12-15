import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';

const { buildPages } = await import(new URL('../scripts/build-pages.mjs', import.meta.url).href);
const client = '1234-example.apps.googleusercontent.com';
const common = ['LICENSE.txt', 'ASSETS.md', 'index.html', 'viewer.js', 'style.css', 'icon.svg'];

async function workspace(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'truefav-pages-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test('Pages は毎回別のフォルダーを使い、デモには Google 接続用のコードや設定を含めない', async (t) => {
  const root = await workspace(t);
  const edit = await buildPages('edit', client, root);
  const drive = await buildPages('drive', client, root);
  const demo = await buildPages('demo', client, root);
  assert.equal(new Set([edit, drive, demo]).size, 3);
  for (const dir of [demo, drive, edit]) {
    const names = await readdir(dir);
    const expected = [...common];
    if (dir !== demo) expected.push('connect.js', 'drive.js');
    if (dir === edit) expected.push('editor.js', 'memo.js');
    assert.deepEqual(names.sort(), [...expected].sort());

    const html = await readFile(join(dir, 'index.html'), 'utf8');
    assert.doesNotMatch(html, /__CSP__|__CLIENT_ID__/);
    for (const [, name] of html.matchAll(/(?:src|href)="\.\/([^"]+)"/g)) assert.ok(names.includes(name));
    assert.ok(html.includes("default-src 'none'"));
    assert.equal(html.includes('<meta name="truefav-memo-edit" content="enabled"'), dir === edit);
    assert.equal(html.includes('https://www.googleapis.com/drive/v2/files/'), dir === edit);
    assert.equal(html.includes('https://www.googleapis.com/upload/drive/v2/files/'), dir === edit);
    if (dir === demo) {
      assert.doesNotMatch(html, /googleusercontent|googleapis|accounts\.google|connect-src/);
    } else {
      assert.ok(html.includes(client));
      assert.ok(html.includes('https://www.googleapis.com/drive/v3/files'));
    }
  }
});

test('Pages は接続設定の不備や不明なモードを公開用に書き出さない', async (t) => {
  const root = await workspace(t);
  for (const id of ['', '1234', 'client-secret', '"' + client, client + '.invalid']) {
    await assert.rejects(buildPages('drive', id, root));
    await assert.rejects(buildPages('edit', id, root));
  }
  await assert.rejects(buildPages('other', client, root));
  assert.deepEqual(await readdir(root), []);
});
