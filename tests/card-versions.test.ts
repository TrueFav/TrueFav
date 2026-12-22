import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import type { Remote } from 'remotestoragejs/release/types/remote';
import { CardVersions } from '../src/lib/card-versions';
import type { CloudCredentials } from '../src/lib/cloud-auth';
import { installDrivePagination } from '../src/lib/drive-pagination';
import { installDropboxPutFix } from '../src/lib/dropbox-compat';
import { commitWrites, request } from '../src/lib/indexed-db';
import { createNote } from '../src/lib/note';
import {
  CARD_VERSIONS_KEY,
  countPending,
  getMeta,
  handoffTransaction,
  listPending,
  markAllPending,
  markSynced,
  mergeRemote,
  type PendingMemoConflict,
  resolveMemoConflict,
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
    remote,
    base,
    file,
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

// 現在も一致する1件と、過去に削除したカードの照合記録で大量の一覧の経路を通す。
async function largeFixture(t: TestContext) {
  const data = await fixture(t);
  await markSynced(data.saved.id, data.saved.updatedAt);
  await markAllPending();
  const snapshot = await getMeta<{ rows: [string, unknown][] }>(CARD_VERSIONS_KEY);
  assert.ok(snapshot?.rows.length);
  for (let i = 0; i < 512; i++) snapshot.rows.push([String(i), snapshot.rows[0][1]]);
  await setMeta(CARD_VERSIONS_KEY, snapshot);
  const versions = await CardVersions.load(account);
  assert.ok(versions);
  return { ...data, versions };
}

for (const count of [511, 512, 513]) {
  test(`照合記録${count}件で通信断後に再起動し、2端末のメモ編集を両方残す`, async (t) => {
    const { saved, remote, file, base } = await fixture(t);
    await markSynced(saved.id, saved.updatedAt);
    await markAllPending();
    const snapshot = await getMeta<{ rows: [string, unknown][] }>(CARD_VERSIONS_KEY);
    assert.ok(snapshot);
    while (snapshot.rows.length < count)
      snapshot.rows.push([String(snapshot.rows.length), snapshot.rows[0][1]]);
    await setMeta(CARD_VERSIONS_KEY, snapshot);
    const first = await CardVersions.load(account);
    assert.ok(first);
    await assert.rejects(
      first.read(remote, async () => {
        await remote.get(base);
        if (count < 512) await remote.get(base + file);
        else first.addChecked(new Map());
        await saveNote({ memo: '端末Aの追記' }, saved);
        throw new Error('offline');
      }),
      /offline/,
    );
    assert.equal((await listPending())[0].memo, '端末Aの追記');

    // プロセス内の比較結果を捨て、保存済みの照合記録だけで再開する。
    await markAllPending();
    const next = await CardVersions.load(account);
    assert.ok(next);
    const other = {
      ...saved,
      memo: '端末Bの追記',
      updatedAt: new Date(Date.parse(saved.updatedAt) + 1000).toISOString(),
    };
    let reads = 0;
    remote.get = async (path) => {
      if (path === base) return { statusCode: 200, body: { [file]: { ETag: 'remote-new' } } };
      reads++;
      return { statusCode: 200, revision: 'remote-new', body: other };
    };
    const conflicts: PendingMemoConflict[] = [];
    await next.read(remote, async () => {
      assert.deepEqual((await remote.get(base)).body, { [file]: { ETag: 'remote-new' } });
      const fileResult = await remote.get(base + file);
      assert.deepEqual(fileResult.body, other);
      await mergeRemote(other, { onConflict: (item) => conflicts.push(item) });
    });
    assert.equal(reads, 1);
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].localMemo, '端末Aの追記');
    assert.equal(conflicts[0].remoteMemo, '端末Bの追記');
    const local = (await listPending())[0];
    assert.equal(local.kind, 'bookmark');
    await saveNote({ memo: '確認中に再編集' }, local);
    await assert.rejects(resolveMemoConflict(conflicts[0], 'remote'));
    assert.equal((await listPending())[0].memo, '確認中に再編集');
  });
}

