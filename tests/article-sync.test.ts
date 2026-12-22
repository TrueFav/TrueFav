import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { syncArticles, type ArticleProgress } from '../src/lib/article-sync';
import { articleDigest, unpack } from '../src/lib/article-search';
import {
  saveBookmark,
  readArticleBodies,
  removePosts,
  listRecords,
  articleSnapshot,
  mergeRemote,
  updateMemo,
} from '../src/lib/repository';
import type { Remote } from 'remotestoragejs/release/types/remote';

function provider(id: string) {
  const name = id + '.json';
  const state = {
    value: undefined as undefined | Record<string, unknown>,
    version: 0,
    reads: 0,
    puts: 0,
    conflict: false,
  };
  const remote: Pick<Remote, 'get' | 'put'> = {
    async get(path) {
      if (path.endsWith('/'))
        return { statusCode: 200, body: state.value ? { [name]: { ETag: String(state.version) } } : {} };
      assert.equal(path, '/truefav/articles/' + name);
      state.reads++;
      return { statusCode: 200, body: state.value, revision: String(state.version) };
    },
    async put(path, data, mime, options) {
      assert.equal(path, '/truefav/articles/' + name);
      assert.equal(mime, 'application/json');
      if (state.value) assert.equal(options.ifMatch, String(state.version));
      else assert.equal(options.ifNoneMatch, '*');
      if (state.conflict) {
        state.conflict = false;
        state.version++;
        return { statusCode: 412 };
      }
      state.puts++;
      state.value = JSON.parse(String(data));
      return { statusCode: 201, revision: String(++state.version) };
    },
  };
  return { state, remote };
}

test('article-only changes transfer once, retry conditional writes, and delete content on removal', async () => {
  const draft = { url: 'https://sync.example/text', title: 'メモ', text: '概要' };
  const page = await saveBookmark(draft, 'capture', { text: '最初の版', truncated: false });
  const { state, remote } = provider(page.id);
  const steps: ArticleProgress[] = [];
  const sync = async () =>
    syncArticles(
      remote,
      'A',
      (await listRecords()).filter((p) => p.id === page.id),
      () => {},
      (step) => steps.push(step),
    );
  await sync();
  assert.ok(steps.some((step) => step.sending === 1));
  assert.deepEqual(steps.at(-1), { done: 1, total: 1, sending: 0, receiving: 0 });
  steps.length = 0;
  await saveBookmark(draft, 'capture', { text: '最初の版', truncated: false });
  await sync();
  assert.ok(steps.every((step) => !step.sending && !step.receiving));
  assert.equal(state.puts, 1);
  assert.equal(state.reads, 0);
  await saveBookmark(draft, 'capture', { text: '二番目の版', truncated: false });
  await sync();
  assert.equal(state.reads, 0);
  assert.equal(state.puts, 2);
  state.conflict = true;
  await saveBookmark(draft, 'capture', { text: '更新した内容', truncated: false });
  await sync();
  assert.equal(state.reads, 1, 'read the new server revision on conflict');
  assert.ok(steps.some((step) => step.receiving === 1));
  assert.equal(gunzipSync(Buffer.from(String(state.value!.gzip), 'base64')).toString(), '更新した内容');
  await removePosts([page.id]);
  await sync();
  assert.equal(state.value!.digest, null);
  assert.equal(state.value!.gzip, undefined);
});

test('記事本文の保存直後に応答が途切れても、復旧時に手元の最新版を同期する', async () => {
  const draft = { url: 'https://sync.example/interrupted', title: '本文の再送', text: '概要' };
  const page = await saveBookmark(draft, 'capture', { text: '確認待ちの本文', truncated: false });
  const { state, remote } = provider(page.id);
  const sync = (storage = remote) => syncArticles(storage, 'recovery', [page], () => {});
  const before = (await articleSnapshot()).get(page.id);
  assert.ok(before);

  // サーバーは保存したが、端末には成功の応答も新版の ETag も届かない。
  const interrupted: typeof remote = {
    get: remote.get,
    async put(...args) {
      await remote.put(...args);
      throw new TypeError('通信が切れました');
    },
  };
  await assert.rejects(sync(interrupted), /通信が切れました/);
  assert.equal(state.puts, 1);
  assert.deepEqual((await articleSnapshot()).get(page.id), before);

  // 保存先に残った古い本文を照合し、オフライン中の編集を優先する。
  const latest = '通信が戻る前に書き直した本文';
  await saveBookmark(draft, 'capture', { text: latest, truncated: false });
  await sync();
  assert.equal(await unpack((await readArticleBodies([page.id]))[0]!), latest);
  assert.equal(gunzipSync(Buffer.from(String(state.value!.gzip), 'base64')).toString(), latest);
  assert.equal((await articleSnapshot()).get(page.id)?.confirmed?.etag, String(state.version));

  await sync();
  assert.equal(state.puts, 2, '確認が済んだ本文は再送しない');
  await removePosts([page.id]);
});

