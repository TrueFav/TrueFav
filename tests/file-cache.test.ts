import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { writeBackup } from '../src/lib/backup';
import {
  clearFileCache,
  discardLegacyFile,
  findFileByDigest,
  loadFileCache,
  loadLocalFile,
  saveBookmark,
  setFileCache,
  updateTrash,
  type FileCache,
} from '../src/lib/client';
import { request } from '../src/lib/indexed-db';
import { FILE_TERMS_FORMAT } from '../src/lib/file-cache';
import { sharedCard } from '../src/lib/mcp-scope';
import { getMeta, listPending, listRecords, markSynced, mergeRemote } from '../src/lib/repository';
import { deletionMarker } from '../src/lib/validation';
import { red, blue } from './image-fixture';

const url = 'https://drive.google.com/file/d/qa-file/view';
const cache = { name: 'private.txt', size: 12, sha256: 'a'.repeat(64) };
const save = (link = url) => saveBookmark({ url: link, title: '資料', text: '' });

async function reset() {
  assert.equal(indexedDB, memory);
  await request(memory.deleteDatabase('truefav'));
}

test('原本・読み取り権限・本文・検索用の配列の範囲外を保管しない', async (t) => {
  await reset();
  t.after(reset);
  const page = await save();
  await markSynced(page.id, page.updatedAt);
  const words = new Uint32Array(256).fill(777);
  const terms = words.subarray(10, 138);
  terms.fill(5);
  terms[0] = FILE_TERMS_FORMAT;
  const data = {
    ...cache,
    terms,
    body: 'private body',
    file: new Blob(['original']),
    handle: { kind: 'file', getFile() {} },
  };
  await setFileCache(page, data);
  const stored = await getMeta<FileCache>('file-cache:' + page.id);
  assert.deepEqual(stored, { ...cache, terms });
  assert.equal(stored?.terms?.buffer.byteLength, 512);
  assert.equal(await getMeta('local-file:' + page.id), undefined);
  assert.equal(await loadLocalFile(page), undefined);
  assert.deepEqual(await loadFileCache(page), stored);
  assert.deepEqual(await listRecords(), [page]);
  assert.deepEqual(await listPending(), []);
  assert.deepEqual(await findFileByDigest(cache.sha256), page);

  const parts: Blob[] = [];
  await writeBackup(async (chunk) => {
    parts.push(chunk);
  });
  const shared = sharedCard(page, { files: true, memos: true, images: true });
  for (const text of [JSON.stringify(shared), await new Blob(parts).text()])
    assert.doesNotMatch(text, /private|original|terms|thumbnail|sha256/);

  await clearFileCache(page);
  assert.equal(await loadFileCache(page), undefined);
  assert.equal(await findFileByDigest(cache.sha256), undefined);
  assert.deepEqual(await listRecords(), [page]);
  assert.deepEqual(await listPending(), []);
});

test('対象は個別のクラウドリンクに限り、不正な形式の入力で既存の情報を壊さない', async (t) => {
  await reset();
  t.after(reset);
  for (const link of ['https://example.test/doc.txt', 'https://drive.google.com/drive/folders/not-file']) {
    const page = await save(link);
    await assert.rejects(setFileCache(page, cache));
    assert.equal(await loadFileCache(page), undefined);
  }
  for (const link of [url, 'https://www.dropbox.com/scl/fi/qa/doc.txt', 'https://1drv.ms/b/s!qaDemo']) {
    const page = await save(link);
    await setFileCache(page, cache);
    assert.deepEqual(await loadFileCache(page), cache);
    await assert.rejects(discardLegacyFile(page));
  }
  const page = await save();
  for (const patch of [
    { name: '../a' },
    { name: 'C:\\doc' },
    { name: 'a\n.txt' },
    { name: ' '.repeat(3) },
    { name: 'x'.repeat(256) },
    { size: -1 },
    { size: 1.5 },
    { size: 100 * 1024 * 1024 + 1 },
    { sha256: 'z'.repeat(64) },
    { terms: 'raw text' },
    { terms: new Uint8Array(128) },
    { terms: new Uint32Array(129) },
    { terms: new Uint32Array(128) },
    { thumbnail: new Blob(['text'], { type: 'image/png' }) },
    { terms: new Uint32Array(64) },
    { terms: new Uint32Array(65537) },
    { thumbnail: new Blob(['x'], { type: 'image/svg+xml' }) },
    { thumbnail: new Blob([new Uint8Array(200 * 1024 + 1)], { type: 'image/png' }) },
  ])
    await assert.rejects(setFileCache(page, { ...cache, ...patch } as FileCache));
  assert.deepEqual(await loadFileCache(page), cache);
});

