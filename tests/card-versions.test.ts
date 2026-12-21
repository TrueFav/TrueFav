import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import type { Remote } from 'remotestoragejs/release/types/remote';
import { CardVersions } from '../src/lib/card-versions';
import type { CloudCredentials } from '../src/lib/cloud-auth';
import { installDrivePagination } from '../src/lib/drive-pagination';
import { commitWrites, request } from '../src/lib/indexed-db';
import {
  CARD_VERSIONS_KEY,
  countPending,
  getMeta,
  handoffTransaction,
  listPending,
  markAllPending,
  markSynced,
  removePosts,
  saveNote,
  setMeta,
} from '../src/lib/repository';

const account: CloudCredentials = {
  provider: 'dropbox',
  address: 'demo@example.invalid',
  accountId: 'first',
  clientId: 'test',
  token: 'not-a-real-token',
};

async function fixture(t: TestContext) {
  assert.equal(indexedDB, memory);
  await request(memory.deleteDatabase('truefav'));
  t.after(async () => {
    await request(memory.deleteDatabase('truefav'));
  });
  const saved = await saveNote({ memo: 'このメモは照合用の記録に保存しない' });
  const base = '/truefav/posts/';
  const file = saved.id + '.json';
  let downloads = 0;
  let revision: string | undefined = 'rev-1';
  const get: Remote['get'] = async (path) => {
    if (path === base) return { statusCode: 200, body: { [file]: { ETag: revision } } };
    assert.equal(path, base + file);
    downloads++;
    return { statusCode: 200, revision, body: saved };
  };
  const remote = { get } as Remote;
  const initial = await CardVersions.load(account);
  assert.ok(initial);
  await initial.remember(remote, saved.id, { statusCode: 200, revision, body: saved });
  await initial.save([saved]);
  const data = JSON.stringify(await getMeta(CARD_VERSIONS_KEY));
  assert.doesNotMatch(data, /このメモ|example.invalid|not-a-real-token|notes.truefav/);

  async function check(
    opts: { credentials?: CloudCredentials; skipListing?: boolean; during?: () => Promise<void> } = {},
  ) {
    const versions = await CardVersions.load(opts.credentials ?? account);
    assert.ok(versions);
    downloads = 0;
    try {
      await versions.read(remote, async () => {
        if (!opts.skipListing) await remote.get(base);
        await remote.get(base + file);
        await opts.during?.();
      });
    } finally {
      assert.equal(remote.get, get);
    }
    return downloads;
  }
  return {
    saved,
    check,
    refreshListing: async () => {
      await remote.get(base);
    },
    change: (next?: string) => {
      revision = next;
    },
    initial,
  };
}

test('照合中に一覧で新しい版を検知したときは確認待ちを残す', async (t) => {
  const { saved, check, change, refreshListing } = await fixture(t);
  await markSynced(saved.id, saved.updatedAt);
  await markAllPending();
  assert.equal(
    await check({
      during: async () => {
        change('rev-2');
        await refreshListing();
      },
    }),
    0,
  );
  assert.equal(await countPending(), 1);
  assert.equal(await check(), 1);
});

test('Driveで同名の別ファイルに置き換わると、同じ版表示でも取得する', async (t) => {
  const { saved } = await fixture(t);
  const drive = { ...account, provider: 'googledrive' as const };
  const folder = '/truefav/posts/';
  const title = saved.id + '.json';
  const response = { statusCode: 200, revision: 'rev-1', body: saved };
  let fileId = 'original';
  let reads = 0;
  const backend = {
    _getFolder: async (_path: string): Promise<unknown> => undefined,
    _getFileId: async () => 'posts',
    _fileIdCache: new Map<string, string>(),
    _request: async () => ({
      status: 200,
      responseText: JSON.stringify({
        items: [{ id: fileId, title, mimeType: 'application/json', etag: 'rev-1' }],
      }),
    }),
    stripQuotes: (value: string) => value,
    get: async (path: string) => {
      if (path === folder) return backend._getFolder('/remotestorage' + path);
      reads++;
      return response;
    },
  };
  installDrivePagination(backend);
  const remote = backend as unknown as Remote;
  await markSynced(saved.id, saved.updatedAt);
  for (const [id, expected] of [
    ['original', 1],
    ['original', 0],
    ['replacement', 1],
  ] as const) {
    fileId = id;
    reads = 0;
    await markAllPending();
    const versions = await CardVersions.load(drive);
    assert.ok(versions);
    await versions.read(remote, async () => {
      await remote.get(folder);
      await remote.get(folder + title);
    });
    assert.equal(reads, expected);
    await markSynced(saved.id, saved.updatedAt);
    await versions.save([saved]);
  }
});

test('照合済みの版でも本物の送信待ちや、アカウント・版の異なるカードを省略しない', async (t) => {
  const { saved, check, change } = await fixture(t);
  await markAllPending();
  assert.equal(await check(), 1);
  assert.equal(await countPending(), 1);
  await markSynced(saved.id, saved.updatedAt);
  await markAllPending();
  for (const other of [
    { accountId: 'second' },
    { clientId: 'different' },
    { address: 'second@example.invalid' },
    { provider: 'googledrive' as const },
  ]) {
    assert.equal(await check({ credentials: { ...account, ...other } }), 1);
  }
  assert.equal(await check({ skipListing: true }), 1);
  change(undefined);
  assert.equal(await check(), 1);
  change('rev-2');
  assert.equal(await check(), 1);
  assert.equal(await countPending(), 1);
  change('rev-1');
  assert.equal(await check({ credentials: { ...account, token: 'renewed' } }), 0);
  assert.equal(await countPending(), 0);
});

test('全件照合の中断と照合中の追記で同期待ちを消さない', async (t) => {
  const { saved, check } = await fixture(t);
  await markSynced(saved.id, saved.updatedAt);
  await markAllPending();
  await assert.rejects(
    check({
      during: async () => {
        throw new Error('offline');
      },
    }),
    /offline/,
  );
  assert.equal(await countPending(), 1);
  const updated = await check({
    during: async () => {
      await saveNote({ memo: '照合中に追記' }, saved);
    },
  });
  assert.equal(updated, 0);
  assert.equal((await listPending())[0]?.memo, '照合中に追記');
  assert.equal(await check(), 1);
  assert.equal(await countPending(), 1);
});

test('端末の更新日時が一致しても内容が違う場合や壊れた照合記録は使わない', async (t) => {
  const { saved, check } = await fixture(t);
  await markSynced(saved.id, saved.updatedAt);
  await markAllPending();
  const tx = await handoffTransaction('readwrite');
  await commitWrites(tx, () => {
    tx.objectStore('posts').put({ ...saved, memo: '更新日時は同じ' });
  });
  assert.equal(await check(), 1);
  await setMeta(CARD_VERSIONS_KEY, { account: 1, rows: 'unexpected' });
  assert.equal(await check(), 1);
  assert.equal(await countPending(), 1);
});

test('削除の反映を省略せず、次の完了時には照合記録から除く', async (t) => {
  const { saved, check, initial } = await fixture(t);
  await markSynced(saved.id, saved.updatedAt);
  await markAllPending();
  await removePosts([saved.id]);
  assert.equal(await check(), 1);
  assert.equal(await countPending(), 1);
  await initial.save([]);
  const snapshot = await getMeta<{ rows: unknown[] }>(CARD_VERSIONS_KEY);
  assert.deepEqual(snapshot?.rows, []);
});
