import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { commitWrites, request } from '../src/lib/indexed-db';
import {
  awaitVault,
  deriveProfileKey,
  openProfile,
  openVault,
  persistVault,
  profileSalt,
  sealProfile,
} from '../src/lib/profile-vault';

const newKey = () =>
  crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
function put(db: IDBDatabase, id: string, memo: string) {
  const tx = db.transaction('posts', 'readwrite');
  return commitWrites(tx, () => {
    tx.objectStore('posts').put({ id, memo });
  });
}
function all(db: IDBDatabase, name = 'posts') {
  return request(db.transaction(name).objectStore(name).getAll());
}

test('鍵は書き出せず、異なるプロファイル・用途・パスワードや壊れたデータを受け付けない', async () => {
  const salt = profileSalt();
  assert.notEqual(profileSalt(), salt);
  const password = '犬と一緒に散歩に出かける';
  const key = await deriveProfileKey('a', password, salt);
  assert.equal(key.extractable, false);
  assert.deepEqual(key.algorithm, { name: 'AES-GCM', length: 256 });
  const message = '\ufeff' + '長い本文🎶'.repeat(5000);
  const sealed = await sealProfile(key, 'cloud-a', message);
  assert.notEqual(sealed, await sealProfile(key, 'cloud-a', message));
  assert.ok(!sealed.includes('長い本文'));
  assert.equal(await openProfile(await deriveProfileKey('a', password, salt), 'cloud-a', sealed), message);
  await assert.rejects(openProfile(await deriveProfileKey('b', password, salt), 'cloud-a', sealed));
  await assert.rejects(openProfile(await deriveProfileKey('a', 'wrong', salt), 'cloud-a', sealed));
  await assert.rejects(openProfile(key, 'cloud-b', sealed));
  await assert.rejects(deriveProfileKey('a', '', salt));
  await assert.rejects(deriveProfileKey('a', password, 'bad salt'));
  for (const invalid of ['plain', sealed.slice(0, -3), sealed + ' ', '2' + sealed.slice(1)])
    await assert.rejects(openProfile(key, 'cloud-a', invalid));
  assert.equal(await openProfile(key, 'cloud-a', await sealProfile(key, 'cloud-a', '')), '');
});

test('暗号化した3ストアを一緒に復元し、画像・圧縮本文・索引・任意項目を保つ', async () => {
  const key = await newKey();
  const id = crypto.randomUUID();
  const db = await openVault(id, key);
  const card = { id: 'id-1', memo: '花々の絵を描く', tags: ['array', 'undefined'], missing: undefined };
  const queued = { id: card.id, memoBase: { memo: '以前のメモ' } };
  const bits = new Uint32Array([0, 65536, 0xffffffff]);
  const body = new Uint8Array(55000).fill(28).subarray(5);
  const tx = db.transaction(['posts', 'pending', 'meta'], 'readwrite');
  await commitWrites(tx, () => {
    tx.objectStore('posts').put(card);
    tx.objectStore('pending').put(queued);
    const meta = tx.objectStore('meta');
    meta.put({ bits, body, raw: bits.buffer, flag: false }, '検索情報');
    meta.put(new Blob([card.memo], { type: 'text/plain' }), '画像');
    meta.put(JSON.parse('{"__proto__":"文字列","tags":[],"$type":"string"}'), '特殊なキー');
  });
  db.close();
  const native = await request(indexedDB.open('truefav-profile-vaults'));
  const stored = await request(native.transaction('vaults').objectStore('vaults').get(id));
  assert.deepEqual(Object.keys(stored).sort(), ['data', 'iv', 'revision']);
  assert.equal(stored.iv.length, 12);
  assert.equal(new TextDecoder().decode(stored.data).includes(card.memo), false);
  native.close();
  await assert.rejects(openVault(id, await newKey()));
  const reopened = await openVault(id, key);
  assert.deepEqual(await all(reopened), [card]);
  assert.deepEqual(await all(reopened, 'pending'), [queued]);
  const read = (name: string) => request(reopened.transaction('meta').objectStore('meta').get(name));
  assert.deepEqual(await read('検索情報'), { bits, body, raw: bits.buffer, flag: false });
  assert.equal((await read('特殊なキー')).__proto__, '文字列');
  const blob = await read('画像');
  assert.ok(blob instanceof Blob);
  assert.equal(blob.type, 'text/plain');
  assert.equal(await blob.text(), card.memo);
  reopened.close();
});