test('表紙はCanvasで再生成した画像だけを保存し、上限を超えたときも画像を解放する', async (t) => {
  await reset();
  t.after(reset);
  const page = await save();
  const webp = (data: string) => new Blob([Buffer.from(data, 'base64')], { type: 'image/webp' });
  const original = webp(red);
  const rendered = webp(blue);
  const bitmap = { width: 8, height: 8, close: t.mock.fn() };
  const drawImage = t.mock.fn();
  class Canvas {
    getContext() {
      return { drawImage };
    }
    async convertToBlob() {
      return rendered;
    }
  }
  const globals = { createImageBitmap: async () => bitmap, OffscreenCanvas: Canvas };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else Reflect.deleteProperty(globalThis, key);
    });
    Object.defineProperty(globalThis, key, { value, configurable: true });
  }
  await setFileCache(page, { ...cache, thumbnail: original });
  assert.equal(drawImage.mock.callCount(), 1);
  const stored = await loadFileCache(page);
  assert.deepEqual(await stored?.thumbnail?.arrayBuffer(), await rendered.arrayBuffer());
  bitmap.width = 513;
  await assert.rejects(setFileCache(page, { ...cache, thumbnail: original }));
  assert.equal(bitmap.close.mock.callCount(), 2);
});

test('古い画面では検索情報を使えず、ゴミ箱から復元でき、完全削除時は索引も消える', async (t) => {
  await reset();
  t.after(reset);
  const page = await save();
  await setFileCache(page, cache);
  const edited = await saveBookmark({ ...page, title: '改題' }, 'edit');
  assert.equal(await loadFileCache(page), undefined);
  await assert.rejects(clearFileCache(page));
  await assert.rejects(setFileCache(page, cache));
  assert.deepEqual(await loadFileCache(edited), cache);

  await updateTrash([edited], 'move');
  const deleted = await findFileByDigest(cache.sha256);
  assert.ok(deleted?.trashedAt);
  assert.equal(await loadFileCache(deleted), undefined);
  await assert.rejects(setFileCache(deleted, cache));
  await updateTrash([deleted], 'restore');
  const restored = await findFileByDigest(cache.sha256);
  assert.ok(restored && !restored.trashedAt);
  assert.deepEqual(await loadFileCache(restored), cache);
  await updateTrash([restored], 'move');
  await updateTrash(await listRecords(), 'purge');
  assert.equal(await getMeta('file-cache:' + page.id), undefined);
  assert.equal(await getMeta('file-cache-digest:' + page.id), undefined);
  assert.equal(await findFileByDigest(cache.sha256), undefined);
});

test('容量不足なら派生情報と索引を両方戻し、同期の削除記録が届いたら両方消す', async (t) => {
  await reset();
  t.after(reset);
  const page = await save();
  await setFileCache(page, cache);
  const put = IDBObjectStore.prototype.put;
  const mock = t.mock.method(
    IDBObjectStore.prototype,
    'put',
    function (this: IDBObjectStore, ...args: Parameters<typeof put>) {
      if (args[1] === 'file-cache-digest:' + page.id) throw new DOMException('full', 'QuotaExceededError');
      return put.apply(this, args);
    },
  );
  const other = { ...cache, sha256: 'b'.repeat(64) };
  await assert.rejects(setFileCache(page, other), { name: 'QuotaExceededError' });
  mock.mock.restore();
  assert.deepEqual(await loadFileCache(page), cache);
  assert.deepEqual(await findFileByDigest(cache.sha256), page);
  assert.equal(await findFileByDigest(other.sha256), undefined);
  await setFileCache(page, other);
  assert.equal(await findFileByDigest(cache.sha256), undefined);
  await mergeRemote(deletionMarker('bookmark', page.id, '2099-01-01T00:00:00.000Z'));
  assert.equal(await getMeta('file-cache:' + page.id), undefined);
  assert.equal(await getMeta('file-cache-digest:' + page.id), undefined);
  assert.equal(await findFileByDigest(other.sha256), undefined);
});
