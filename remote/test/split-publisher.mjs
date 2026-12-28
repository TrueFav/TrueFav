// アプリからWorkerまで実際の送受信処理を使い、保存先とOAuthだけをローカルで代替する。
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { saveBookmark, saveNote } from '../../src/lib/repository.ts';
import { buildRemoteIndex, maxBytes } from '../../src/lib/mcp-remote-index.ts';
import { maxParts } from '../../src/lib/mcp-split.ts';
import {
  connectRemoteLinks,
  disconnectRemote,
  inviteRemote,
  pairRemote,
  refreshRemote,
  remoteState,
} from '../../src/lib/mcp-remote.ts';
import { app, origin, setup } from './runtime.mjs';

const { send, call, connect, authorize, cloud, close } = await setup();
const large = process.argv.includes('--large');
const repeated = large ? 934 : 700;
const chars = large ? 11750 : 2000;
const shared = repeated + 2;
const store = new Map();
const storage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
const original = globalThis.fetch;
try {
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value),
      removeItem: (key) => store.delete(key),
    },
  });
  const requests = [];
  let bytes = 0;
  let uploads = 0;
  const downloaded = [];
  const handle = cloud.handle;
  cloud.handle = async (request) => {
    if (new URL(request.url).pathname === '/2/files/upload') uploads++;
    const response = await handle(request);
    if (new URL(request.url).pathname === '/2/files/download') {
      const meta = JSON.parse(response.headers.get('Dropbox-API-Result'));
      downloaded.push(meta.name);
    }
    return response;
  };
  let interrupt = false;
  let loseAck = false;
  globalThis.fetch = async (url, init) => {
    const { origin: host, pathname } = new URL(url);
    assert.equal(host, origin);
    assert.ok(pathname.startsWith('/publisher/'));
    requests.push(pathname);
    if (pathname.includes('/split-')) bytes += Buffer.byteLength(init.body ?? '');
    if (interrupt && pathname.includes('/split-part/')) throw new TypeError('Interrupted');
    const response = await send(pathname, {
      method: init.method,
      headers: { ...init.headers, Origin: app },
      body: init.body,
    });
    if (loseAck && pathname.includes('/split-part/')) {
      assert.equal(response.status, 200);
      await response.text();
      loseAck = false;
      throw new TypeError('Lost response');
    }
    return response;
  };

  const tag = '架空資料';
  const scope = { tag, memos: true, files: false, allowed: [] };
  const tags = [tag];
  for (let n = 0; n < repeated; n++) await saveNote({ title: '記録' + n, memo: '文'.repeat(chars), tags });
  await saveNote({ title: '対象外', memo: '共有しない' });
  const saved = await saveNote({ title: '長文テスト', memo: '本'.repeat(4000) + '文庫本', tags });
  const article = await saveBookmark({ title: '記事テスト', url: 'https://example.org/story', tags }, 'new', {
    text: '物語の結末',
    truncated: false,
  });
  // 旧形式で上限を超えるものが、同じ共有範囲で8ファイルに分かれることを確認する。
  await assert.rejects(buildRemoteIndex(scope), RangeError);
  const { dropbox } = await connectRemoteLinks(origin);
  const code = await connect(new URL(dropbox).searchParams.get('challenge'));
  const started = performance.now();
  await pairRemote(origin, code, scope, 30, { fullMemos: true, articles: true });
  const initial = { bytes, uploads, ms: Math.round(performance.now() - started) };
  const state = await remoteState();
  assert.equal(state.sharedCount, shared);
  assert.equal(state.totalCount, shared + 1);
  assert.ok(state.sharedBytes < maxBytes && state.detailBytes > maxBytes);
  assert.equal(state.detailParts, maxParts);
  assert.equal(state.indexPages, maxParts);
  assert.ok(state.catalogBytes < state.sharedBytes / 4);
  assert.deepEqual(
    requests.filter((path) => path.startsWith('/publisher/split-part/')),
    Array.from({ length: maxParts }, (_, n) => [n + maxParts, n])
      .flat()
      .map((n) => '/publisher/split-part/' + n),
  );
  const sizes = [...cloud.files.values()]
    .filter((file) => file.metadata.name.startsWith('detail-'))
    .map((file) => Buffer.byteLength(file.data));
  assert.equal(sizes.length, maxParts);
  assert.equal(state.largestPartBytes, Math.max(...sizes));
  assert.equal(
    sizes.reduce((n, size) => n + size, 0),
    state.detailBytes,
  );
  // この構成なら最大ファイルも平均からメモ1件分以上は離れない。
  assert.ok(Math.max(...sizes) <= state.detailBytes / maxParts + Math.max(13000, chars * 3 + 300));
  const count = requests.length;
  await refreshRemote();
  assert.equal(requests.length, count);

  const token = await authorize(await inviteRemote(state.key));
  const ask = (name, args = {}) => call(token, 'tools/call', { name, arguments: args });
  const read = async (name, args) => {
    downloaded.length = 0;
    const response = await ask(name, args);
    assert.equal(response.status, 200);
    return (await response.json()).result.structuredContent;
  };
  assert.equal((await read('get_statistics')).cards, shared);
  assert.deepEqual(downloaded, ['snapshot.json']);
  assert.equal((await read('list_tags')).items.find(({ name }) => name === tag).count, shared);
  assert.deepEqual(downloaded, ['snapshot.json']);
  assert.equal((await read('search_bookmarks', { tag: '対象外タグ' })).total, 0);
  assert.deepEqual(downloaded, ['snapshot.json']);
  assert.equal((await read('search_bookmarks', { limit: 1 })).total, shared);
  assert.deepEqual(downloaded, ['snapshot.json', 'index-7.json']);
  for (const query of ['対象外', '文庫本', '物語の結末'])
    assert.equal((await read('search_bookmarks', { query })).total, 0);
  assert.equal((await read('search_bookmarks', { query: '長文テスト' })).total, 1);
  assert.ok(downloaded.includes('index-7.json') && downloaded.length < 9);
  const args = { id: saved.id, detail: 'memo' };
  const { nextOffset } = await read('get_bookmark', args);
  assert.deepEqual(downloaded, ['snapshot.json', 'index-7.json', 'detail-7.json']);
  assert.equal(nextOffset, 4000);
  const tail = async () => (await read('get_bookmark', { ...args, offset: nextOffset })).content;
  assert.equal(await tail(), '文庫本');
  assert.equal((await read('get_bookmark', { id: article.id, detail: 'article' })).content, '物語の結末');

  const snapshot = () =>
    JSON.parse([...cloud.files.values()].find((file) => file.metadata.name === 'snapshot.json').data);
  assert.equal(snapshot().version, 3);
  assert.equal(
    snapshot().pages.reduce((sum, page) => sum + page.count, 0),
    shared,
  );
  const changed = async (expected) => {
    requests.length = 0;
    await refreshRemote();
    assert.deepEqual(requests, [
      '/publisher/split-start',
      ...expected.map((part) => '/publisher/split-part/' + part),
      '/publisher/split-finish',
    ]);
  };
  // タグだけなら詳細ファイルの送信は不要。新しいカードは末尾のファイルだけに足す。
  const tagged = await saveNote({ memo: saved.memo, tags: [...tags, '再利用確認'] }, saved);
  bytes = uploads = 0;
  const startDelta = performance.now();
  await changed([15]);
  const delta = { bytes, uploads, ms: Math.round(performance.now() - startDelta) };
  assert.equal(delta.uploads, 2);
  assert.ok(delta.bytes < initial.bytes / 8);
  assert.equal((await read('search_bookmarks', { query: '再利用確認' })).total, 1);
  if (large) {
    assert.ok(initial.bytes > 32 * 1024 * 1024);
    const batch = async (name, params, verify) => {
      downloaded.length = 0;
      const start = performance.now();
      const ms = await Promise.all(
        Array.from({ length: 8 }, async () => {
          const response = await ask(name, params);
          assert.equal(response.status, 200);
          verify((await response.json()).result.structuredContent);
          return Math.round(performance.now() - start);
        }),
      );
      console.log(name, { ms: ms.sort((a, b) => a - b).join(','), downloads: downloaded.length });
    };
    console.log('LOAD', JSON.stringify({ initial, delta }));
    await batch('search_bookmarks', { query: '再利用確認' }, (result) => assert.equal(result.total, 1));
    await batch('get_bookmark', { ...args, offset: nextOffset }, (result) =>
      assert.equal(result.content, '文庫本'),
    );
  }
  await saveNote({ title: '追記', memo: '追'.repeat(2000), tags });
  loseAck = true;
  uploads = 0;
  await changed([15, 15, 7]);
  assert.equal(uploads, 3);
  assert.equal((await read('get_statistics')).cards, shared + 1);
  const edited = await saveNote({ memo: '本'.repeat(4000) + '改訂版' }, tagged);
  await changed([15, 7]);
  assert.equal(await tail(), '改訂版');
  requests.length = 0;
  await refreshRemote(state.key);
  assert.deepEqual(requests, ['/publisher/split-start', '/publisher/split-finish']);

  // 差分送信が中断された場合に、古い詳細と新しい索引を組み合わせて返さない。
  await saveNote({ memo: '本'.repeat(4000) + '単行本' }, edited);
  requests.length = 0;
  interrupt = true;
  // 通信層の生のエラー文は端末に残さず、再送できる通信断として扱う。
  await assert.rejects(refreshRemote(), { reason: 'network', retryPart: true });
  assert.equal(requests.filter((path) => path.includes('/split-part/')).length, 2);
  assert.equal((await remoteState()).problem, true);
  assert.equal((await remoteState()).problemReason, 'network');
  const blocked = await Promise.all(Array.from({ length: large ? 8 : 1 }, () => ask('get_statistics')));
  for (const response of blocked) assert.equal(response.status, 409);
  interrupt = false;
  requests.length = 0;
  await refreshRemote(state.key);
  assert.equal(requests.filter((path) => path.includes('/split-part/')).length, maxParts * 2);
  assert.equal((await remoteState()).problem, false);
  assert.equal((await remoteState()).problemReason, undefined);
  assert.equal(await tail(), '単行本');
  assert.equal(await disconnectRemote(state.key), true);
  assert.equal(await remoteState(), undefined);
  assert.ok(![...cloud.files.values()].some((file) => file.metadata.name.endsWith('.json')));
  console.log(
    'Split publisher OK',
    state.sharedCount,
    state.sharedBytes,
    state.detailBytes,
    state.detailParts,
  );
} finally {
  globalThis.fetch = original;
  if (storage) Object.defineProperty(globalThis, 'sessionStorage', storage);
  else delete globalThis.sessionStorage;
  await close();
}