test('ロック時は進行中の書込と暗号化を待ち、連続した更新も失わない', async () => {
  const key = await newKey();
  const id = crypto.randomUUID();
  const db = await openVault(id, key);
  const writes = Promise.all([put(db, 'a', '最初'), put(db, 'b', '2件目'), put(db, 'a', '最後')]);
  await awaitVault(db);
  db.close();
  const reopened = await openVault(id, key);
  assert.deepEqual(await all(reopened), [
    { id: 'a', memo: '最後' },
    { id: 'b', memo: '2件目' },
  ]);
  reopened.close();
  await writes;
});

test('別の画面の新しい変更を古いスナップショットで上書きしない', async () => {
  const key = await newKey();
  const id = crypto.randomUUID();
  const db = await openVault(id, key);
  await put(db, 'a', '最初');
  const stale = await openVault(id, key);
  await put(db, 'a', '新しいメモ');
  await assert.rejects(put(stale, 'a', '別の画面'));
  await assert.rejects(persistVault(stale));
  await assert.rejects(awaitVault(stale));
  assert.throws(() => stale.transaction('meta', 'readwrite'));
  const reopened = await openVault(id, key);
  assert.deepEqual(await all(reopened), [{ id: 'a', memo: '新しいメモ' }]);
  reopened.close();
  db.close();
});

test('端末の暗号化レコードの書込が中止された場合、最後に確定した内容から開き直せる', async (t) => {
  const key = await newKey();
  const id = crypto.randomUUID();
  const db = await openVault(id, key);
  await put(db, 'a', '確定内容');
  const original = IDBObjectStore.prototype.put;
  t.mock.method(
    IDBObjectStore.prototype,
    'put',
    function (this: IDBObjectStore, ...args: Parameters<typeof original>) {
      const req = original.apply(this, args);
      if (this.name === 'vaults') this.transaction.abort();
      return req;
    },
  );
  await assert.rejects(put(db, 'a', '未確定'));
  await assert.rejects(persistVault(db));
  const reopened = await openVault(id, key);
  assert.deepEqual(await all(reopened), [{ id: 'a', memo: '確定内容' }]);
  reopened.close();
});

test('復元できないオブジェクトを空の値に変えて保存しない', async () => {
  const key = await newKey();
  const id = crypto.randomUUID();
  const db = await openVault(id, key);
  await put(db, 'a', '確定内容');
  const tx = db.transaction('meta', 'readwrite');
  await assert.rejects(
    commitWrites(tx, () => {
      tx.objectStore('meta').put(new Map([['key', 'value']]), 'unsupported');
    }),
  );
  const reopened = await openVault(id, key);
  assert.deepEqual(await all(reopened), [{ id: 'a', memo: '確定内容' }]);
  reopened.close();
});

test('ブラウザ由来のIDBKeyRangeをメモリ内の検索・削除でも扱える', async (t) => {
  class NativeRange {
    constructor(
      readonly lower?: string,
      readonly upper?: string,
      readonly lowerOpen = false,
      readonly upperOpen = false,
    ) {}
  }
  const old = IDBKeyRange;
  globalThis.IDBKeyRange = NativeRange as unknown as typeof IDBKeyRange;
  t.after(() => {
    globalThis.IDBKeyRange = old;
  });
  const db = await openVault(crypto.randomUUID(), await newKey());
  await Promise.all([put(db, 'a', '1'), put(db, 'b', '2'), put(db, 'c', '3')]);
  const range = (lo?: string, hi?: string, open = false) => new NativeRange(lo, hi, open) as IDBKeyRange;
  const read = () => db.transaction('posts').objectStore('posts');
  assert.deepEqual(await request(read().getAllKeys(range('a', undefined, true))), ['b', 'c']);
  assert.equal(await request(read().count(range(undefined, 'b'))), 2);
  const tx = db.transaction('posts', 'readwrite');
  await commitWrites(tx, () => {
    tx.objectStore('posts').delete(range('a', 'b'));
  });
  assert.deepEqual(await request(read().getAllKeys()), ['c']);
  db.close();
});