test('Dropboxの最初の編集前に差分の開始位置を確保し、一覧の再確認に成功した場合だけ採用する', async (t) => {
  const { saved, remote, initial, base, file } = await fixture(t);
  await markSynced(saved.id, saved.updatedAt);
  const records = [
    saved,
    ...(await Promise.all(Array.from({ length: 1999 }, () => createNote({ memo: '架空' })))),
  ];
  const tx = await handoffTransaction('readwrite');
  await commitWrites(tx, () => {
    for (const post of records) tx.objectStore('posts').put(post);
  });
  await Promise.all(
    records.map((post) =>
      initial.remember(remote, post.id, { statusCode: 200, revision: 'rev-1', body: post }),
    ),
  );
  await initial.save(records);
  const listing = Object.fromEntries(records.map((post) => [post.id + '.json', { ETag: 'rev-1' }]));
  const checks: Array<() => Promise<void>> = [];
  for (const kind of ['unchanged', 'changed', 'added', 'interrupted']) {
    const versions = await CardVersions.load(account);
    assert.ok(versions);
    const calls: string[] = [];
    const backend = {
      connected: true,
      token: 'test',
      _initialFetchDone: false,
      _fetchDeltaPromise: null,
      _fetchDeltaCursor: null as string | null,
      _revCache: new Map(),
      _getMetadata() {},
      _uploadSimple() {},
      _shareIfNeeded() {},
      put() {},
      async _request() {
        calls.push('cursor');
        return { status: 200, responseText: '{"cursor":"before-listing"}' };
      },
      async get(path: string) {
        assert.equal(path, base);
        calls.push('list');
        assert.equal(backend._fetchDeltaCursor, null);
        const body = { ...listing };
        if (calls.length > 1) {
          if (kind === 'interrupted') throw new Error('offline');
          if (kind === 'changed') body[file] = { ETag: 'rev-2' };
          if (kind === 'added') body['1.json'] = { ETag: 'new' };
        }
        return { statusCode: 200, body };
      },
    };
    installDropboxPutFix(backend);
    const folder = backend as unknown as Remote;
    await versions.read(folder, async () => {
      assert.deepEqual((await folder.get(base)).body, {});
      versions.addChecked(new Map());
    });
    checks.push(async () => {
      const read = versions.read(folder, () => folder.get(base));
      if (kind === 'interrupted') await assert.rejects(read, /offline/);
      else {
        const { body } = await read;
        assert.ok(body && typeof body === 'object' && Object.hasOwn(body, file));
      }
      assert.deepEqual(calls, ['list', 'cursor', 'list']);
      assert.equal(backend._fetchDeltaCursor, kind === 'unchanged' ? 'before-listing' : null);
    });
  }
  await saveNote({ memo: '送信前の編集' }, saved);
  for (const check of checks) await check();
  assert.deepEqual(
    (await listPending()).map((post) => post.memo),
    ['送信前の編集'],
  );
});

test('今回取得した一覧の全行が検証できた場合だけ同じ同期内の再取得を省ける', async (t) => {
  const { base, remote, saved, versions } = await largeFixture(t);
  const get = remote.get;
  let extra = true;
  remote.get = async (path, options) => {
    const result = await get(path, options);
    if (!extra || path !== base) return result;
    assert.ok(result.body && typeof result.body === 'object');
    return { ...result, body: { ...result.body, '123.json': { ETag: 'new' } } };
  };
  await versions.read(remote, async () => {
    assert.equal(versions.checkedListing, undefined);
    await remote.get(base);
    assert.equal(versions.checkedCount, 1);
    assert.equal(versions.checkedListing, undefined, '新規ファイルがある');
  });
  extra = false;
  await versions.read(remote, async () => {
    await remote.get(base);
    assert.deepEqual(versions.checkedListing?.get(saved.id), saved);
  });
  assert.equal(versions.checkedListing, undefined, '完了後の一覧は使い回さない');
  await saveNote({ memo: '未送信の編集' }, saved);
  await versions.read(remote, async () => {
    await remote.get(base);
    assert.equal(versions.checkedListing, undefined);
  });
  assert.equal((await listPending())[0]?.memo, '未送信の編集');
});

test('一括照合の途中の編集は未送信のまま保持し、最後の1件でも実際の一覧に戻す', async (t) => {
  const { base, file, remote, saved, versions } = await largeFixture(t);
  const get = remote.get;
  remote.get = async (path, options) => (options?.ifNoneMatch ? { statusCode: 304 } : get(path, options));
  await versions.read(remote, async () => {
    assert.deepEqual((await remote.get(base)).body, {});
    await saveNote({ memo: '照合中の編集' }, saved);
    const posts = new Map();
    versions.addChecked(posts);
    assert.equal(posts.get(saved.id)?.memo, saved.memo);
  });
  const pending = await listPending();
  assert.equal(pending[0]?.memo, '照合中の編集');
  assert.ok(versions.needsRead(pending));
  await versions.read(remote, async () => {
    const listing = await remote.get(base, { ifNoneMatch: 'folder' });
    assert.deepEqual(listing.body, { [file]: { ETag: 'rev-1' } });
    const posts = new Map();
    versions.addChecked(posts);
    assert.equal(posts.size, 0);
  });
  assert.equal(await countPending(), 1);
});

test('一括照合で一覧を取得できなければ送信判定を止め、次回の一覧で改めて照合する', async (t) => {
  const { base, remote, saved, versions } = await largeFixture(t);
  await assert.rejects(
    versions.read(remote, async () => {
      assert.deepEqual((await remote.get(base)).body, {});
      throw new Error('offline');
    }),
    /offline/,
  );
  await assert.rejects(versions.read(remote, async () => versions.addChecked(new Map())));
  assert.equal(await countPending(), 1);
  await versions.read(remote, async () => {
    assert.deepEqual((await remote.get(base)).body, {});
    const posts = new Map();
    versions.addChecked(posts);
    assert.equal(posts.get(saved.id)?.memo, saved.memo);
  });
  assert.equal(await countPending(), 0);
});

test('一括照合中に保存先の版が変わったカードはその後も通常の読み込み対象に残す', async (t) => {
  const { base, file, remote, versions, change } = await largeFixture(t);
  await versions.read(remote, async () => {
    assert.deepEqual((await remote.get(base)).body, {});
    change('rev-2');
    assert.deepEqual((await remote.get(base)).body, { [file]: { ETag: 'rev-2' } });
    const posts = new Map();
    versions.addChecked(posts);
    assert.equal(posts.size, 0);
  });
  assert.equal(await countPending(), 1);
});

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
