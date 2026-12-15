import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { createBookmark } from '../src/lib/bookmark';
import { restoreBackup, writeBackup } from '../src/lib/backup';
import {
  checkLocalFileFormat,
  discardLegacyFile,
  findFileByDigest,
  loadFileCache,
  setFileCache,
  isAutomaticOutput,
  listRecords,
  loadLocalFile,
  saveBookmark,
  updateAnnotations,
  updateTags,
  updateTrash,
} from '../src/lib/client';
import { commitWrites, request } from '../src/lib/indexed-db';
import { sharedCard } from '../src/lib/mcp-scope';
import { filterPosts } from '../src/lib/query';
import {
  getMeta,
  listPending,
  markSynced,
  mergeRemote,
  readArticleForSync,
  setMeta,
  supportsArticle,
} from '../src/lib/repository';
import { exportCSV, exportJSON, parseImport } from '../src/lib/transfer';
import type { Bookmark, Favorite } from '../src/lib/types';
import { deletionMarker, normalizePost } from '../src/lib/validation';
import { attached } from './image-fixture';

// ブラウザの保存先には触れず、テスト用のメモリだけを初期化する。
async function fresh() {
  assert.equal(indexedDB, memory);
  await request(memory.deleteDatabase('truefav'));
}

const payload = 'file contents kept on this device';
const modified = Date.UTC(2025, 3, 15);
const sample = (text = payload, name = '資料.txt', lastModified = modified) =>
  new File([text], name, { type: 'text/plain', lastModified });

// 旧版の保存状態だけをテスト用DBに作る。現行のアプリには本体の保存処理がない。
async function legacyCard(
  file: File,
  options: { title: string; memo?: string; handle?: FileSystemFileHandle },
) {
  assert.equal(indexedDB, memory);
  await listRecords();
  const { title, memo, handle } = options;
  const source = handle ?? new Blob([file]);
  const sha256 =
    file.size > 100 * 1024 * 1024
      ? undefined
      : createHash('sha256')
          .update(await file.text())
          .digest('hex');
  const info = { name: file.name, size: file.size, modified: file.lastModified, ...(sha256 && { sha256 }) };
  const page = await createBookmark({
    url: 'https://files.truefav.invalid/' + crypto.randomUUID(),
    file: info,
    title,
    memo,
    text: '',
  });
  const connection = await request(memory.open('truefav'));
  try {
    const tx = connection.transaction(['posts', 'meta', 'pending'], 'readwrite');
    await commitWrites(tx, () => {
      tx.objectStore('posts').add(page);
      tx.objectStore('pending').put({ id: page.id, updatedAt: page.updatedAt });
      tx.objectStore('meta').put({ info, source }, 'local-file:' + page.id);
    });
  } finally {
    connection.close();
  }
  return page;
}

async function copyText(post: Bookmark) {
  const copy = await loadLocalFile(post);
  assert.ok(copy instanceof Blob);
  return copy.text();
}

async function card() {
  const [post] = await listRecords();
  assert.ok(post?.kind === 'bookmark');
  return post;
}

test('旧版のコピーを開け、同期・バックアップには照合用の情報だけを渡す', async (t) => {
  await fresh();
  t.after(fresh);
  const file = sample();
  const saved = await legacyCard(file, { title: '', memo: 'あとで読む' });
  assert.match(
    saved.url,
    /^https:\/\/files\.truefav\.invalid\/[a-f0-9]{8}-(?:[a-f0-9]{4})-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
  );
  assert.equal(saved.title, file.name);
  assert.deepEqual(saved.file, {
    name: file.name,
    size: file.size,
    modified,
    sha256: createHash('sha256').update(payload).digest('hex'),
  });
  assert.equal(await copyText(saved), payload);
  assert.deepEqual(await listPending(), [saved]);
  assert.equal(supportsArticle(saved), false);

  const parts: Blob[] = [];
  const stats = await writeBackup(async (part) => {
    parts.push(part);
  });
  assert.deepEqual(stats, { count: 1, articles: 0 });
  const backup = new Blob(parts);
  assert.ok(!(await backup.text()).includes(payload));
  assert.ok(!(await backup.text()).includes('local-file:'));

  await fresh();
  await restoreBackup(backup);
  const restored = await card();
  assert.deepEqual(restored, saved);
  assert.equal(await loadLocalFile(restored), undefined);
  await markSynced(restored.id, restored.updatedAt);
  assert.deepEqual(await findFileByDigest(saved.file!.sha256!), restored);
  assert.equal(await loadLocalFile(restored), undefined);
  assert.deepEqual(await listPending(), []);
  assert.deepEqual(await card(), saved);
});

