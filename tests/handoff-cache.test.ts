import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { checkHandoffCache, clearHandoffCache } from '../src/lib/handoff-cache';
import { commitWrites, request } from '../src/lib/indexed-db';

const path = '/truefav/posts/1.json';
const nodeKey = 'remotestorage:cache:nodes:' + path;
const changeKey = 'remotestorage:cache:changes:' + path;
const token = 'remotestorage:wireclient';
const cached = { path, common: { body: { local: '送信済みの本文' } } };

function fixture(t: TestContext) {
  const local: Record<string, string> = {};
  Object.defineProperties(local, {
    getItem: { value: (key: string) => local[key] ?? null },
    removeItem: { value: (key: string) => delete local[key] },
  });
  for (const [name, value] of Object.entries({ indexedDB: new IDBFactory(), localStorage: local })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  local[token] = '接続の控え';
  return local;
}

async function cache(t: TestContext, version = 2) {
  const opening = indexedDB.open('remotestorage', version);
  opening.onupgradeneeded = () => {
    for (const store of ['nodes', 'changes']) opening.result.createObjectStore(store, { keyPath: 'path' });
  };
  const db = await request(opening);
  t.after(() => db.close());
  return {
    async add(store: string, ...rows: object[]) {
      const tx = db.transaction(store, 'readwrite');
      await commitWrites(tx, () => {
        for (const row of rows) tx.objectStore(store).add(row);
      });
    },
    all: (store: string) => request(db.transaction(store).objectStore(store).getAll()),
  };
}

test('同期DBのない端末では作成せず、既知の接続設定とTrueFavのキャッシュだけ外す', async (t) => {
  const local = fixture(t);
  const keep = {
    'truefav:preferred-library': 'extension',
    'remotestorage:other': '残す',
    'remotestorage:cache:nodes:/truefav2/': '残す',
    'remotestorage:cache:changes:/other/a': '残す',
  };
  Object.assign(local, keep, {
    [nodeKey]: JSON.stringify(cached),
    [nodeKey + '.old']: 'undefined',
    'remotestorage:dropbox': '接続の控え',
    'remotestorage:googledrive': '接続の控え',
  });
  const before = { ...local };
  await checkHandoffCache();
  assert.deepEqual(local, before);
  await clearHandoffCache();
  assert.deepEqual(local, keep);
  assert.deepEqual(await indexedDB.databases(), []);
});

test('事前確認は読み取りのみ。別の領域の文書や未送信分は整理後もそのまま残す', async (t) => {
  const local = fixture(t);
  const db = await cache(t);
  const other = { path: '/truefav0', local: { body: false } };
  await db.add('nodes', other, cached, { path: '/truefav/', local: { itemsMap: { 'posts/': true } } });
  await db.add('changes', other);
  await checkHandoffCache();
  assert.equal((await db.all('nodes')).length, 3);
  assert.ok(local[token]);
  await clearHandoffCache();
  assert.deepEqual(await db.all('nodes'), [other]);
  assert.deepEqual(await db.all('changes'), [other]);
  assert.deepEqual(local, {});
});

for (const source of ['changes', 'local', 'push', 'localStorage変更', 'localStorage文書']) {
  test('事前確認後に未送信分が増えたら両方のキャッシュを残す ' + source, async (t) => {
    const local = fixture(t);
    const db = await cache(t);
    await db.add('nodes', ...Array.from({ length: 32 }, (_, i) => ({ path: '/truefav/a/' + i })));
    await checkHandoffCache();
    if (source === 'changes') await db.add('changes', { path });
    else if (source === 'localStorage変更') local[changeKey] = '';
    else if (source === 'localStorage文書') local[nodeKey] = JSON.stringify({ path, local: { body: false } });
    else await db.add('nodes', { path, [source]: { body: false } });

    const before = { ...local };
    const nodes = await db.all('nodes');
    const changes = await db.all('changes');
    for (const action of [checkHandoffCache, clearHandoffCache]) {
      await assert.rejects(action(), { message: 'pending' });
      assert.deepEqual(local, before);
      assert.deepEqual(await db.all('nodes'), nodes);
      assert.deepEqual(await db.all('changes'), changes);
    }
  });
}

test('新しい版の同期DBには手を加えない', async (t) => {
  const local = fixture(t);
  const db = await cache(t, 3);
  await db.add('nodes', cached);
  await assert.rejects(checkHandoffCache, /version/);
  await assert.rejects(clearHandoffCache, /version/);
  assert.deepEqual(await db.all('nodes'), [cached]);
  assert.ok(local[token]);
});

test('localStorageの文書を検査できなければIndexedDBの複製も消さない', async (t) => {
  const local = fixture(t);
  const db = await cache(t);
  await db.add('nodes', cached);
  local[nodeKey] = 'broken';
  await assert.rejects(clearHandoffCache);
  assert.deepEqual(await db.all('nodes'), [cached]);
  assert.equal(local[nodeKey], 'broken');
  assert.ok(local[token]);
});

test('削除の確定に失敗したら接続設定や他のキャッシュもそのままにする', async (t) => {
  const local = fixture(t);
  const db = await cache(t);
  await db.add('nodes', cached);
  const remove = IDBObjectStore.prototype.delete;
  t.mock.method(IDBObjectStore.prototype, 'delete', function (this: IDBObjectStore, range: IDBKeyRange) {
    const deletion = remove.call(this, range);
    deletion.onsuccess = () => this.transaction.abort();
    return deletion;
  });
  await assert.rejects(clearHandoffCache);
  assert.deepEqual(await db.all('nodes'), [cached]);
  assert.ok(local[token]);
});