test('a newer remote body wins, erroneous and oversized transfers leave prior content intact', async () => {
  const page = await saveBookmark({ url: 'https://sync.example/remote', title: '例', text: '' }, 'capture', {
    text: '以前の本文',
    truncated: false,
  });
  const { state, remote } = provider(page.id);
  const sync = (scope = 'B') => syncArticles(remote, scope, [page], () => {});
  await sync('A');
  const message = '新しい端末から更新';
  state.value = {
    ...state.value,
    updatedAt: '2090-01-01T12:00:00.000Z',
    digest: await articleDigest(message, false),
    gzip: gzipSync(message).toString('base64'),
  };
  await sync();
  const localText = async () => unpack((await readArticleBodies([page.id]))[0]!);
  assert.equal(await localText(), message, 'same ETag in a different account must not skip the read');
  const version = (await articleSnapshot()).get(page.id);
  state.version++;
  state.value = { ...state.value, gzip: gzipSync('破損した値').toString('base64') };
  await assert.rejects(sync());
  state.version++;
  state.value = { ...state.value, gzip: gzipSync('字'.repeat(100_000)).toString('base64') };
  await assert.rejects(sync());
  assert.equal(await localText(), message);
  assert.deepEqual((await articleSnapshot()).get(page.id), version);
  await removePosts([page.id]);
});

test('a restored article cannot undo a removal from another device at the same timestamp', async () => {
  const page = await saveBookmark(
    { url: 'https://sync.example/restore', title: '更新日時の比較', text: '概要' },
    'capture',
    { text: '復元前の本文', truncated: false },
  );
  const local = (await articleSnapshot()).get(page.id)!;
  const { state, remote } = provider(page.id);
  state.value = { format: 1, id: page.id, updatedAt: local.updatedAt, digest: null };
  await syncArticles(remote, 'device-b', [page], () => {});
  assert.equal((await readArticleBodies([page.id]))[0], undefined);
  assert.equal((await articleSnapshot()).get(page.id)?.digest, null);
  assert.equal(state.puts, 0);
  await removePosts([page.id]);
});

test('local edits made during a remote read survive the conditional retry', async () => {
  const draft = { url: 'https://sync.example/inflight', title: '同期中の変更', text: '概要' };
  const page = await saveBookmark(draft, 'capture', { text: '同期待ち', truncated: false });
  const { state, remote } = provider(page.id);
  const old = (await articleSnapshot()).get(page.id)!;
  state.value = {
    format: 1,
    id: page.id,
    updatedAt: old.updatedAt,
    truncated: false,
    digest: await articleDigest('別端末', false),
    gzip: gzipSync('別端末').toString('base64'),
  };
  const read = remote.get;
  remote.get = async (...args) => {
    const response = await read(...args);
    if (state.reads === 1 && !args[0].endsWith('/')) {
      await saveBookmark(draft, 'capture', { text: '新しいローカル版', truncated: false });
    }
    return response;
  };
  await syncArticles(remote, 'inflight', [page], () => {});
  assert.equal(await unpack((await readArticleBodies([page.id]))[0]!), '新しいローカル版');
  assert.equal(gunzipSync(Buffer.from(String(state.value!.gzip), 'base64')).toString(), '新しいローカル版');
  await updateMemo(page.id, '後から追加');
  const latest = (await listRecords()).find((item) => item.id === page.id)!;
  assert.equal(await mergeRemote({ ...page, memo: '古い変更' }), false);
  assert.equal(await mergeRemote({ ...latest, deletedAt: latest.updatedAt }), true);
  assert.equal((await readArticleBodies([page.id]))[0], undefined);
  assert.equal(await mergeRemote(latest), false);
});

test('article sync never requests full text for Meta posts, videos or pixiv works', async () => {
  const { remote } = provider('none');
  let requests = 0;
  remote.get = async () => {
    requests++;
    return { statusCode: 404 };
  };
  const pages = await Promise.all(
    [
      'https://www.instagram.com/p/ABCDEF/',
      'https://www.threads.com/@user/post/abc',
      'https://m.facebook.com/example',
      'https://www.pixiv.net/artworks/2234',
      'https://www.youtube.com/watch?v=abcdefghijk',
    ].map((url) => saveBookmark({ url, title: '作品', text: '入力' })),
  );
  await syncArticles(remote, 'excluded', pages, () => {});
  assert.equal(requests, 0);
  await removePosts(pages.map((p) => p.id));
});