test('端末のコピーを保ったままクラウドのリンクだけを追加・変更・解除できる', async (t) => {
  await fresh();
  t.after(fresh);
  const saved = await legacyCard(sample(), { title: '資料', memo: '注記' });
  await updateAnnotations(saved.id, { tags: ['文書'], attachments: attached() });
  const original = await card();
  const draft = { url: original.url, title: original.title, text: original.text };
  const edit = (fileCloudUrl?: string) => saveBookmark({ ...draft, fileCloudUrl }, 'edit');
  const drive = 'https://drive.google.com/file/d/qa-demo/view?resourcekey=test';
  const linked = await edit(drive);
  assert.ok(linked.updatedAt > original.updatedAt);
  assert.deepEqual(linked, { ...original, fileCloudUrl: drive, updatedAt: linked.updatedAt });
  assert.deepEqual(await edit(undefined), linked);
  assert.deepEqual(await saveBookmark(draft, 'edit'), linked);

  for (const url of ['https://1drv.ms/b/s!qaDemo', 'https://www.dropbox.com/scl/fi/qa/example.txt?dl=0']) {
    assert.equal((await edit(url)).fileCloudUrl, url);
  }
  const cleared = await edit('');
  assert.deepEqual(cleared, { ...original, updatedAt: cleared.updatedAt });
  assert.deepEqual(await listPending(), [cleared]);
  assert.equal(await copyText(cleared), payload);

  for (const url of [
    original.url,
    'http://drive.google.com/file/d/qa/view',
    'https://drive.google.com/drive/folders/qa',
    'https://example.org/doc.pdf',
    'https://user@drive.google.com/file/d/qa/view',
  ]) {
    await assert.rejects(edit(url), /HTTPS/);
    assert.throws(() => normalizePost({ ...cleared, fileCloudUrl: url }), /HTTPS/);
  }
  assert.throws(() => normalizePost({ ...linked, file: undefined }), /HTTPS/);
  assert.deepEqual(await card(), cleared);
});

test('クラウドのリンクは移行・同期で保持し、MCPの書き出し・検索からは常に外す', async (t) => {
  await fresh();
  t.after(fresh);
  const saved = await legacyCard(sample(), { title: '資料' });
  const fileCloudUrl = 'https://www.dropbox.com/scl/fi/qa/doc.txt?rlkey=privatekey&dl=0';
  const linked = await saveBookmark({ ...saved, fileCloudUrl }, 'edit');
  assert.deepEqual(await listPending(), [linked]);
  assert.deepEqual(parseImport(exportCSV([linked]), 'csv').posts, [linked]);
  assert.deepEqual(parseImport(exportJSON([linked]), 'json').posts, [linked]);

  const project = (post: Favorite) => sharedCard(post, { memos: true, images: true, files: true });
  const shared = project(linked);
  assert.ok(shared && !('fileCloudUrl' in shared));
  assert.deepEqual(filterPosts([shared], { text: 'privatekey' }), []);
  const output: Blob[] = [];
  const stats = await writeBackup(
    async (part) => {
      output.push(part);
    },
    undefined,
    undefined,
    { project, articles: true },
  );
  assert.equal(stats.count, 1);
  assert.doesNotMatch(await new Blob(output).text(), /fileCloudUrl|privatekey/);

  const backup: Blob[] = [];
  await writeBackup(async (part) => {
    backup.push(part);
  });
  await fresh();
  await restoreBackup(new Blob(backup));
  assert.deepEqual(await card(), linked);
  assert.equal(await loadLocalFile(linked), undefined);
  await setMeta('local-file:' + linked.id, { info: linked.file, source: new Blob([payload]) });
  await setFileCache(linked, {
    name: linked.file!.name,
    size: linked.file!.size,
    sha256: linked.file!.sha256!,
  });
  const remote: Bookmark = {
    ...linked,
    updatedAt: '2098-01-01T00:00:00.000Z',
    fileCloudUrl: 'https://drive.google.com/file/d/qa/view',
  };
  assert.equal(await mergeRemote(remote), true);
  assert.deepEqual(await card(), remote);
  assert.equal(await getMeta('file-cache:' + remote.id), undefined);
  assert.equal(await copyText(remote), payload);

  const legacy = { ...remote, updatedAt: '2099-01-01T00:00:00.000Z' };
  delete legacy.file;
  delete legacy.fileCloudUrl;
  assert.equal(await mergeRemote(legacy), true);
  assert.equal((await card()).fileCloudUrl, undefined);
  assert.equal(await copyText(await card()), payload);
});

