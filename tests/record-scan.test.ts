import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { commitWrites, request } from '../src/lib/indexed-db';
import { scanRecords } from '../src/lib/record-scan';

const id = (n: number) => String(n).padStart(6, '0');

async function fixture(n: number) {
  const db = new IDBFactory();
  const open = db.open('scan');
  open.onupgradeneeded = () => open.result.createObjectStore('posts', { keyPath: 'id' });
  const connection = await request(open);
  const transaction = connection.transaction('posts', 'readwrite');
  const store = transaction.objectStore('posts');
  // 読み取り順と画像の文字列長だけを見る試験。先頭付近に画像が集中し、途中から文章だけになる。
  const data = 'a'.repeat(48 * 1024);
  await commitWrites(transaction, () => {
    for (let i = n - 1; i >= 0; i--) {
      store.add({ id: id(i), tags: [], attachments: i < 128 ? { images: [{ data }] } : undefined });
    }
  });
  return connection;
}

test('画像を先読みした後にも、4096件の境界と端数をID順に1回ずつ読む', async (t) => {
  const n = 64 + 4096 + 29;
  const db = await fixture(n);
  t.after(() => db.close());
  const store = db.transaction('posts').objectStore('posts');
  const keys = t.mock.method(store, 'getAllKeys');
  const ids: string[] = [];
  await scanRecords(store, (post) => ids.push(post.id));
  assert.ok(keys.mock.callCount() > 0);
  assert.deepEqual(
    ids,
    Array.from({ length: n }, (_, i) => id(i)),
  );
});

test('先読み中に接続を中止したら、その後の結果を一覧に含めず、再試行で全件読める', async (t) => {
  const db = await fixture(380);
  t.after(() => db.close());
  const tx = db.transaction('posts');
  const store = tx.objectStore('posts');
  const keys = t.mock.method(store, 'getAllKeys');
  let seen = 0;
  await assert.rejects(
    scanRecords(store, () => {
      if (++seen === 65) tx.abort();
    }),
  );
  assert.equal(keys.mock.callCount(), 1);
  const ids = new Set<string>();
  await scanRecords(db.transaction('posts').objectStore('posts'), (post) => ids.add(post.id));
  assert.equal(ids.size, 380);
});

test('画像が多くても書き込みを伴う走査では先読みをせず、変更が1回ずつ保存される', async (t) => {
  const db = await fixture(320);
  t.after(() => db.close());
  const tx = db.transaction('posts', 'readwrite');
  const store = tx.objectStore('posts');
  const keys = t.mock.method(store, 'getAllKeys');
  await commitWrites(tx, () =>
    scanRecords(store, (post) => {
      post.tags.push('編集済み');
      store.put(post);
    }),
  );
  assert.equal(keys.mock.callCount(), 0);
  let count = 0;
  await scanRecords(db.transaction('posts').objectStore('posts'), (post) => {
    assert.deepEqual(post.tags, ['編集済み']);
    count++;
  });
  assert.equal(count, 320);
});
