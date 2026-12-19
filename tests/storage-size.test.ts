import assert from 'node:assert/strict';
import { test } from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { libraryRow } from '../src/lib/attachment-summary';
import { prepareArticle } from '../src/lib/article-search';
import { commitWrites, request } from '../src/lib/indexed-db';
import { createNote } from '../src/lib/note';
import { handoffTransaction } from '../src/lib/repository';
import { backupSize, cardSizes, metadataSize } from '../src/lib/storage-size';
import { attached } from './image-fixture';

const active = () => true;
const check = <T>(read: () => Promise<T>) => read().catch(() => undefined);

test('添付を展開せず一覧・ゴミ箱ともに1回だけ数え、カードの概算にはUTF-8の本文を含める', async () => {
  const note = await createNote({ memo: '🪴 ひとやすみ', tags: ['窓際'] });
  const copy = { ...note, id: 'old', trashedAt: new Date().toISOString() };
  const attachments = attached();
  const row = libraryRow({ ...note, attachments });
  const trash = { ...copy, attachments };
  const result = await cardSizes([row, { ...note, deletedAt: copy.trashedAt }], [trash], active);
  assert.deepEqual(result, {
    cards: { count: 2, bytes: new Blob([JSON.stringify(note), JSON.stringify(copy)]).size },
    images: {
      count: 2 * attachments.images.length,
      bytes: 2 * attachments.images.reduce((size, image) => size + image.data.length, 0),
    },
  });
  assert.equal(row.attachments, undefined);
  assert.equal(trash.attachments, attachments);
  assert.equal(await cardSizes([note], [], () => false), undefined);
  assert.deepEqual(await cardSizes([], [], active), {
    cards: { count: 0, bytes: 0 },
    images: { count: 0, bytes: 0 },
  });
});

test('圧縮済み記事の記録値とファイルの表紙・検索情報だけを小分けで集計し、途中で中止できる', async (t) => {
  assert.equal(indexedDB, memory);
  await request(memory.deleteDatabase('truefav'));
  t.after(async () => {
    await request(memory.deleteDatabase('truefav'));
  });
  const text = '圧縮された記事の本文です。'.repeat(200);
  const { index, body } = await prepareArticle('sample', { text, truncated: false });
  assert.ok(body instanceof Uint8Array);
  const tx = await handoffTransaction('readwrite');
  await commitWrites(tx, () => {
    const store = tx.objectStore('meta');
    for (let i = 0; i < 257; i++) store.put(index, 'article-index:' + i);
    for (let i = 0; i < 16; i++)
      store.put({ size: 90000, thumbnail: new Blob(['abc']), terms: new Uint32Array(4) }, 'file-cache:' + i);
    store.put(body, 'article-body:sample');
    store.put({ bytes: 5000 }, 'file-cache-digest:sample');
    store.put(new Blob(['元のファイル']), 'local-file:sample');
  });
  const page = t.mock.fn(active);
  assert.deepEqual(await metadataSize('articles', page, check), {
    count: 257,
    bytes: 257 * (body.byteLength + index.bits.byteLength),
  });
  assert.equal(page.mock.callCount(), 3);
  assert.deepEqual(await metadataSize('files', active, check), { count: 16, bytes: 16 * 19 });
  let batches = 0;
  assert.equal(await metadataSize('articles', () => ++batches < 2, check), undefined);
  assert.equal(await metadataSize('files', active, async () => undefined), undefined);
  const bad = await handoffTransaction('readwrite');
  await commitWrites(bad, () => {
    bad.objectStore('meta').put({ bytes: NaN }, 'article-index:broken');
  });
  assert.equal(await metadataSize('articles', active, check), undefined);
  assert.deepEqual(await metadataSize('files', active, check), { count: 16, bytes: 16 * 19 });
});

test('自動保存の容量はブラウザ内の世代だけを含み、不明なサイズをゼロにしない', () => {
  const copy = { at: 0, articles: 0, count: 10, hash: '', key: 'a', size: 1024 };
  const state = { history: [copy, { ...copy, key: 'b', size: 2048 }], mirrors: [copy] };
  assert.deepEqual(backupSize(state), { count: 2, bytes: 3072 });
  assert.deepEqual(backupSize({ history: [] }), { count: 0, bytes: 0 });
  assert.throws(() => backupSize({ history: [{ ...copy, size: -1 }] }));
});