test('旧版の照合値でゴミ箱にあるカードも探せ、完全削除後は見つからない', async (t) => {
  await fresh();
  t.after(fresh);
  const first = await legacyCard(sample(), { title: '資料' });
  const sha = first.file!.sha256!;
  assert.deepEqual(await findFileByDigest(sha), first);
  await updateTrash([first], 'move');
  assert.ok((await findFileByDigest(sha))?.trashedAt);
  await updateTrash([await card()], 'restore');
  assert.deepEqual(await findFileByDigest(sha), await card());
  await updateTrash([await card()], 'move');
  await updateTrash([await card()], 'purge');
  assert.equal(await getMeta('local-file-digest:' + first.id), undefined);
  assert.equal(await findFileByDigest(sha), undefined);
});

test('旧版のコピーを初回に索引化し、以降は同じ内容の候補以外のファイルを読まない', async (t) => {
  await fresh();
  t.after(fresh);
  const old = await legacyCard(sample(), { title: '旧カード' });
  assert.deepEqual(await findFileByDigest(old.file!.sha256!), old);

  const all = IDBObjectStore.prototype.getAll;
  const get = IDBObjectStore.prototype.get;
  t.mock.method(
    IDBObjectStore.prototype,
    'getAll',
    function (this: IDBObjectStore, ...args: Parameters<typeof all>) {
      assert.notEqual(this.name, 'posts');
      if (this.name === 'meta')
        assert.ok(args[0] instanceof IDBKeyRange && !args[0].includes('local-file:' + old.id));
      return all.apply(this, args);
    },
  );
  t.mock.method(
    IDBObjectStore.prototype,
    'get',
    function (this: IDBObjectStore, ...args: Parameters<typeof get>) {
      if (this.name === 'meta') assert.ok(!String(args[0]).startsWith('local-file:'));
      return get.apply(this, args);
    },
  );
  assert.deepEqual(await findFileByDigest(old.file!.sha256!), old);
});

test('初回の移行後に旧タブが追加したコピーを検出し、索引がないカードだけを調べる', async (t) => {
  await fresh();
  t.after(fresh);
  await findFileByDigest('c'.repeat(64));
  const old = await legacyCard(sample(), { title: '旧タブの資料' });
  const large = sample('x'.repeat(8192), '動画.mp4');
  Object.defineProperty(large, 'size', { value: 100 * 1024 * 1024 + 1 });
  const { handle, getFile } = handleFixture(t, large);
  const reference = await legacyCard(large, { title: '', handle });

  assert.equal(await getMeta('local-file-digests-ready'), true);
  const reads: string[] = [];
  const get = IDBObjectStore.prototype.get;
  t.mock.method(
    IDBObjectStore.prototype,
    'get',
    function (this: IDBObjectStore, ...args: Parameters<typeof get>) {
      if (this.name === 'posts') reads.push(String(args[0]));
      if (this.name === 'meta') assert.ok(!String(args[0]).startsWith('local-file:'));
      return get.apply(this, args);
    },
  );
  await findFileByDigest('b'.repeat(64));
  assert.deepEqual(reads.sort(), [old.id, reference.id].sort());
  reads.length = 0;
  await findFileByDigest('d'.repeat(64));
  assert.deepEqual(reads, []);
  assert.deepEqual(await findFileByDigest(old.file!.sha256!), old);
  assert.equal(getFile.mock.callCount(), 0);
});

