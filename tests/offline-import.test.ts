import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { restoreBackup, verifyBackup } from '../src/lib/backup';
import { currentLanguage, languages, setLanguage } from '../src/lib/i18n';
import { createShortcutStore } from '../src/lib/library-shortcuts';
import { extractOfflineBackup } from '../src/lib/offline-import';
import { writeOfflineHtml } from '../src/lib/offline-viewer';
import { listPosts, saveBookmark, saveNote } from '../src/lib/repository';
import { UserError } from '../src/lib/user-error';
import { attached } from './image-fixture';

async function fresh() {
  assert.equal(indexedDB, memory);
  await new Promise<void>((resolve, reject) => {
    const request = memory.deleteDatabase('truefav');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

async function exportHtml() {
  const parts: Blob[] = [];
  await writeOfflineHtml(
    async (block) => {
      parts.push(block);
    },
    undefined,
    { includeShortcuts: true },
  );
  return new Blob(parts).text();
}

test('5言語のオフラインHTMLを別言語で読み、空の一覧・BOM・CRLFを扱える', async (t) => {
  await fresh();
  const previous = currentLanguage();
  t.after(() => setLanguage(previous));

  for (const lang of Object.keys(languages)) {
    setLanguage(lang);
    const html = await exportHtml();
    setLanguage(lang === 'ja' ? 'en' : 'ja');
    const file = await extractOfflineBackup(new Blob(['\uFEFF', html.replaceAll('\n', '\r\n')]));
    assert.equal((await verifyBackup(file)).count, 0);
  }
});

test('オフラインHTMLの無題メモを別言語で復元しても、タイトルに本文や種類名を補わない', async (t) => {
  await fresh();
  t.after(fresh);
  const previous = currentLanguage();
  t.after(() => setLanguage(previous));
  setLanguage('ja');
  const draft = await saveNote({ memo: '## 本文の見出し\n- [x] 準備' });
  const named = await saveNote({ title: 'メモ', memo: '名前を付けたもの' });
  const html = await exportHtml();
  await fresh();
  setLanguage('en');
  await restoreBackup(await extractOfflineBackup(new Blob([html])));
  const posts = await listPosts();
  assert.deepEqual(
    posts.find((post) => post.id === draft.id),
    { ...draft, title: '' },
  );
  assert.deepEqual(
    posts.find((post) => post.id === named.id),
    named,
  );
});

test('複数ブロックのHTMLからメモ・画像・記事・検索条件を復元し、確認の取り消しでは保存しない', async (t) => {
  await fresh();
  t.after(fresh);
  const literal = '</pre><script>untrusted()</script> &lt; &amp; &#60; & < 🍵\n\u2028';
  const memo = literal + 'あ&<🍵'.repeat(15000);
  const draft = { url: 'https://example.org/book', title: '図書館', text: '概要' };
  const article = { text: literal + '日本語'.repeat(12000), truncated: false };
  const saved = await saveBookmark({ ...draft, memo, attachments: attached() }, 'capture', article);
  for (let i = 0; i < 32; i++) await saveBookmark({ ...draft, url: draft.url + i });
  const shortcuts = createShortcutStore(false);
  await shortcuts.change({ type: 'save', name: '検索', query: { text: literal } });
  await shortcuts.change({ type: 'pin', tag: '本', pinned: true });
  const html = await exportHtml();
  await fresh();

  // 入力ファイルの全体を文字列やバイト列として一括取得しない。
  const input = new Blob([html]);
  t.mock.method(input, 'text', assert.fail);
  t.mock.method(input, 'arrayBuffer', assert.fail);
  const file = await extractOfflineBackup(input);
  assert.equal(
    await restoreBackup(file, (stats) => {
      assert.deepEqual(stats, { count: 33, articles: 1, shortcuts: { searches: 1, pinned: 1 } });
      return false;
    }),
    undefined,
  );
  assert.deepEqual(await listPosts(), []);
  assert.deepEqual(await shortcuts.load(), { searches: [], pinned: [] });
  assert.deepEqual(await restoreBackup(file), {
    imported: 33,
    restored: 1,
    skipped: 0,
    shortcuts: { searches: 1, pinned: 1 },
  });
  const restored = (await listPosts()).find((item) => item.id === saved.id)!;
  assert.equal(restored.memo, memo);
  assert.deepEqual(restored.attachments, saved.attachments);
  assert.equal((await shortcuts.load()).searches[0].query.text, literal);
});

test('閲覧用のコードや外部リンクを実行せず、データ欄の外を復元対象にしない', async (t) => {
  await fresh();
  const html = await exportHtml();
  const modified = html.replace(
    /<script>[\s\S]*?<\/script>/,
    '<img src="https://example.invalid/"><script>fetch("https://example.invalid/")</script>',
  );
  assert.notEqual(modified, html);
  const fetch = t.mock.method(globalThis, 'fetch', assert.fail);
  const file = await extractOfflineBackup(new Blob([modified]));
  assert.equal(fetch.mock.callCount(), 0);
  assert.doesNotMatch(await file.text(), /<script>|example\.invalid/);
  assert.equal((await verifyBackup(file)).count, 0);
});

const start = '<div hidden id="data">\n';
function block(text: string) {
  const hash = createHash('sha256').update(text).digest('base64');
  return '<pre hidden data-hash="' + hash + '">' + text + '</pre>\n';
}

test('他のHTML・欠損・検査値の不一致・不正なエスケープ・AI共有用のヘッダーを拒否する', async (t) => {
  await fresh();
  const previous = currentLanguage();
  t.after(() => setLanguage(previous));
  setLanguage('ja');
  const html = await exportHtml();
  const [header, end] = html.match(/<pre hidden data-hash="[^"]+">[^<]+<\/pre>\n/g)!;
  const mcp = block('{"app":"TrueFav","format":"library","version":1,"mcp":{"phixiv":false}}\n');
  const malformed = [
    '<html><body>TrueFav</body></html>',
    html.slice(html.indexOf(start)),
    html.replace(start, start + start),
    html.replace(start, 'a'.repeat(65536) + start),
    html.replace(header, ''),
    html.replace(header, mcp),
    html.replace(header, header + header),
    html.replace(end, ''),
    html.replace(end, end + end),
    html.replace(end, block('{"post":{}}\n'.repeat(33)) + end),
    html.replace(end, block('{"post":{"memo":"<img>"}}\n') + end),
    html.replace(end, block('{"post":{"memo":"&quot;"}}\n') + end),
    html.replace('data-hash="', 'data-hash="!'),
    html.replace('"count":0', '"count":1'),
    html.replace('</pre>', ''),
    html.slice(0, -10),
    html + '<script>bad()</script>',
  ];
  const invalid = (error: unknown) =>
    error instanceof UserError && error.message === 'バックアップが破損しているか、対応していない形式です。';
  for (const source of malformed) {
    assert.notEqual(source, html);
    await assert.rejects(extractOfflineBackup(new Blob([source])), invalid);
  }
  const [prefix, data] = html.split(start);
  await assert.rejects(
    extractOfflineBackup(new Blob([prefix, start, new Uint8Array([0xff]), data])),
    invalid,
  );
});

test('ブロックの検査値が正しくてもJSONL全体が壊れていれば確認前に復元を止める', async (t) => {
  await fresh();
  const html = await exportHtml();
  const modified = html.replace(/<pre hidden data-hash="[^"]+">(\{"end":[^<]+)<\/pre>\n/, (_, text: string) =>
    block(text.replace('"count":0', '"count":1')),
  );
  assert.notEqual(modified, html);
  const file = await extractOfflineBackup(new Blob([modified]));
  const approve = t.mock.fn(() => true);
  await assert.rejects(restoreBackup(file, approve), UserError);
  assert.equal(approve.mock.callCount(), 0);
});