test('編集やゴミ箱からの復元でコピーを保ち、完全削除では同時に消す', async (t) => {
  await fresh();
  t.after(fresh);
  const saved = await legacyCard(sample(), { title: '変更前' });
  const edited = await saveBookmark({ url: saved.url, title: '改題', text: '概要' }, 'edit', {
    text: '誤った記事',
    truncated: false,
  });
  assert.deepEqual(edited.file, saved.file);
  assert.equal(await readArticleForSync(saved.id), undefined);
  await updateTags([saved.id], ['保管']);
  assert.equal(await copyText(saved), payload);
  await updateTrash([await card()], 'move');
  assert.equal(await loadLocalFile(saved), undefined);
  await updateTrash([await card()], 'restore');
  assert.equal(await copyText(await card()), payload);
  await updateTrash([await card()], 'move');
  await updateTrash([await card()], 'purge');
  assert.equal(await getMeta('local-file:' + saved.id), undefined);
  assert.equal((await card()).file, undefined);
  await assert.rejects(discardLegacyFile(saved), /変更|changed/);
  assert.equal(await getMeta('local-file:' + saved.id), undefined);
});

test('旧版でメモを変更しても元のコピーを開け、補ったファイル情報は一度だけ送信対象に戻す', async (t) => {
  await fresh();
  t.after(fresh);
  const saved = await legacyCard(sample(), { title: '手元の資料' });
  await markSynced(saved.id, saved.updatedAt);
  const legacy = { ...saved, memo: '別端末で追記', updatedAt: '2099-01-01T00:00:00.000Z' };
  delete legacy.file;

  assert.equal(await mergeRemote(legacy), true);
  const repaired = await card();
  assert.equal(repaired.memo, legacy.memo);
  assert.deepEqual(repaired.file, saved.file);
  assert.equal(await copyText(repaired), payload);
  assert.ok(repaired.updatedAt > legacy.updatedAt);
  assert.deepEqual(await listPending(), [repaired]);

  // 補う前の版の再受信や送信確認では、新しい同期待ちの記録を消さない。
  assert.equal(await mergeRemote(legacy), false);
  await markSynced(saved.id, legacy.updatedAt);
  assert.deepEqual(await listPending(), [repaired]);
  await markSynced(saved.id, repaired.updatedAt);
  assert.deepEqual(await listPending(), []);

  // URL を残す形式の古い削除記録でも、ファイルの情報や実体を復活させない。
  const deletedAt = '2099-02-01T00:00:00.000Z';
  assert.equal(await mergeRemote({ ...legacy, updatedAt: deletedAt, deletedAt }), true);
  assert.equal((await card()).file, undefined);
  assert.equal(await getMeta('local-file:' + saved.id), undefined);
  assert.deepEqual(await listPending(), []);
});

test('他端末の編集で別の情報に変わったカードにコピーを渡さず、削除時に実体も消す', async (t) => {
  await fresh();
  t.after(fresh);
  const saved = await legacyCard(sample(), { title: '手元の書類' });
  const changed = {
    ...saved,
    file: { ...saved.file!, sha256: 'a'.repeat(64) },
    updatedAt: '2099-01-01T00:00:00.000Z',
  };
  assert.equal(await mergeRemote(changed), true);
  assert.deepEqual(await card(), changed);
  assert.deepEqual(await listPending(), []);
  assert.equal(await loadLocalFile(saved), undefined);
  assert.equal(await loadLocalFile(changed), undefined);
  await assert.rejects(discardLegacyFile(saved), /変更|changed/);
  const marker = deletionMarker('bookmark', saved.id, '2099-02-01T00:00:00.000Z');
  assert.equal(await mergeRemote(marker), true);
  assert.equal(await getMeta('local-file:' + saved.id), undefined);
  assert.deepEqual(await listPending(), []);
});

// Node の structuredClone はブラウザの FileSystemFileHandle に未対応。
// このテストのハンドルだけ、ブラウザと同様に参照を複製できるようにする。
function handleFixture(t: TestContext, file: File) {
  const getFile = t.mock.fn(async () => file);
  const handle = {
    kind: 'file',
    name: file.name,
    getFile,
    isSameEntry: async (other: { same?: boolean }) => other.same === true,
  } as unknown as FileSystemFileHandle;
  const clone = globalThis.structuredClone;
  t.mock.method(
    globalThis,
    'structuredClone',
    (value: { source?: unknown }, options?: StructuredSerializeOptions) =>
      value?.source === handle
        ? { ...clone({ ...value, source: undefined }), source: handle }
        : clone(value, options),
  );
  return { handle, getFile };
}

test('旧版の端末データを手放すには有効なリンクを設定し、最新のカードを指定する', async (t) => {
  await fresh();
  t.after(fresh);
  const old = await legacyCard(sample(), { title: '旧版の資料' });
  const cache = { name: old.file!.name, size: old.file!.size, sha256: old.file!.sha256! };
  await assert.rejects(discardLegacyFile(old));
  await assert.rejects(setFileCache(old, cache));
  const linked = await saveBookmark(
    { ...old, fileCloudUrl: 'https://drive.google.com/file/d/qa/view' },
    'edit',
  );
  await assert.rejects(discardLegacyFile(old));
  await assert.rejects(setFileCache(linked, { ...cache, sha256: 'f'.repeat(64) }), /一致|match/);
  assert.equal(await copyText(linked), payload);
  await setFileCache(linked, cache);
  const changed = await saveBookmark(
    { ...linked, fileCloudUrl: 'https://drive.google.com/file/d/other/view' },
    'edit',
  );
  assert.equal(await getMeta('file-cache:' + linked.id), undefined);
  await assert.rejects(discardLegacyFile(linked));
  assert.equal(await copyText(changed), payload);
  await setFileCache(changed, cache);
  await markSynced(changed.id, changed.updatedAt);
  await discardLegacyFile(changed);
  assert.equal(await loadLocalFile(changed), undefined);
  assert.deepEqual(await loadFileCache(changed), cache);
  assert.deepEqual(await card(), changed);
  assert.deepEqual(await listPending(), []);
});

test('大きい旧参照の読み取り権限を消しても、原本を読み書きしない', async (t) => {
  await fresh();
  t.after(fresh);
  const large = sample('x'.repeat(8192));
  Object.defineProperty(large, 'size', { value: 100 * 1024 * 1024 + 1 });
  const read = t.mock.method(large, 'arrayBuffer');
  const { handle, getFile } = handleFixture(t, large);
  const saved = await legacyCard(large, { title: '大きな資料', handle });
  assert.equal(await loadLocalFile(saved), handle);
  const linked = await saveBookmark(
    { ...saved, fileCloudUrl: 'https://drive.google.com/file/d/large/view' },
    'edit',
  );
  await discardLegacyFile(linked);
  assert.equal(await loadLocalFile(linked), undefined);
  assert.equal(read.mock.callCount(), 0);
  assert.equal(getFile.mock.callCount(), 0);
});

test('拡張子を変えたバックアップ・MCP出力・同期記録を検出して再取り込みを防ぐ', async (t) => {
  await fresh();
  t.after(fresh);
  const saved = await saveBookmark({ url: 'https://example.test/qa', title: '資料', text: '' });
  const cases = [
    exportCSV([saved]),
    exportJSON([saved]),
    JSON.stringify(saved),
    JSON.stringify({ format: 1, id: saved.id, updatedAt: saved.updatedAt, digest: null }),
    JSON.stringify(deletionMarker('bookmark', saved.id, saved.updatedAt)),
  ];
  for (const projection of [undefined, 'empty'] as const) {
    const parts: Blob[] = [];
    await writeBackup(
      async (chunk) => {
        parts.push(chunk);
      },
      undefined,
      undefined,
      projection,
    );
    cases.push(await new Blob(parts).text());
  }
  for (const text of cases) await assert.rejects(checkLocalFileFormat(sample(text)), /TrueFav/);
  assert.deepEqual(await listRecords(), [saved]);

  // 無関係な説明文・内部の JSON・似た CSV は通常のファイルとして取り込める。
  for (const text of [
    'TrueFavの使い方\n' + cases[1],
    JSON.stringify({ example: JSON.parse(cases[1]) }),
    'tweet_id,tags_json\n1,[]',
  ]) {
    await checkLocalFileFormat(sample(text, 'truefav-mcp.jsonl'));
  }
});

test('MCPの自動出力先を参照できず、同名の別ファイルは参照できる', async (t) => {
  await fresh();
  t.after(fresh);
  const file = sample('', '共有.jsonl');
  const { handle } = handleFixture(t, file);
  await setMeta('truefav-mcp-export', { handle: { name: file.name, same: false } });
  const source = await legacyCard(file, { title: '別の原本', handle });
  assert.equal(await loadLocalFile(source), handle);
  await setMeta('truefav-mcp-export', { handle: { name: file.name, same: true } });
  assert.equal(await loadLocalFile(source), undefined);
  assert.equal(await isAutomaticOutput(handle), true);
});
