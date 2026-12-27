import 'fake-indexeddb/auto';
import { forceCloseDatabase, indexedDB as memory } from 'fake-indexeddb';
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import RemoteStorage from 'remotestoragejs';
import { normalizePost } from '../src/lib/validation';
import { installDrivePagination } from '../src/lib/drive-pagination';
import { installDriveFolderFix } from '../src/lib/drive-folders';
import { installDrivePutFix } from '../src/lib/drive-upload';
import { installDropboxPutFix, prepareDropboxCursor } from '../src/lib/dropbox-compat';
import { syncAdvice } from '../src/ui/sync-status';
import {
  choosePendingMemo,
  cloudFileAccess,
  connectProvider,
  pendingMemoConflicts,
  startSync,
  syncNow,
  disconnectStorage,
  type SyncState,
} from '../src/lib/sync';
import type { CloudCredentials } from '../src/lib/cloud-auth';
import {
  saveBookmark,
  saveNote,
  removePosts,
  savePost,
  updateMemo,
  updateTags,
  updateTrash,
  listRecords,
  listPending,
  listArticleIndexes,
  readArticleBodies,
  articleSnapshot,
  CARD_VERSIONS_KEY,
  metaTransaction,
  restoreBatch,
  getMeta,
  setMeta,
} from '../src/lib/repository';
import { syncArticles } from '../src/lib/article-sync';
import { matchesRemoteCard } from '../src/lib/mcp-scope';
import { createNote, isNoteUrl } from '../src/lib/note';
import {
  cardPinPrefix,
  importPins,
  listCardPins,
  listTagPins,
  reorderPins,
  setCardPin,
} from '../src/lib/pins';
import { createPreferenceStore } from '../src/lib/library-preferences';
import { createShortcutStore, libraryShortcutsKey } from '../src/lib/library-shortcuts';
import { commitWrites } from '../src/lib/indexed-db';
import { decodePack, encodePack, groupOf, packName } from '../src/lib/packed-format';
import { prepareArticle, searchArticles, unpack } from '../src/lib/article-search';
import { attached } from './image-fixture';
import { gunzipSync } from 'node:zlib';
import configured from '../truefav.config.json';
import type { Bookmark, Favorite } from '../src/lib/types';

async function ready(rs: RemoteStorage) {
  await new Promise<void>((resolve) => rs.on('ready', () => resolve()));
}

async function createBackend(provider: 'googledrive' | 'dropbox') {
  const rs = new RemoteStorage({
    cache: true,
    changeEvents: { local: false, window: false, remote: true, conflict: true },
  });
  rs.stopSync();
  await ready(rs);
  rs.setBackend(provider);
  rs.setApiKeys({ [provider]: 'fixture-public-key' });
  assert.equal(
    rs.remote,
    provider === 'googledrive' ? rs.googledrive : rs.dropbox,
    'the actual provider adapter must replace WireClient',
  );
  if (provider === 'googledrive') {
    installDrivePagination(rs.googledrive);
    installDriveFolderFix(rs.googledrive);
    installDrivePutFix(rs.googledrive);
  } else installDropboxPutFix(rs.dropbox);
  await rs.remote.configure({
    token: 'fixture-token',
    userAddress: 'alice@example.test',
  });
  rs.stopSync();
  return rs;
}

async function dispose(rs: RemoteStorage) {
  const done = new Promise<void>((resolve) => rs.on('disconnected', () => resolve()));
  rs.setApiKeys({ googledrive: '', dropbox: '' });
  rs.disconnect();
  await done;
  await ready(rs);
  rs.stopSync();
  (rs.local as { closeDB?: () => void })?.closeDB?.();
}

const documentA = { id: '123', text: 'クラウドに保存', tags: ['旅行'] };
const documentB = { ...documentA, tags: ['読書'] };
const postPath = '/truefav/posts/123.json';

async function checkArticles(rs: RemoteStorage, provider: string) {
  const draft = {
    url: 'https://sample.example/' + provider,
    title: provider,
    text: '概要',
  };
  const body = '見つけたお店の記録。'.repeat(300);
  const page = await saveBookmark(draft, 'capture', {
    text: body,
    truncated: false,
  });
  const path = '/truefav/articles/' + page.id + '.json';
  const sync = () => syncArticles(rs.remote, provider, [page], () => {});
  try {
    await sync();
    const first = await rs.remote.get(path);
    assert.equal(first.statusCode, 200);
    const value = typeof first.body === 'string' ? JSON.parse(first.body) : first.body;
    assert.equal(gunzipSync(Buffer.from(value.gzip, 'base64')).toString(), body);
    await saveBookmark(draft, 'capture', {
      text: '新しい本文',
      truncated: false,
    });
    await sync();
    const latest = await rs.remote.get(path);
    const record = typeof latest.body === 'string' ? JSON.parse(latest.body) : latest.body;
    assert.equal(gunzipSync(Buffer.from(record.gzip, 'base64')).toString(), '新しい本文');
  } finally {
    await removePosts([page.id]);
  }
}

const article = {
  text: '湖畔の喫茶店で白桃ソーダを頼みました。\n' + '窓際の席から湖を眺めます。'.repeat(100),
  truncated: false,
};

// 端末を替えるときは、模擬サーバーだけを残し、試験用のメモリ上のDBを作り直す。
async function freshLibrary() {
  assert.equal(indexedDB, memory);
  await new Promise<void>((resolve, reject) => {
    const request = memory.deleteDatabase('truefav');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
  assert.deepEqual(await listRecords(), []);
  assert.equal((await articleSnapshot()).size, 0);
  assert.equal((await listArticleIndexes()).size, 0);
}

type ReadCard = (id: string) => Favorite;
type EditCard = (id: string, value: Favorite) => Promise<void>;

function packedCard(id: string, raw: unknown) {
  const pack = raw as { format: number; name: string; cards: Favorite[] };
  assert.equal(pack?.format, 1);
  assert.equal(pack.name, groupOf(id));
  const cards = pack.cards.filter((card) => card.id === id);
  assert.equal(cards.length, 1, '指定したカードが正しいグループに1件だけある');
  return cards[0];
}

// 別端末の更新も実際の形式で行い、同居するカードと移行元の版を保つ。
function packedFixture(
  read: (name: string) => unknown,
  write: (name: string, value: unknown) => void,
): [ReadCard, EditCard] {
  return [
    (id) => packedCard(id, read(groupOf(id))),
    async (id, value) => {
      const name = groupOf(id);
      const { records, originals } = await decodePack(name, read(name));
      assert.ok(records.has(id));
      assert.equal(value.id, id);
      records.set(id, value);
      const pack = await encodePack(name, [...records.values()], originals);
      write(name, JSON.parse(pack.text));
    },
  ];
}

const noteInput = {
  title: '旅の覚え書き',
  memo: '集合は駅前',
  tags: ['旅行', 'AI用'],
};

// 各サービスの模擬 API がカードを保存する前と、保存後に応答を返す直前で通信を止める。
// 復旧時に同じ内容を送り直しても件数は変わらないので、転送した本文と版の数も確認する。
async function checkInterruptedUploads(
  context: TestContext,
  id: string,
  readUploaded: ReadCard,
  remoteVersion: () => number,
  state: () => SyncState,
) {
  const serve = globalThis.fetch;
  const attempts: string[] = [];
  let cut: 'before' | 'after' | undefined;
  context.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, options: RequestInit = {}) => {
    const url = new URL(String(input));
    const upload = url.searchParams.has('upload_id') || url.pathname === '/2/files/upload';
    if (!upload) return serve(input, options);
    const body = packedCard(id, JSON.parse(String(options.body)));
    assert.ok(body.memo);
    attempts.push(body.memo);
    if (cut === 'before') throw new TypeError('offline before upload');
    const result = await serve(input, options);
    if (cut === 'after') throw new TypeError('lost upload response');
    return result;
  });

  const start = remoteVersion();
  async function interrupt(memo: string, stage: 'before' | 'after') {
    const last = state().lastSynced;
    await updateMemo(id, memo);
    cut = stage;
    try {
      await assert.rejects(syncNow());
    } finally {
      cut = undefined;
    }
    assert.equal(state().status, 'error');
    assert.equal(state().lastSynced, last);
    assert.equal((await listPending()).find((row) => row.id === id)?.memo, memo);
  }

  await interrupt('送信前に切断', 'before');
  assert.equal(remoteVersion(), start);
  await updateMemo(id, 'オフラインで追記');
  await syncNow();
  assert.equal(readUploaded(id)?.memo, 'オフラインで追記');
  assert.equal(remoteVersion(), start + 1);
  assert.deepEqual(attempts, ['送信前に切断', 'オフラインで追記']);

  await interrupt('応答だけ喪失', 'after');
  assert.equal(readUploaded(id)?.memo, '応答だけ喪失');
  await syncNow();
  assert.equal(state().status, 'connected');
  assert.equal(attempts.length, 3);
  assert.equal(remoteVersion(), start + 2);
  assert.deepEqual(await listPending(), []);

  await interrupt('応答喪失後に再編集', 'after');
  await updateMemo(id, '復旧前に追記');
  await syncNow();
  assert.equal(state().pendingMemoCount, 0);
  assert.equal(readUploaded(id)?.memo, '復旧前に追記');
  assert.equal(remoteVersion(), start + 4);
  assert.deepEqual(attempts.slice(3), ['応答喪失後に再編集', '復旧前に追記']);
  assert.deepEqual(await listPending(), []);
}

async function checkRestoredDevice(
  provider: 'googledrive' | 'dropbox',
  readUploaded: ReadCard,
  remoteVersion: () => number,
  beforeLogin: number,
) {
  const records = await listRecords();
  assert.equal(records.length, 3);
  assert.deepEqual(records.find((item) => item.kind === 'post')?.tags, ['remote']);
  const note = records.find((item) => isNoteUrl(item.url));
  assert.ok(note?.kind === 'bookmark');
  assert.equal(note.title, noteInput.title);
  assert.equal(note.memo, noteInput.memo);
  assert.deepEqual(note.tags, noteInput.tags);
  assert.equal(readUploaded(note.id)?.url, note.url);
  const page = records.find((item) => item.url === 'https://cafe.example/' + provider);
  assert.ok(page?.kind === 'bookmark');
  assert.equal(page.title, '喫茶店の記録');
  assert.equal(page.text, '訪問時の概要');
  assert.equal(page.memo, '拡張で書いたメモ');
  assert.deepEqual(page.tags, ['旅行', '喫茶店']);
  assert.deepEqual(page.attachments, attached());

  // 本文の復元に加え、新端末で作った索引だけで本文中の語を検索できることを確かめる。
  const [body] = await readArticleBodies([page.id]);
  assert.ok(body);
  assert.equal(await unpack(body), article.text);
  const hits = await searchArticles(
    [page],
    await listArticleIndexes(),
    '白桃ソーダ',
    readArticleBodies,
    new AbortController().signal,
  );
  assert.match(hits.get(page.id)?.excerpt ?? '', /白桃ソーダ/);

  await syncNow();
  assert.equal(remoteVersion(), beforeLogin, '復元や再読み込みで保存先を書き換えない');
  assert.deepEqual(await listRecords(), records);
  assert.deepEqual(await listPending(), []);

  // 復元後のメモ修正はカードだけを更新し、本文を送り直さない。
  await updateMemo(page.id, '別端末のメモ');
  await syncNow();
  assert.equal(readUploaded(page.id)?.memo, '別端末のメモ');
  assert.equal(remoteVersion(), beforeLogin + 1);
  assert.deepEqual(await listPending(), []);
}

// 拡張版で作った単独メモをWeb版で開いて保存し、通信断の間に両端末で変更する。
async function checkNoteConflict(
  context: TestContext,
  readUploaded: ReadCard,
  editRemote: EditCard,
  remoteVersion: () => number,
  state: () => SyncState,
  reopen: (account?: CloudCredentials) => Promise<void>,
) {
  const note = (await listRecords()).find((item) => isNoteUrl(item.url));
  assert.ok(note?.kind === 'bookmark');
  const scope = { tag: 'AI用', memos: true };
  assert.equal(matchesRemoteCard(note, scope), true);
  const { id } = note;
  const account = await getMeta<CloudCredentials>('truefav:sync-credentials');
  assert.ok(account?.expiresAt);
  const last = state().lastSynced;
  const serve = globalThis.fetch;
  const writes: Bookmark[] = [];
  const denied: string[] = [];
  let offline = false;
  context.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, options: RequestInit = {}) => {
    const url = new URL(String(input));
    if (offline) {
      denied.push(url.pathname);
      return new Response(null, { status: 401 });
    }
    const response = await serve(input, options);
    if (url.searchParams.has('upload_id') || url.pathname === '/2/files/upload') {
      const card = packedCard(id, JSON.parse(String(options.body)));
      assert.equal(card.kind, 'bookmark');
      writes.push(card);
      if (writes.length === 1) throw new TypeError('lost upload response');
    }
    return response;
  });
  const sent = await saveNote({ memo: '集合は改札口' }, note);
  await assert.rejects(syncNow());
  assert.equal(state().status, 'error');
  const uploaded = readUploaded(id);
  assert.ok(uploaded?.kind === 'bookmark');
  assert.equal(uploaded.memo, sent.memo);

  const local = await saveNote({ memo: 'Web版で追記' }, sent);
  const remote = {
    ...uploaded,
    memo: '拡張版で修正',
    tags: ['旅行'],
    updatedAt: new Date(Date.parse(local.updatedAt) + 1).toISOString(),
  };
  await editRemote(id, remote);
  const version = remoteVersion();

  // 認証が切れたままの再起動時は転送せず、同じ保存先に再接続してから比較する。
  await setMeta('truefav:sync-credentials', {
    ...account,
    expiresAt: Date.now() - 1,
  });
  offline = true;
  await reopen();
  assert.equal(state().status, 'error');
  assert.deepEqual(denied, account.provider === 'dropbox' ? ['/oauth2/token'] : []);
  offline = false;
  await reopen(account);
  assert.equal(state().status, 'connected');
  assert.equal(state().pendingMemoCount, 1);
  assert.equal(state().lastSynced, last);
  assert.equal(remoteVersion(), version);
  const [conflict] = pendingMemoConflicts();
  assert.equal(conflict.localMemo, local.memo);
  assert.equal(conflict.remoteMemo, remote.memo);
  const pending = await listPending();
  assert.deepEqual(
    pending.map((record) => record.id),
    [id],
  );
  assert.equal(matchesRemoteCard(pending[0], scope), false, 'メモの保留中もタグの解除を反映する');

  await choosePendingMemo(conflict, 'remote');
  await syncNow();
  assert.equal(state().pendingMemoCount, 0);
  assert.deepEqual(await listPending(), []);
  assert.equal(readUploaded(id)?.memo, remote.memo);
  assert.deepEqual(readUploaded(id)?.tags, remote.tags, '別端末で外した共有タグを戻さない');
  assert.deepEqual(
    writes.map((item) => item.memo),
    [sent.memo, remote.memo],
  );
  assert.ok(writes.every((item) => !Object.hasOwn(item, 'memoBase')));
  const saved = remoteVersion();
  await reopen();
  assert.equal(state().status, 'connected');
  assert.equal(remoteVersion(), saved);
  assert.deepEqual((await listRecords()).find((item) => item.id === id)?.tags, remote.tags);
}

// 端末ごとに別の IndexedDB を保ち、同じ模擬クラウドに交互に接続する。
// 両方がオフラインの間も、削除記録や編集前の版を含む実際の送信待ちを使う。
async function checkTwoDevices(
  t: TestContext,
  remoteVersion: () => number,
  reopen: (account?: CloudCredentials, offline?: () => Promise<void>) => Promise<void>,
) {
  const second = new IDBFactory();
  const open = memory.open.bind(memory);
  let tablet = false;
  t.mock.method(memory, 'open', (name: string, version?: number) =>
    tablet && name === 'truefav' ? second.open(name, version) : open(name, version),
  );
  async function switchTo(device: 'pc' | 'tablet') {
    const connection = (await metaTransaction()).db;
    const closed = new Promise<void>((resolve) => connection.addEventListener('close', () => resolve()));
    // fake-indexeddb 6 の型宣言だけはインスタンスの代わりにコンストラクターを要求する。
    (forceCloseDatabase as unknown as (db: IDBDatabase) => void)(connection);
    await closed;
    tablet = device === 'tablet';
  }
  const day = 86_400_000;
  const start = Date.now() - 90 * day;
  const account = await getMeta<CloudCredentials>('truefav:sync-credentials');
  assert.ok(account);
  const draft = (title: string) => ({
    title,
    url: 'https://devices.example/' + title,
    text: '',
  });
  const capture = (title: string, text: string) =>
    saveBookmark(draft(title), 'capture', { text, truncated: false });
  const row = async (id: string) => {
    const item = (await listRecords()).find((post) => post.id === id);
    assert.ok(item);
    return item;
  };

  t.mock.timers.enable({ apis: ['Date'], now: start });
  const restored = await capture('restore', '復元前の本文');
  const purged = await capture('purge', '削除前の本文');
  const edited = await capture('edit', '更新前の本文');
  await updateTags([edited.id], ['旅行', 'AI用']);
  assert.equal(await updateTrash([restored, purged], 'move'), 2);
  t.mock.timers.reset();
  await syncNow();
  await reopen(account, async () => {
    await switchTo('tablet');
    assert.deepEqual(await listRecords(), []);
  });
  assert.deepEqual((await row(edited.id)).tags, ['旅行', 'AI用']);
  const initial = remoteVersion();

  await reopen(undefined, async () => {
    // PCはゴミ箱の一方を復元。もう一方は長期間使わずに自動削除まで進む。
    await switchTo('pc');
    t.mock.timers.enable({ apis: ['Date'], now: start + day });
    assert.equal(await updateTrash([await row(purged.id)], 'restore'), 1);
    await updateMemo(purged.id, '古い端末で復元して編集');
    await capture('purge', '古い端末の未送信本文');
    t.mock.timers.reset();
    await updateMemo(edited.id, 'PCで保存したメモ');
    await capture('edit', 'PCの最新版');
    assert.equal(await updateTrash([await row(restored.id)], 'expire'), 1);
    assert.equal((await listPending()).length, 3);

    // タブレットは復元と手動の完全削除を逆に選び、別のカードのAI共有タグも外す。
    await switchTo('tablet');
    t.mock.timers.enable({ apis: ['Date'], now: start + 7 * day });
    assert.equal(await updateTrash([await row(restored.id)], 'restore'), 1);
    await capture('restore', '復元後の新しい本文');
    assert.equal(await updateTrash([await row(purged.id)], 'purge'), 1);
    await updateTags([edited.id], ['旅行', '現地']);
    await capture('edit', 'タブレットの旧版');
    t.mock.timers.reset();
    assert.equal((await listPending()).length, 3);
    assert.equal(remoteVersion(), initial);
  });
  assert.deepEqual(await listPending(), []);
  assert.deepEqual((await row(edited.id)).tags, ['旅行', '現地']);

  async function verify() {
    assert.deepEqual(await listPending(), []);
    const page = await row(edited.id);
    assert.ok(page.kind === 'bookmark');
    assert.equal(page.memo, 'PCで保存したメモ');
    assert.deepEqual(page.tags, ['旅行', '現地']);
    assert.equal(matchesRemoteCard(page, { tag: 'AI用', memos: true }), false);
    assert.ok((await row(purged.id)).purged);
    assert.equal((await row(restored.id)).trashedAt, undefined);
    const [updated, recovered, deleted] = await readArticleBodies([edited.id, restored.id, purged.id]);
    assert.ok(updated && recovered);
    assert.equal(await unpack(updated), 'PCの最新版');
    assert.equal(await unpack(recovered), '復元後の新しい本文');
    assert.equal(deleted, undefined);
    const indexes = await listArticleIndexes();
    assert.equal(indexes.has(purged.id), false);
    const hits = await searchArticles(
      [page],
      indexes,
      '最新版',
      readArticleBodies,
      new AbortController().signal,
    );
    assert.match(hits.get(page.id)?.excerpt ?? '', /PCの最新版/);
  }
  await reopen(undefined, () => switchTo('pc'));
  await verify();
  const settled = remoteVersion();
  await reopen(undefined, () => switchTo('tablet'));
  await verify();
  await reopen(undefined, () => switchTo('pc'));
  await verify();
  assert.equal(remoteVersion(), settled, '両端末で再同期しても同じ版を書き直さない');
}

// 長く使っていなかった端末では、同期先を読めるようになる前にゴミ箱の期限が来る。
async function checkOfflineTrash(
  context: TestContext,
  readUploaded: ReadCard,
  editRemote: EditCard,
  remoteVersion: () => number,
  state: () => SyncState,
  reopen: (account?: CloudCredentials) => Promise<void>,
) {
  const day = 86_400_000;
  const start = Date.now() - 45 * day;
  const create = (title: string) =>
    saveBookmark({ url: 'https://offline.example/' + title, title, text: '' }, 'capture', article);
  context.mock.timers.enable({ apis: ['Date'], now: start });
  const restored = await create('restored');
  const expired = await create('expired');
  const edited = await create('edited');
  assert.equal(await updateTrash([restored, expired], 'move'), 2);
  context.mock.timers.reset();
  await syncNow();
  const account = await getMeta<CloudCredentials>('truefav:sync-credentials');
  assert.ok(account?.expiresAt);
  const trash = readUploaded(restored.id);
  assert.ok(trash?.trashedAt);
  const later = new Date(start + day).toISOString();
  const remote = { ...trash, memo: '別の端末で復元', updatedAt: later };
  delete remote.trashedAt;
  await editRemote(restored.id, remote);
  await editRemote(edited.id, {
    ...edited,
    title: '別の端末で改題',
    updatedAt: later,
  });
  const version = remoteVersion();

  await updateMemo(edited.id, '手元で追記');
  const stale = (await listRecords()).filter((item) => item.id === restored.id || item.id === expired.id);
  assert.equal(await updateTrash(stale, 'expire'), 2);
  assert.deepEqual(await readArticleBodies(stale.map((p) => p.id)), [undefined, undefined]);
  await setMeta('truefav:sync-credentials', {
    ...account,
    expiresAt: Date.now() - 1,
  });
  const offline = context.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 401 }));
  await reopen();
  assert.equal(state().status, 'error');
  assert.equal(remoteVersion(), version);
  assert.equal((await listPending()).length, 3);
  offline.mock.restore();
  await reopen(account);
  assert.equal(state().status, 'connected');
  assert.deepEqual(await listPending(), []);
  assert.equal(readUploaded(restored.id)?.memo, remote.memo, '手元の自動削除で別端末の復元を消さない');
  const deletion = readUploaded(expired.id);
  assert.ok(deletion?.purged, '復元されなかったカードは完全に削除する');
  assert.equal(Object.hasOwn(deletion, 'expired'), false, '期限切れの照合情報は端末内にだけ残す');
  const combined = readUploaded(edited.id);
  assert.ok(combined?.kind === 'bookmark');
  assert.equal(combined.memo, '手元で追記');
  assert.equal(combined.title, '別の端末で改題');
  const settled = remoteVersion();
  await reopen();
  assert.equal(state().status, 'connected');
  assert.equal(remoteVersion(), settled, '再起動しても同じ変更を再送しない');
  const [body, removed] = await readArticleBodies([restored.id, expired.id]);
  assert.ok(body);
  assert.equal(await unpack(body), article.text);
  assert.equal(removed, undefined);
  assert.equal((await listRecords()).find((p) => p.id === restored.id)?.memo, remote.memo);
}

// 原本の通信中に同期側でトークンが更新されることもある。古い応答と今の拒否を分けて試す。
async function checkDriveFileRejection(context: TestContext, state: () => SyncState, removed: string[]) {
  const serve = globalThis.fetch;
  const access = cloudFileAccess();
  assert.ok(access);
  const read = () =>
    access.read('https://drive.google.com/file/d/example/view', new AbortController().signal);
  let finish!: (response: Response) => void;
  const delayed = new Promise<Response>((resolve) => (finish = resolve));
  let reads = 0;
  let token = 'renewed-token';
  context.mock.method(chrome.identity, 'getAuthToken', async ({ scopes }: { scopes: string[] }) => ({
    token,
    grantedScopes: scopes,
  }));
  context.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, options: RequestInit = {}) => {
    if (new URL(String(input)).pathname === '/drive/v3/files/example') {
      reads++;
      return reads === 1 ? delayed : new Response(null, { status: 401 });
    }
    // 共通の模擬 API は最初のトークンだけを受け付ける。
    const headers = new Headers(options.headers);
    if (headers.get('Authorization') === 'Bearer renewed-token')
      headers.set('Authorization', 'Bearer fixture-token');
    return serve(input, { ...options, headers });
  });

  const stale = read();
  await syncNow();
  finish(new Response(null, { status: 401 }));
  await assert.rejects(stale, /接続/);
  assert.equal(state().status, 'connected');
  assert.ok(cloudFileAccess());

  const previousSync = state().lastSynced;
  await assert.rejects(read(), /接続/);
  assert.equal(state().status, 'error');
  assert.equal(state().lastSynced, previousSync);
  assert.equal(cloudFileAccess(), undefined);
  await assert.rejects(read(), /認証/);

  token = 'fixture-token';
  await syncNow();
  assert.deepEqual(removed, ['renewed-token']);
  assert.equal(state().status, 'connected');
  assert.ok(cloudFileAccess());
  assert.equal(reads, 2, '認証が回復しても原本の読み取りは利用者の操作を待つ');
}

// 有効期限が残っていても、Dropbox 側の許可が取り消されることがある。
// 開いたままの画面では送信時、再起動時は最初の読み込みで 401 を返す。
async function checkDropboxRejection(
  context: TestContext,
  id: string,
  readUploaded: ReadCard,
  remoteVersion: () => number,
  state: () => SyncState,
  restart?: () => Promise<void>,
) {
  const key = 'truefav:sync-credentials';
  const before = await getMeta<CloudCredentials>(key);
  assert.ok(before?.accountId && before.expiresAt && before.expiresAt > Date.now() + 60_000);
  const version = remoteVersion();
  const previousSync = state().lastSynced;
  const serve = globalThis.fetch;
  const writes: string[] = [];
  let rejected = false;
  let refreshes = 0;
  let prematureTransfers = 0;
  context.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, options: RequestInit = {}) => {
    const { pathname } = new URL(String(input));
    if (pathname === '/oauth2/token') {
      refreshes++;
      // 更新結果が別人のものなら、どのデータ API にも使ってはいけない。
      if (refreshes === 1)
        return Response.json({
          account_id: 'other',
          access_token: 'wrong-owner',
          token_type: 'bearer',
          expires_in: 14_400,
        });
      if (refreshes === 2) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      return serve(input, options);
    }

    const upload = pathname === '/2/files/upload';
    if (!rejected && (restart || upload)) {
      rejected = true;
      return new Response(null, { status: 401 });
    }
    if (rejected && refreshes < 3) {
      prematureTransfers++;
      return new Response(null, { status: 403 });
    }
    if (upload) writes.push(packedCard(id, JSON.parse(String(options.body))).memo ?? '');
    return serve(input, options);
  });

  await updateMemo(id, '期限前に拒否されたメモ');
  if (restart) await restart();
  else await assert.rejects(syncNow(), /認証|接続/);
  assert.ok(rejected);
  assert.equal(state().status, 'error');
  assert.equal(refreshes, 0, '転送中に rs.js が独自にトークンを更新しない');

  await updateMemo(id, '再試行前に追記');
  await assert.rejects(syncNow(), /アカウント/);
  await assert.rejects(syncNow(), /認証/);
  assert.equal(prematureTransfers, 0);
  assert.equal(state().lastSynced, previousSync);
  assert.deepEqual(await getMeta(key), before);
  assert.equal((await listPending()).find((row) => row.id === id)?.memo, '再試行前に追記');
  assert.equal(remoteVersion(), version);

  await syncNow();
  assert.equal(refreshes, 3);
  assert.equal(state().status, 'connected');
  assert.deepEqual(writes, ['再試行前に追記']);
  assert.equal(readUploaded(id)?.memo, '再試行前に追記');
  assert.equal(remoteVersion(), version + 1);
  assert.deepEqual(await listPending(), []);
}

// 認証が戻る前にメモを追記する。古い版を先に送った場合も検出できるよう、本文を数える。
async function checkExpiredSession(
  context: TestContext,
  id: string,
  readUploaded: ReadCard,
  remoteVersion: () => number,
  state: () => SyncState,
  reopen?: (account: CloudCredentials) => Promise<void>,
) {
  const key = 'truefav:sync-credentials';
  const before = await getMeta<CloudCredentials>(key);
  assert.ok(before?.accountId);
  const version = remoteVersion();
  const previousSync = state().lastSynced;
  const original = readUploaded(id)?.memo;
  const pendingMemo = async () => (await listPending()).find((row) => row.id === id)?.memo;

  // Chrome の Drive はブラウザが認証を管理する。Web 版と Dropbox は時刻を進めて失効させる。
  const now = Date.now;
  const clock = before.expiresAt ? context.mock.method(Date, 'now', () => now() + 86_400_000) : undefined;
  let blocked = true;
  if (!reopen && before.provider === 'googledrive') {
    const token = chrome.identity.getAuthToken;
    context.mock.method(chrome.identity, 'getAuthToken', async (options: chrome.identity.TokenDetails) => {
      if (blocked) throw new Error('認証が必要です');
      return token(options);
    });
  }

  const serve = globalThis.fetch;
  const writes: string[] = [];
  let rejectedRefreshes = 0;
  let prematureTransfers = 0;
  context.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, options: RequestInit = {}) => {
    const url = new URL(String(input));
    if (blocked && url.pathname === '/oauth2/token') {
      rejectedRefreshes++;
      return new Response(null, { status: 401 });
    }
    if (blocked) {
      prematureTransfers++;
      return new Response(null, { status: 403 });
    }
    if (url.searchParams.has('upload_id') || url.pathname === '/2/files/upload')
      writes.push(packedCard(id, JSON.parse(String(options.body))).memo ?? '');
    return serve(input, options);
  });

  const webDrive = !!reopen && before.provider === 'googledrive';
  const timers = webDrive ? context.mock.method(globalThis, 'setTimeout') : undefined;
  await updateMemo(id, '認証切れで同期待ち');
  timers?.mock.resetCalls();
  await assert.rejects(syncNow(), /認証|接続/);
  assert.equal(state().status, 'error');
  assert.equal(!!state().needsReconnect, webDrive);
  assert.equal(state().lastSynced, previousSync);
  assert.equal(rejectedRefreshes, before.provider === 'dropbox' ? 1 : 0);
  assert.equal(await pendingMemo(), '認証切れで同期待ち');
  await updateMemo(id, '再接続前の追記');

  // 同じアカウントで復旧できる場合だけ、Googleのアカウント選択を省略できる。
  async function reconnectPrompt() {
    const redirects: URL[] = [];
    // rs.jsの終了処理には影響しないよう、認証画面への移動中だけブラウザを模擬する。
    const env = {
      window: { isSecureContext: true },
      sessionStorage: { setItem: () => {} },
      location: {
        href: location.href,
        protocol: 'https:',
        assign: (url: string) => redirects.push(new URL(url)),
      },
    };
    const originals = Object.keys(env).map(
      (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
    );
    try {
      for (const [name, value] of Object.entries(env))
        Object.defineProperty(globalThis, name, { configurable: true, value });
      await connectProvider('googledrive');
      assert.equal(redirects.length, 1);
      return redirects[0].searchParams.get('prompt');
    } finally {
      for (const [name, original] of originals) {
        if (original) Object.defineProperty(globalThis, name, original);
        else Reflect.deleteProperty(globalThis, name);
      }
    }
  }
  if (timers) {
    await assert.rejects(syncNow(), /認証/);
    assert.equal(
      timers.mock.calls.some(({ arguments: args }) => args[1] === 30_000 || args[1] === 1500),
      false,
    );
    timers.mock.restore();
    assert.equal(await reconnectPrompt(), null);
  }

  if (reopen) {
    // サインイン結果が同じメールアドレスでも、元のアカウントを確認できなければ停止する。
    for (const change of [
      { address: 'other@example.test' },
      { accountId: 'other' },
      { accountId: undefined },
    ]) {
      await reopen({
        ...before,
        ...change,
        token: 'wrong-owner',
        expiresAt: Date.now() + 3_600_000,
      });
      assert.equal(state().status, 'error');
      assert.deepEqual(await getMeta(key), before);
      assert.equal(await pendingMemo(), '再接続前の追記');
      if (webDrive) {
        assert.equal(state().needsReconnect, true);
        assert.match(state().message ?? '', /前回のアカウントを選んで/);
        assert.doesNotMatch(state().message ?? '', /接続を解除/);
        assert.equal(await reconnectPrompt(), 'select_account');
      }
    }
  }
  assert.equal(prematureTransfers, 0);
  assert.equal(remoteVersion(), version);
  assert.equal(readUploaded(id)?.memo, original);

  blocked = false;
  if (reopen) {
    clock?.mock.restore();
    await reopen({ ...before, expiresAt: Date.now() + 3_600_000 });
  } else await syncNow();
  assert.equal(state().status, 'connected');
  assert.ok(!state().needsReconnect);
  assert.equal(readUploaded(id)?.memo, '再接続前の追記');
  assert.equal(remoteVersion(), version + 1);
  assert.deepEqual(writes, ['再接続前の追記']);
  assert.deepEqual(await listPending(), []);
}

async function runSyncLifecycle(
  context: TestContext,
  provider: 'googledrive' | 'dropbox',
  readUploaded: ReadCard,
  editRemote: EditCard,
  remoteVersion: () => number,
  web = false,
) {
  await freshLibrary();
  const beforeLogin = remoteVersion();
  const original = new Map(
    ['chrome', 'navigator', 'localStorage', 'location', 'document'].map((key) => [
      key,
      Object.getOwnPropertyDescriptor(globalThis, key),
    ]),
  );
  const oldDropboxKey = configured.dropboxAppKey;
  configured.dropboxAppKey = 'fixture-public-key';
  const clientId =
    provider === 'googledrive' ? '123-fixture.apps.googleusercontent.com' : 'fixture-public-key';
  let lockReleased = false,
    googleAuthCalls = 0;
  const removedTokens: string[] = [];
  const local: Record<string, unknown> = {};
  Object.defineProperties(local, {
    getItem: { value: (key: string) => local[key] ?? null },
    setItem: {
      value: (key: string, value: string) => {
        local[key] = String(value);
      },
    },
    removeItem: {
      value: (key: string) => {
        delete local[key];
      },
    },
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: local,
  });
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      // rs.js は userAgent がないと IndexedDB の判定で失敗し、メモリだけのキャッシュに戻る。
      userAgent: 'Chrome',
      locks: {
        request: async (_name: string, _options: unknown, callback: () => Promise<void>) => {
          try {
            await callback();
          } finally {
            lockReleased = true;
          }
        },
      },
    },
  });
  Object.defineProperty(globalThis, 'chrome', {
    configurable: true,
    value: {
      runtime: {
        id: 'fixture-extension',
        getManifest: () => ({
          oauth2: { client_id: '123-fixture.apps.googleusercontent.com' },
        }),
      },
      identity: {
        removeCachedAuthToken: async ({ token }: { token: string }) => {
          removedTokens.push(token);
        },
        getAuthToken: async ({ scopes }: { scopes: string[] }) => {
          googleAuthCalls++;
          assert.deepEqual(scopes, ['https://www.googleapis.com/auth/drive.file']);
          return { token: 'fixture-token', grantedScopes: scopes };
        },
      },
    },
  });
  if (web) {
    Object.defineProperty(globalThis, 'chrome', {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: new URL('https://app.example/truefav/index.html'),
    });
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { querySelector: () => ({ content: clientId }) },
    });
  }
  const id = web
    ? provider === 'googledrive'
      ? '9912345678901234577'
      : '9912345678901234578'
    : provider === 'googledrive'
      ? '9912345678901234567'
      : '9912345678901234568';
  if (provider === 'googledrive')
    local['remotestorage:googledrive'] = JSON.stringify({
      token: 'expired-fixture-token',
    });
  const createPost = () =>
    savePost({
      kind: 'post',
      id,
      text: `${provider} lifecycle`,
      author: { name: 'Fixture', handle: 'fixture' },
      url: `https://x.com/fixture/status/${id}`,
      postedAt: null,
      media: [],
      links: [],
      tags: ['local'],
      source: 'manual',
    });
  let post = web ? undefined : await createPost();
  if (!web) {
    await saveNote(noteInput);
    const page = await saveBookmark(
      {
        url: 'https://cafe.example/' + provider,
        title: '喫茶店の記録',
        text: '訪問時の概要',
        attachments: attached(),
      },
      'capture',
      article,
    );
    await updateMemo(page.id, '拡張で書いたメモ');
    await updateTags([page.id], ['旅行', '喫茶店']);
  }
  await setMeta(
    'truefav:sync-credentials',
    web
      ? null
      : {
          provider,
          address: 'alice@example.test',
          accountId: 'fixture-permission',
          clientId,
          token: 'expired-fixture-token',
          ...(provider === 'dropbox'
            ? {
                refreshToken: 'fixture-refresh',
                expiresAt: Date.now() - 3_600_000,
              }
            : {}),
        },
  );
  let state: SyncState = { status: 'standby' };
  const scope = context.mock.method(RemoteStorage.prototype, 'scope');
  const progress: NonNullable<SyncState['progress']>[] = [];
  function receiveState(next: SyncState) {
    state = next;
    if (next.progress) {
      assert.equal(next.status, 'syncing');
      progress.push(next.progress);
    }
  }
  let stop = startSync(
    receiveState,
    web
      ? async () => ({
          provider,
          address: 'alice@example.test',
          accountId: 'fixture-permission',
          clientId,
          token: 'fixture-token',
          expiresAt: Date.now() + 3_600_000,
          ...(provider === 'dropbox' ? { refreshToken: 'fixture-refresh' } : {}),
        })
      : undefined,
  );
  try {
    const waitFor = async (condition: () => boolean, previousError?: SyncState) => {
      for (let attempt = 0; attempt < 1000 && !condition(); attempt++) {
        if (state.status === 'error' && state !== previousError) throw new Error(JSON.stringify(state));
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      assert.ok(condition(), JSON.stringify(state));
    };
    await waitFor(() => state.status === 'connected');
    assert.equal(state.provider, provider);
    assert.equal(state.progress, undefined);
    assert.ok(progress.some((p) => p.phase === 'checking'));
    assert.ok(progress.some((p) => p.phase === 'finishing'));
    if (!web) {
      assert.ok(progress.some((p) => p.phase === 'sending' && p.total > 0));
      assert.ok(progress.some((p) => p.phase === 'verifying' && p.total > 0));
    }
    assert.equal(!!state.driveExpiresAt, provider === 'googledrive' && web);
    assert.equal(
      (await getMeta<{ token: string }>('truefav:sync-credentials'))?.token,
      'fixture-token',
      'refreshed credentials are persisted',
    );
    if (provider === 'googledrive') {
      if (web) assert.equal(googleAuthCalls, 0);
      else assert.ok(googleAuthCalls > 0, 'Chrome Identity refreshes the session');
      assert.deepEqual(removedTokens, []);
    }

    if (web) {
      await context.test(`${provider} から空の端末にカードと本文を復元し、重複なく再同期する`, async () => {
        await checkRestoredDevice(provider, readUploaded, remoteVersion, beforeLogin);
      });
      post = await createPost();
      await syncNow();
    }
    assert.ok(post);
    assert.deepEqual(readUploaded(id)?.tags, ['local', 'x.com']);
    assert.equal(
      (await listPending()).some((record) => record.id === id),
      false,
    );

    if (!web) {
      await context.test(`${provider} が保存の前後に切断しても、復旧後は未送信の最新版だけを送る`, (t) =>
        checkInterruptedUploads(t, id, readUploaded, remoteVersion, () => state),
      );
    }

    // 端末の保存領域を残して起動し直す。認証画面から戻る場合だけ新しい接続情報を渡す。
    async function reopen(account?: CloudCredentials, offline?: () => Promise<void>) {
      stop();
      for (let i = 0; i < 200 && !lockReleased; i++) await new Promise((resolve) => setTimeout(resolve, 5));
      assert.ok(lockReleased);
      await offline?.();
      lockReleased = false;
      stop = startSync(receiveState, account ? async () => account : undefined);
      await waitFor(() => state.status === 'connected' || state.status === 'error');
    }
    await context.test(
      `${provider} ${web ? 'Web版' : '拡張版'} の再起動で変更のないカードを再取得しない`,
      async (t) => {
        const serve = globalThis.fetch;
        const downloaded: string[] = [];
        let listings = 0;
        // アダプターのキャッシュを経由する取得も数える。記事本文は同名の別ファイル。
        t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, options?: RequestInit) => {
          const { pathname } = new URL(String(input));
          const response = await serve(input, options);
          if (pathname === '/drive/v2/files' && (options?.method ?? 'GET') === 'GET') {
            const { items } = await response.clone().json();
            if (items.some((item: { title: string }) => item.title === groupOf(id))) listings++;
          }
          if (pathname === '/2/files/list_folder') {
            const { path, recursive } = JSON.parse(String(options?.body));
            if (recursive || path === '/remotestorage/truefav/posts') listings++;
          }
          if (pathname.startsWith('/fixture-download/') || pathname === '/2/files/download') {
            const body = await response.clone().json();
            if (packName.test(body.name)) downloaded.push(body.name);
            else if (body.kind === 'bookmark' || body.kind === 'post') downloaded.push(body.id);
          }
          return response;
        });
        async function restart() {
          downloaded.length = 0;
          progress.length = 0;
          const version = remoteVersion();
          await reopen();
          assert.equal(state.status, 'connected');
          assert.equal(state.progress, undefined);
          assert.equal(
            progress.some((p) => p.phase === 'receiving'),
            downloaded.length > 0,
          );
          assert.ok(!progress.some((p) => p.phase === 'sending'));
          assert.deepEqual(await listPending(), []);
          assert.equal(remoteVersion(), version, '照合だけでは保存先を書き換えない');
        }
        const records = await listRecords();
        assert.ok(records.length >= 3);
        await restart();
        assert.deepEqual(downloaded, []);
        assert.deepEqual(await listRecords(), records);

        // 他の端末が本文を同じ長さに書き換えた。Dropbox の模擬更新日時も同じなので版で区別する。
        const card = readUploaded(id);
        assert.ok(card?.kind === 'post');
        const changed = {
          ...card,
          text: card.text.replace('lifecycle', 'site-sync'),
          updatedAt: new Date(Date.parse(card.updatedAt) + 1).toISOString(),
        };
        assert.notEqual(changed.text, card.text);
        await editRemote(id, changed);
        await restart();
        assert.deepEqual(downloaded, [groupOf(id)]);
        const latest = await listRecords();
        assert.deepEqual(
          latest,
          records.map((row) => (row.id === id ? normalizePost(changed) : row)),
        );

        // 変更を取り込んだ次の起動では更新後の版を使える。
        await restart();
        assert.deepEqual(downloaded, []);
        assert.deepEqual(await listRecords(), latest);

        // 過去の照合記録が多い端末でも、現在の一覧だけで照合する。実際に1万件を
        // 転送せず、既に両方から消えたカードの照合記録を混ぜて一括処理を通す。
        const snapshot = await getMeta<{
          rows: [string, unknown][];
          groups: [string, unknown][];
        }>(CARD_VERSIONS_KEY);
        assert.ok(snapshot?.groups.length);
        assert.deepEqual(
          new Set(snapshot.groups.map(([name]) => name)),
          new Set(records.map((row) => groupOf(row.id))),
        );
        assert.equal(snapshot.rows.length, 0);
        for (let i = 0; i < 512; i++) snapshot.rows.push([String(70000 + i), snapshot.groups[0][1]]);
        await setMeta(CARD_VERSIONS_KEY, snapshot);
        listings = 0;
        await restart();
        assert.equal(listings, 1, '一括照合で全件が一致した起動では、一覧を一度だけ取得する');
        assert.deepEqual(downloaded, []);
        assert.deepEqual(await listRecords(), latest);
        listings = 0;
        await syncNow();
        assert.equal(listings, 1, '次の同期では新しい一覧を一度取得する');
        assert.equal(state.status, 'connected');
        assert.deepEqual(downloaded, []);
        assert.deepEqual(await listPending(), []);
        const next = {
          ...changed,
          text: changed.text.replace('site-sync', 'sync-test'),
          updatedAt: new Date(Date.parse(changed.updatedAt) + 1).toISOString(),
        };
        await editRemote(id, next);
        listings = 0;
        await syncNow();
        assert.ok(listings > 0, '同じ接続での他端末の変更も新しい一覧で確認する');
        assert.equal(state.status, 'connected');
        assert.deepEqual(downloaded, [groupOf(id)]);
        assert.equal((await listRecords()).find((item) => item.id === id)?.text, next.text);
        assert.deepEqual(await listPending(), []);
      },
    );
    if (web) {
      await context.test(`${provider} の復元後に通信断と認証切れを挟んでも単独メモの競合を解決できる`, (t) =>
        checkNoteConflict(t, readUploaded, editRemote, remoteVersion, () => state, reopen),
      );
    }
    if (provider === 'googledrive' && !web) {
      await context.test('原本の401は現在のトークンだけを無効にし、次の同期で更新する', (t) =>
        checkDriveFileRejection(t, () => state, removedTokens),
      );

      await context.test(
        'Chromeの認証確認中に原本が401になったら、同じ値が返っても転送を止める',
        async (t) => {
          const access = cloudFileAccess();
          assert.ok(access);
          const last = state.lastSynced;
          const removed = removedTokens.length;
          const serve = globalThis.fetch;
          const requests = t.mock.method(
            globalThis,
            'fetch',
            async (input: RequestInfo | URL, options?: RequestInit) => {
              if (new URL(String(input)).pathname === '/drive/v3/files/example')
                return new Response(null, { status: 401 });
              return serve(input, options);
            },
          );

          // 先に同期を始め、Chromeからの応答を原本の401が届いた後に返す。
          let resume!: () => void;
          const waiting = new Promise<void>((resolve) => (resume = resolve));
          const auth = t.mock.method(
            chrome.identity,
            'getAuthToken',
            async ({ scopes }: { scopes: string[] }) => {
              await waiting;
              return { token: 'fixture-token', grantedScopes: scopes };
            },
          );
          const syncing = syncNow();
          try {
            assert.equal(auth.mock.callCount(), 1);
            await assert.rejects(
              access.read('https://drive.google.com/file/d/example/view', new AbortController().signal),
              /接続/,
            );
          } finally {
            resume();
          }
          await assert.rejects(syncing, /認証|接続/);
          assert.equal(requests.mock.callCount(), 1, '拒否された認証情報で同期を再開しない');
          assert.equal(state.status, 'error');
          assert.equal(state.lastSynced, last);

          await syncNow();
          assert.deepEqual(removedTokens.slice(removed), ['fixture-token']);
          assert.equal(state.status, 'connected');
        },
      );

      for (const failure of ['Chromeの一時エラー', '本人確認の401', '本人確認の503']) {
        await context.test(`起動時の${failure}から操作なしで再試行する`, async (t) => {
          const key = 'truefav:sync-credentials';
          const account = await getMeta<CloudCredentials>(key);
          assert.ok(account?.accountId);
          const previous = { ...account, token: 'expired-fixture-token' };
          await setMeta(key, previous);
          const timers = t.mock.method(globalThis, 'setTimeout');
          const cleared = t.mock.method(globalThis, 'clearTimeout');
          const requests = t.mock.method(globalThis, 'fetch');
          const auth = t.mock.method(chrome.identity, 'getAuthToken');
          const removed = removedTokens.length;
          const failedAtChrome = failure === 'Chromeの一時エラー';
          if (failedAtChrome)
            auth.mock.mockImplementationOnce(async () => {
              throw new Error('offline');
            });
          else
            requests.mock.mockImplementationOnce(
              async () =>
                new Response(null, {
                  status: failure === '本人確認の401' ? 401 : 503,
                }),
            );

          await reopen();
          assert.equal(state.status, 'error');
          assert.deepEqual(await getMeta(key), previous);
          assert.equal(requests.mock.callCount(), failedAtChrome ? 0 : 1);
          assert.deepEqual(
            removedTokens.slice(removed),
            failure === '本人確認の401' ? ['fixture-token'] : [],
          );
          assert.equal(auth.mock.callCount(), 1);

          // 30秒待つ代わりに、予約されている再試行だけを実行する。
          const scheduled = timers.mock.calls.filter(
            (call) =>
              call.arguments[1] === 30_000 &&
              !cleared.mock.calls.some((item) => item.arguments[0] === call.result),
          );
          assert.equal(scheduled.length, 1);
          const offline = state;
          clearTimeout(scheduled[0].result);
          scheduled[0].arguments[0]();
          await waitFor(() => state.status === 'connected', offline);
          assert.ok(auth.mock.callCount() > 1);
          for (const call of auth.mock.calls) {
            const details: unknown = call.arguments[0];
            assert.ok(details && typeof details === 'object' && 'interactive' in details);
            assert.equal(details.interactive, false);
          }
          assert.equal(new URL(String(requests.mock.calls[0].arguments[0])).pathname, '/drive/v2/about');
          if (!failedAtChrome)
            assert.equal(new URL(String(requests.mock.calls[1].arguments[0])).pathname, '/drive/v2/about');
          assert.deepEqual(await getMeta(key), account);
        });
      }
    }
    if (provider === 'googledrive' && web) {
      for (const expired of [false, true]) {
        await context.test(
          `Web版の原本取得時に${expired ? '期限切れ' : '401'}なら同期を止め、再接続まで送信しない`,
          async (t) => {
            const account = await getMeta<CloudCredentials>('truefav:sync-credentials');
            assert.ok(account?.expiresAt && account.expiresAt > Date.now() + 60_000);
            assert.equal(state.driveExpiresAt, account.expiresAt);
            const access = cloudFileAccess();
            assert.ok(access);
            const clock = expired ? t.mock.method(Date, 'now', () => account.expiresAt! - 10_000) : undefined;
            const refused = t.mock.method(
              globalThis,
              'fetch',
              async () => new Response(null, { status: 401 }),
            );
            await assert.rejects(
              access.read('https://drive.google.com/file/d/example/view', new AbortController().signal),
              /接続/,
            );
            assert.equal(state.needsReconnect, true);
            assert.equal(!!state.driveRejected, !expired);
            assert.equal(state.driveExpiresAt, account.expiresAt);
            if (expired) assert.match(state.message ?? '', /認証が切れ/);
            else assert.match(state.message ?? '', /認証期限の前に/);
            await assert.rejects(syncNow(), /認証/);
            assert.equal(refused.mock.callCount(), expired ? 0 : 1);
            clock?.mock.restore();
            refused.mock.restore();
            await reopen(account);
            assert.equal(state.status, 'connected');
            assert.ok(!state.needsReconnect);
            assert.ok(!state.driveRejected);
          },
        );
      }
    }
    if (provider === 'dropbox') {
      await context.test(
        `Dropbox が${web ? '再起動時' : '送信中'}に 401 を返したら、同じアカウントの確認後だけ再送する`,
        (t) =>
          checkDropboxRejection(t, id, readUploaded, remoteVersion, () => state, web ? reopen : undefined),
      );
    }
    await context.test(
      `${provider} ${web ? 'Web版' : '拡張版'} で認証失効後も保留した最新メモだけを送る`,
      (t) => checkExpiredSession(t, id, readUploaded, remoteVersion, () => state, web ? reopen : undefined),
    );

    // 更新後の認証情報を保存できなかった回は、通信を再開せず次の操作で更新し直す。
    if (web && provider === 'dropbox') {
      await context.test('Dropboxの認証更新中に容量不足になった場合、復旧後に保存をやり直す', async (t) => {
        const key = 'truefav:sync-credentials';
        const before = await getMeta<{ expiresAt: number }>(key);
        assert.ok(before?.expiresAt);
        const previous = state.lastSynced;
        const now = Date.now;
        t.mock.method(Date, 'now', () => now() + 3_700_000);

        const put = IDBObjectStore.prototype.put;
        let rejectSave = true;
        t.mock.method(
          IDBObjectStore.prototype,
          'put',
          function (this: IDBObjectStore, ...args: Parameters<typeof put>) {
            if (rejectSave && this.name === 'meta' && args[1] === key) {
              rejectSave = false;
              throw new DOMException('空き容量がありません。', 'QuotaExceededError');
            }
            return put.apply(this, args);
          },
        );

        await assert.rejects(syncNow(), { name: 'QuotaExceededError' });
        assert.equal(state.status, 'error');
        assert.equal(state.lastSynced, previous);
        assert.deepEqual(await getMeta(key), before);

        await syncNow();
        const after = await getMeta<{ expiresAt: number }>(key);
        assert.ok(after && after.expiresAt > Date.now());
        assert.equal(state.status, 'connected');
      });
    }

    const incoming = {
      ...post,
      tags: ['remote'],
      updatedAt: '2099-01-01T00:00:00.000Z',
    };
    await editRemote(id, incoming);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await syncNow();
    assert.deepEqual((await listRecords()).find((record) => record.id === id)?.tags, ['remote']);

    function duringArticleSync(t: TestContext, edit: () => Promise<void>) {
      const remote = scope.mock.calls.at(-1)?.result?.storage.remote;
      assert.ok(remote);
      const get = remote.get.bind(remote);
      let edited = false;
      t.mock.method(remote, 'get', async (...args: Parameters<typeof get>) => {
        const response = await get(...args);
        if (!edited && args[0] === '/truefav/articles/') {
          edited = true;
          await edit();
        }
        return response;
      });
    }

    if (provider === 'googledrive' && web) {
      await context.test('本文照合中の編集後に認証が切れた場合、再接続まで送信しない', async (t) => {
        const account = await getMeta<CloudCredentials>('truefav:sync-credentials');
        assert.ok(account?.expiresAt);
        const previous = state.lastSynced;
        const before = remoteVersion();
        let expired = false;
        const now = Date.now;
        const clock = t.mock.method(Date, 'now', () => (expired ? account.expiresAt! + 1000 : now()));
        duringArticleSync(t, async () => {
          await updateMemo(id, '期限切れ直前の変更');
          expired = true;
        });
        await assert.rejects(syncNow(), /認証|接続/);
        assert.equal(state.needsReconnect, true);
        assert.equal(state.lastSynced, previous);
        assert.equal(await getMeta('truefav:last-sync'), previous);
        assert.equal((await listPending()).find((row) => row.id === id)?.memo, '期限切れ直前の変更');
        await updateMemo(id, '再接続前の追記');
        await assert.rejects(syncNow(), /認証/);
        assert.equal(remoteVersion(), before);
        clock.mock.restore();
        await reopen(account);
        assert.equal(state.status, 'connected');
        assert.equal(readUploaded(id)?.memo, '再接続前の追記');
        assert.deepEqual(await listPending(), []);
      });
    }
    if (web) {
      await context.test(`${provider} の本文照合中に届いたメモ競合と削除を同じ同期で確認する`, async (t) => {
        const previous = state.lastSynced;
        const note = (await listRecords()).find((row) => isNoteUrl(row.url));
        assert.ok(note?.kind === 'bookmark');
        duringArticleSync(t, async () => {
          // カードの確認が済んだ直後に別のタブでメモを変更し、別の端末も同じメモを変更。
          const local = await saveNote({ memo: '本文照合中の追記' }, note);
          await editRemote(note.id, {
            ...note,
            memo: 'もう一台で修正',
            updatedAt: local.updatedAt,
          });
          // 別のカードで同時刻に完全削除と編集が起きた場合は、削除記録を優先する。
          await removePosts([id]);
          const removed = (await listPending()).find((row) => row.id === id);
          assert.ok(removed?.deletedAt);
          await editRemote(id, {
            ...incoming,
            memo: '削除と同時の編集',
            updatedAt: removed.updatedAt,
          });
        });
        await syncNow();
        assert.equal(state.lastSynced, previous);
        assert.equal(await getMeta('truefav:last-sync'), previous);
        assert.equal(state.pendingMemoCount, 1);
        const [conflict] = pendingMemoConflicts();
        assert.equal(conflict.localMemo, '本文照合中の追記');
        assert.equal(conflict.remoteMemo, 'もう一台で修正');
        assert.deepEqual(
          (await listPending()).map((row) => row.id),
          [note.id],
        );
        assert.ok(readUploaded(id)?.deletedAt);
        assert.equal(readUploaded(id)?.memo, undefined);
        assert.equal(readUploaded(note.id)?.memo, conflict.remoteMemo);

        // 送信待ち件数が変わらない場合も、前の競合画面から古い内容を確定できないようにする。
        duringArticleSync(t, async () => {
          const current = (await listRecords()).find((row) => row.id === note.id);
          assert.ok(current?.kind === 'bookmark');
          await saveNote({ memo: '競合を確認しながら追記' }, current);
        });
        await syncNow();
        const [latest] = pendingMemoConflicts();
        assert.equal(latest.localMemo, '競合を確認しながら追記');
        assert.equal(latest.remoteMemo, conflict.remoteMemo);
        assert.equal(state.lastSynced, previous);
        await assert.rejects(choosePendingMemo(conflict, 'local'), /メモの状態が変わりました/);
        await choosePendingMemo(latest, 'local');
        await syncNow();
        assert.equal(readUploaded(note.id)?.memo, latest.localMemo);
        assert.notEqual(state.lastSynced, previous);
        await reopen();
        assert.equal(state.status, 'connected');
        assert.deepEqual(await listPending(), []);
        assert.ok((await listRecords()).find((row) => row.id === id)?.deletedAt);
      });
    }
    if (web) {
      await context.test(
        `${provider} で照合中に本文だけ復元・変更・削除しても今回の同期で反映する`,
        async (t) => {
          const draft = {
            url: 'https://body-only.example/' + provider,
            title: '再訪',
            text: '概要',
          };
          const page = await saveBookmark(draft);
          const remote = scope.mock.calls.at(-1)?.result?.storage.remote;
          assert.ok(remote);
          await syncNow();
          for (const revision of [article, { text: '再訪して取得した本文', truncated: false }, null]) {
            const before = remoteVersion();
            duringArticleSync(t, async () => {
              if (revision === article) {
                const item = await prepareArticle(page.id, article);
                const result = await restoreBatch([
                  { post: page, article: { item, updatedAt: page.updatedAt } },
                ]);
                assert.equal(result.restored, 1);
              } else {
                const latest = await saveBookmark(draft, 'capture', revision);
                assert.equal(latest.updatedAt, page.updatedAt);
              }
              assert.deepEqual(await listPending(), []);
            });
            await syncNow();
            assert.equal(remoteVersion(), before + 1);
            assert.ok((await articleSnapshot()).get(page.id)?.confirmed);
            const { body }: { body?: unknown } = await remote.get('/truefav/articles/' + page.id + '.json');
            const value = (typeof body === 'string' ? JSON.parse(body) : body) as {
              digest: string | null;
              gzip?: string;
            };
            if (revision) {
              assert.ok(value.gzip);
              assert.equal(gunzipSync(Buffer.from(value.gzip, 'base64')).toString(), revision.text);
            } else {
              assert.equal(value.digest, null);
              assert.equal(value.gzip, undefined);
            }
            await syncNow();
            assert.equal(remoteVersion(), before + 1);
          }
        },
      );
      await context.test(`${provider} に45日ぶりに再接続し、復元・期限切れ・両端末の編集を照合する`, (t) =>
        checkOfflineTrash(t, readUploaded, editRemote, remoteVersion, () => state, reopen),
      );
      await context.test(`${provider} で2台の端末が90日間の編集・復元・完全削除を突き合わせる`, (t) =>
        checkTwoDevices(t, remoteVersion, reopen),
      );
      await context.test(
        `${provider} で移行中に旧版の編集が届いたら再照合し、移行後はグループだけを更新する`,
        async (t) => {
          const previousSession = scope.mock.calls.at(-1)?.result?.storage.remote;
          assert.ok(previousSession);
          const old = await createNote({
            memo: '旧版で保存したメモ',
            tags: ['引き継ぎ'],
          });
          const path = '/truefav/posts/' + old.id + '.json';
          const first = await previousSession.put(path, JSON.stringify(old), 'application/json', {
            ifNoneMatch: '*',
          });
          assert.equal(first.statusCode, 200);
          assert.ok(first.revision);
          const previous = await listRecords();

          // 保存した組の確認直後、個別ファイルを片付ける直前に旧版の編集が届く。
          const changed = {
            ...old,
            memo: '旧版から追記',
            updatedAt: new Date(Date.parse(old.updatedAt) + 1).toISOString(),
          };
          const serve = globalThis.fetch;
          const attempts: number[] = [];
          t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, options: RequestInit = {}) => {
            const { pathname } = new URL(String(input));
            const retiring =
              (options.method === 'PATCH' && pathname.startsWith('/drive/v2/files/')) ||
              pathname === '/2/files/delete_v2';
            if (!retiring) return serve(input, options);
            if (!attempts.length) {
              const active = scope.mock.calls.at(-1)?.result?.storage.remote;
              assert.ok(active);
              const next = await active.put(path, JSON.stringify(changed), 'application/json', {
                ifMatch: first.revision,
              });
              assert.equal(next.statusCode, 200);
              assert.notEqual(next.revision, first.revision);
            }
            const result = await serve(input, options);
            attempts.push(result.status);
            return result;
          });
          await reopen();
          assert.equal(state.status, 'connected', JSON.stringify(state));
          assert.deepEqual(attempts, [provider === 'googledrive' ? 412 : 409, 200]);
          const remote = scope.mock.calls.at(-1)?.result?.storage.remote;
          assert.ok(remote);
          const checkMigrated = async () => {
            const listing = (await remote.get('/truefav/posts/')).body as Record<string, unknown>;
            assert.equal(listing[old.id + '.json'], undefined);
            const name = groupOf(old.id);
            const group = await decodePack(name, (await remote.get('/truefav/posts/' + name)).body);
            assert.equal(group.retiring, false);
            assert.equal(group.originals.size, 0);
          };
          await checkMigrated();
          assert.deepEqual(readUploaded(old.id), normalizePost(changed));
          const migrated = await listRecords();
          assert.deepEqual(
            migrated.filter((post) => post.id !== old.id),
            previous,
          );
          assert.deepEqual(
            migrated.filter((post) => post.id === old.id),
            [normalizePost(changed)],
          );

          const version = remoteVersion();
          await updateMemo(old.id, '新版から追記');
          await syncNow();
          assert.equal(remoteVersion(), version + 1);
          assert.equal(readUploaded(old.id).memo, '新版から追記');
          await checkMigrated();
          const settled = remoteVersion();
          await reopen();
          assert.equal(state.status, 'connected');
          assert.equal(remoteVersion(), settled);
          assert.deepEqual(await listPending(), []);
        },
      );
      await context.test(
        `${provider} で旧版の再送内容を照合し、整理中の通信制限を案内して再起動後に再開する`,
        async (t) => {
          const remote = scope.mock.calls.at(-1)?.result?.storage.remote;
          assert.ok(remote);
          const note = await saveNote({ memo: '新しい端末のメモ' });
          await syncNow();
          const path = '/truefav/posts/' + note.id + '.json';
          const newer = readUploaded(note.id);
          const previous = state.lastSynced;
          const legacy = await remote.put(
            path,
            JSON.stringify({ ...newer, memo: '古い端末のメモ' }),
            'application/json',
            {
              ifNoneMatch: '*',
            },
          );
          assert.ok(legacy.revision);
          const before = remoteVersion();
          await assert.rejects(syncNow(), /旧形式と新形式/);
          assert.equal(remoteVersion(), before);
          assert.equal(state.lastSynced, previous);
          assert.match(syncAdvice(state), /各端末でバックアップ/);
          assert.equal((await remote.get(path)).revision, legacy.revision);
          assert.deepEqual(readUploaded(note.id), newer);

          // 旧端末も同じ内容を保存。次の整理は模擬APIで拒否し、最終成功日時を進めない。
          const same = await remote.put(path, JSON.stringify(newer), 'application/json', {
            ifMatch: legacy.revision,
          });
          assert.ok(same.revision);
          const serve = globalThis.fetch;
          const requests = t.mock.method(
            globalThis,
            'fetch',
            async (input: RequestInfo | URL, options: RequestInit = {}) => {
              const { pathname } = new URL(String(input));
              if (options.method === 'PATCH' && pathname.startsWith('/drive/v2/files/'))
                return new Response('private', { status: 429 });
              if (pathname === '/2/files/delete_v2')
                return Response.json(
                  {
                    error: {
                      '.tag': 'path_write',
                      path_write: { '.tag': 'too_many_write_operations' },
                    },
                    error_summary: 'private',
                  },
                  { status: 409 },
                );
              return serve(input, options);
            },
          );
          await assert.rejects(syncNow(), /通信回数を制限/);
          assert.equal(state.lastSynced, previous);
          assert.match(syncAdvice(state), /しばらく待って/);
          assert.doesNotMatch(state.message + syncAdvice(state), /private/);
          assert.equal((await remote.get(path)).revision, same.revision);
          requests.mock.restore();
          await reopen();
          assert.equal(state.status, 'connected');
          assert.equal(state.recovery, undefined);
          assert.deepEqual(readUploaded(note.id), newer);
          const next = scope.mock.calls.at(-1)?.result?.storage.remote;
          assert.ok(next);
          const listing = (await next.get('/truefav/posts/')).body as Record<string, unknown>;
          assert.equal(listing[note.id + '.json'], undefined);
          assert.deepEqual(await listPending(), []);
        },
      );
    }
    if (web) {
      await context.test(
        `${provider} でピンの設定だけを同期し、端末の設定が空でも一覧から復元する`,
        async () => {
          const notes = [
            await saveNote({ memo: '検索語や本文はピンに含めない' }),
            await saveNote({ memo: 'ピンの並び順' }),
          ];
          const ids = notes.map((note) => note.id);
          await syncNow();
          const cards = await listRecords();
          await importPins(ids, ['試験用', '並び順']);
          await syncNow();
          const version = remoteVersion();
          await syncNow();
          assert.equal(remoteVersion(), version);
          assert.deepEqual(await listPending(), []);
          assert.deepEqual(await listRecords(), cards);
          await reorderPins('card', [...ids].reverse());
          await reorderPins('tag', ['並び順', '試験用']);
          await syncNow();
          assert.equal(remoteVersion(), version + 1);
          // 他の端末を模して、このテストで追加したピンだけを消して開き直す。
          const tx = await metaTransaction();
          await commitWrites(tx, () => {
            const meta = tx.objectStore('meta');
            for (const key of [
              ...ids.map((id) => cardPinPrefix + id),
              'truefav-tag-pin-history',
              'truefav-library-shortcuts-v1',
            ])
              meta.delete(key);
          });
          await reopen();
          assert.deepEqual(await listCardPins(), [...ids].reverse());
          assert.deepEqual(await listTagPins(), ['並び順', '試験用']);
          assert.equal(remoteVersion(), version + 1);
          await setCardPin(ids[0], false);
          await syncNow();
          await reopen();
          assert.deepEqual(await listCardPins(), [ids[1]]);
          assert.deepEqual(await listRecords(), cards);
          assert.equal(remoteVersion(), version + 2);
        },
      );
      await context.test(
        `${provider} のタグ設定と許可した検索条件を別々に同期し、未許可端末では検索を復元しない`,
        async () => {
          const preferences = createPreferenceStore(false);
          const saved = createShortcutStore(false);
          const start = remoteVersion();
          await preferences.setTag('読書', { color: '#267ea8', icon: 'bookmark', layout: 'gallery' });
          await preferences.setOrder(['読書', '散歩']);
          await saved.change({
            type: 'save',
            name: '検索の試験',
            query: { text: '試験の語句' },
            layout: 'compact',
          });
          await syncNow();
          assert.equal(remoteVersion(), start + 1);
          await preferences.setSyncSearches(true);
          await syncNow();
          assert.equal(remoteVersion(), start + 2);
          await preferences.setSyncSearches(false);
          const tx = await metaTransaction();
          await commitWrites(tx, () => {
            const meta = tx.objectStore('meta');
            meta.delete('truefav-tag-appearance-v1');
            meta.delete('truefav-search-revisions-v1');
            meta.delete(libraryShortcutsKey);
          });
          await reopen();
          const local = await preferences.load();
          assert.deepEqual(local.order, ['読書', '散歩']);
          assert.equal(local.tags.get('読書')?.layout, 'gallery');
          assert.deepEqual((await saved.load()).searches, []);
          await preferences.setSyncSearches(true);
          await syncNow();
          const restored = (await saved.load()).searches[0];
          assert.equal(restored.layout, 'compact');
          assert.equal(restored.query.text, '試験の語句');
          assert.equal(remoteVersion(), start + 2);
          await preferences.setSyncSearches(false);
        },
      );
    }
    await disconnectStorage();
    assert.equal(state.status, 'local');
    assert.equal(await getMeta('truefav:sync-credentials'), null, 'disconnect clears saved credentials');
    assert.equal(state.lastSynced, undefined);
    assert.equal(await getMeta('truefav:last-sync'), undefined);
    assert.equal(
      (await listRecords()).some((record) => record.id === id),
      true,
    );
  } finally {
    // 拡張版は通常の終了、Web版は転送が終わらないまま待ち時間を過ぎる場合を試す。
    const rs = scope.mock.calls.at(-1)?.result?.storage;
    let elapsed = 0;
    if (web && rs?.sync) {
      Object.assign(rs.sync._running, { '/pending': new Promise(() => {}) });
    }
    const clock = web ? context.mock.method(performance, 'now', () => (elapsed += 100_000)) : undefined;
    stop();
    for (let attempt = 0; attempt < 200 && !lockReleased; attempt++)
      await new Promise((resolve) => setTimeout(resolve, 5));
    clock?.mock.restore();
    scope.mock.restore();
    configured.dropboxAppKey = oldDropboxKey;
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    assert.equal(lockReleased, true, 'sync owner releases its lifecycle lock');

    // disconnect() が開き直した最後のDBも閉じないと、次の同期でキャッシュの削除が止まる。
    if (web) assert.ok(elapsed >= 200_000, '転送の待ち時間を過ぎた');
    const cache = rs?.local;
    assert.ok(cache && 'db' in cache && cache.db instanceof IDBDatabase);
    try {
      assert.throws(() => cache.db.transaction('nodes'), {
        name: 'InvalidStateError',
      });
    } finally {
      cache.db.close();
    }
  }
  if (web) await freshLibrary();
  else await runSyncLifecycle(context, provider, readUploaded, editRemote, remoteVersion, true);
}

test(
  'real Google adapter and SyncOwner refresh, upload, pull, reject stale writes, and disconnect',
  { timeout: 30_000 },
  async (context) => {
    const originalFetch = globalThis.fetch;
    type DriveFile = {
      id: string;
      title: string;
      mimeType: string;
      etag: string;
      parents: { id: string }[];
      appProperties?: Record<string, string>;
      downloadUrl?: string;
      value?: unknown;
      labels: { trashed: boolean };
    };
    let counter = 0,
      version = 0;
    const files = new Map<string, DriveFile>();
    // Drive のメタデータ取得だけではカードの中身を読めない。
    const driveMetadata = ({ value, ...metadata }: DriveFile) => metadata;
    const sessions = new Map<string, { metadata: Partial<DriveFile>; existing?: string }>();
    const seenMethods: string[] = [];
    globalThis.fetch = async (input, options = {}) => {
      const url = new URL(String(input)),
        method = options.method ?? 'GET';
      const headers = new Headers(options.headers);
      assert.equal(url.origin, 'https://www.googleapis.com');
      assert.equal(headers.get('Authorization'), 'Bearer fixture-token');
      seenMethods.push(`${method} ${url.pathname}`);
      if (url.pathname === '/drive/v2/about')
        return Response.json({
          user: {
            emailAddress: 'alice@example.test',
            permissionId: 'fixture-permission',
          },
        });

      // 同期処理のv2と作成前の再検索・予約に使うv3で、同じフォルダーとカードを参照する。
      if (url.pathname === '/drive/v3/files' && method === 'GET') {
        const query = url.searchParams.get('q') ?? '';
        const filter =
          /^trashed = false and '([\w-]+)' in parents and name = '([^']+)'(?: and mimeType = '([^']+)')?$/.exec(
            query,
          );
        assert.ok(filter, query);
        const [, parent, name, mimeType] = filter;
        const matches = [...files.values()].filter(
          (file) =>
            !file.labels.trashed &&
            file.parents.some((p) => p.id === parent) &&
            file.title === name &&
            (!mimeType || file.mimeType === mimeType),
        );
        return Response.json({ files: matches.map(({ id }) => ({ id })) });
      }
      if (url.pathname.startsWith('/drive/v3/files/')) {
        assert.ok(method === 'GET' || method === 'PATCH');
        const file = files.get(url.pathname.slice('/drive/v3/files/'.length));
        assert.ok(file);
        assert.equal(file.mimeType, 'application/vnd.google-apps.folder');
        const appProperties = (file.appProperties ??= {});
        if (method === 'PATCH') {
          const patch = JSON.parse(String(options.body));
          assert.deepEqual(Object.keys(patch), ['appProperties']);
          for (const [key, value] of Object.entries(patch.appProperties)) {
            if (value === null) delete appProperties[key];
            else {
              assert.ok(typeof value === 'string');
              appProperties[key] = value;
            }
          }
        }
        return Response.json({
          id: file.id,
          name: file.title,
          mimeType: file.mimeType,
          parents: file.parents.map(({ id }) => id),
          ownedByMe: true,
          shared: false,
          trashed: file.labels.trashed,
          appProperties,
        });
      }
      if (url.pathname === '/drive/v2/files' && method === 'GET') {
        const parent = /^'([^']+)' in parents/.exec(url.searchParams.get('q') ?? '')?.[1];
        assert.ok(parent, 'folder listing uses a parent query');
        if (parent === 'root') assert.match(url.searchParams.get('q')!, /title = 'remotestorage'/);
        if (files.get(parent)?.title === 'remotestorage')
          assert.match(url.searchParams.get('q')!, /title = 'truefav'/);
        return Response.json({
          items: [...files.values()]
            .filter((file) => file.parents.some((p) => p.id === parent))
            .map(driveMetadata),
        });
      }
      if (url.pathname === '/drive/v2/files' && method === 'POST') {
        const metadata = JSON.parse(String(options.body));
        const id = `folder-${++counter}`;
        const file: DriveFile = {
          ...metadata,
          id,
          etag: `"${++version}"`,
          labels: { trashed: false },
        };
        files.set(id, file);
        return Response.json(file);
      }
      if (url.pathname.startsWith('/upload/drive/v2/files') && !url.searchParams.has('upload_id')) {
        const existing = url.pathname.replace('/upload/drive/v2/files', '').replace(/^\//, '') || undefined;
        assert.equal(method, existing ? 'PUT' : 'POST');
        assert.equal(headers.get('X-Upload-Content-Type'), 'application/json');
        if (existing && headers.has('If-Match') && headers.get('If-Match') !== files.get(existing)?.etag)
          return new Response(null, { status: 412 });
        const key = `session-${++counter}`;
        sessions.set(key, {
          metadata: JSON.parse(String(options.body)),
          existing,
        });
        return new Response(null, {
          status: 200,
          headers: {
            Location: `https://www.googleapis.com${url.pathname}?uploadType=resumable&upload_id=${key}`,
          },
        });
      }
      if (url.pathname.startsWith('/upload/drive/v2/files') && url.searchParams.has('upload_id')) {
        assert.equal(method, 'PUT');
        assert.equal(headers.get('Content-Type'), 'application/json');
        const key = url.searchParams.get('upload_id')!;
        const session = sessions.get(key)!;
        sessions.delete(key);
        assert.ok(session);
        const id = session.existing ?? `file-${++counter}`;
        const file: DriveFile = {
          ...files.get(id),
          ...session.metadata,
          id,
          etag: `"${++version}"`,
          labels: { trashed: false },
          downloadUrl: `https://www.googleapis.com/fixture-download/${id}`,
          value: JSON.parse(String(options.body)),
        } as DriveFile;
        files.set(id, file);
        return Response.json(file);
      }
      if (url.pathname.startsWith('/drive/v2/files/')) {
        const file = files.get(url.pathname.split('/').pop()!);
        if (method === 'PATCH') {
          if (!file || file.labels.trashed) return new Response(null, { status: 404 });
          assert.equal(files.get(file.parents[0].id)?.title, 'posts');
          assert.ok(!packName.test(file.title) && headers.has('If-Match'));
          assert.deepEqual(JSON.parse(String(options.body)), {
            labels: { trashed: true },
          });
          if (headers.get('If-Match') !== file.etag) return new Response(null, { status: 412 });
          file.labels.trashed = true;
          file.etag = `"${++version}"`;
          return Response.json(driveMetadata(file));
        }
        assert.equal(method, 'GET');
        return file ? Response.json(driveMetadata(file)) : new Response(null, { status: 404 });
      }
      if (url.pathname.startsWith('/fixture-download/')) {
        const file = files.get(url.pathname.split('/').pop()!);
        return file ? Response.json(file.value) : new Response(null, { status: 404 });
      }
      throw new Error(`Unexpected Drive fixture request: ${method} ${url}`);
    };
    let rs: RemoteStorage | undefined;
    try {
      rs = await createBackend('googledrive');
      const first = await rs.remote.put(
        postPath,
        documentA as unknown as XMLHttpRequestBodyInit,
        'application/json',
        { ifNoneMatch: '*' },
      );
      assert.equal(first.statusCode, 200);
      assert.ok(first.revision);
      assert.deepEqual((await rs.remote.get(postPath)).body, documentA);
      const listing = await rs.remote.get('/truefav/posts/');
      assert.ok((listing.body as Record<string, unknown>)['123.json']);
      const changed = await rs.remote.put(
        postPath,
        documentB as unknown as XMLHttpRequestBodyInit,
        'application/json',
        { ifMatch: first.revision },
      );
      assert.equal(changed.statusCode, 200);
      assert.notEqual(changed.revision, first.revision);
      assert.deepEqual((await rs.remote.get(postPath)).body, documentB);
      const stale = await rs.remote.put(
        postPath,
        documentA as unknown as XMLHttpRequestBodyInit,
        'application/json',
        { ifMatch: first.revision },
      );
      assert.equal(stale.statusCode, 412);
      assert.deepEqual(
        (await rs.remote.get(postPath)).body,
        documentB,
        'stale writer cannot overwrite the latest revision',
      );
      assert.equal(
        [...files.values()].filter((file) => file.mimeType === 'application/vnd.google-apps.folder').length,
        3,
      );
      assert.ok(seenMethods.some((method) => method.startsWith('POST /upload/')));
      await checkArticles(rs, 'googledrive');
      const folderIds = () =>
        [...files.values()]
          .filter((file) => file.mimeType === 'application/vnd.google-apps.folder')
          .map((file) => [file.title, file.id, file.parents[0].id]);
      const beforeReconnect = folderIds();
      assert.deepEqual(beforeReconnect.map(([title]) => title).sort(), [
        'articles',
        'posts',
        'remotestorage',
        'truefav',
      ]);
      await dispose(rs);
      rs = undefined;
      for (const [id, file] of files)
        if (file.mimeType !== 'application/vnd.google-apps.folder') files.delete(id);

      // 記事本文とカードは同名なので、必ず親フォルダーを区別する。
      const cardFile = (name: string) =>
        [...files.values()].find(
          (file) => file.title === name && files.get(file.parents[0].id)?.title === 'posts',
        );
      await runSyncLifecycle(
        context,
        'googledrive',
        ...packedFixture(
          (name) => cardFile(name)?.value,
          (name, value) => {
            const file = cardFile(name)!;
            file.value = value;
            file.etag = `"${++version}"`;
          },
        ),
        () => version,
      );
      assert.deepEqual(
        folderIds().filter(([title]) => title !== 'pins-v1'),
        beforeReconnect,
        'reconnect reuses the same accessible folders',
      );
      assert.equal(folderIds().filter(([title]) => title === 'pins-v1').length, 1);
    } finally {
      if (rs) await dispose(rs);
      globalThis.fetch = originalFetch;
    }
  },
);

test('Dropboxの差分位置は確認後だけ採用し、通信断・認証更新・別の取得にまたがって使わない', async () => {
  let response = {
    status: 200,
    responseText: JSON.stringify({ cursor: 'position' }),
  };
  let offline = false;
  let requests = 0;
  const backend = {
    connected: true,
    token: 'first',
    _initialFetchDone: false,
    _fetchDeltaPromise: null as Promise<void> | null,
    _fetchDeltaCursor: null as string | null,
    put() {},
    _getMetadata() {},
    _uploadSimple() {},
    _shareIfNeeded() {},
    _revCache: { set() {} },
    async _request(method: string, url: string, options: { body: unknown }) {
      assert.equal(method, 'POST');
      assert.equal(url, 'https://api.dropboxapi.com/2/files/list_folder/get_latest_cursor');
      assert.deepEqual(options.body, {
        path: '/remotestorage',
        recursive: true,
        include_deleted: true,
      });
      requests++;
      if (offline) throw new Error('offline');
      return response;
    },
  };
  installDropboxPutFix(backend);
  const confirm = await prepareDropboxCursor(backend);
  assert.ok(confirm);
  assert.equal(backend._fetchDeltaCursor, null);
  backend.token = 'second';
  confirm();
  assert.equal(backend._fetchDeltaCursor, null);
  const concurrent = await prepareDropboxCursor(backend);
  assert.ok(concurrent);
  backend._fetchDeltaPromise = Promise.resolve();
  concurrent();
  assert.equal(backend._fetchDeltaCursor, null);
  assert.equal(await prepareDropboxCursor(backend), undefined);
  assert.equal(requests, 2);
  backend._fetchDeltaPromise = null;
  offline = true;
  await assert.rejects(prepareDropboxCursor(backend), /offline/);
  assert.equal(backend._fetchDeltaCursor, null);
  offline = false;
  for (const invalid of ['not JSON', '{}', '{"cursor":0}', '{"cursor":""}']) {
    response = { status: 200, responseText: invalid };
    assert.equal(await prepareDropboxCursor(backend), undefined);
  }
  response = { status: 409, responseText: '{"cursor":"failed"}' };
  assert.equal(await prepareDropboxCursor(backend), undefined);
  response = { status: 200, responseText: '{"cursor":"latest"}' };
  const apply = await prepareDropboxCursor(backend);
  assert.ok(apply);
  apply();
  assert.equal(backend._fetchDeltaCursor, 'latest');
  assert.equal(await prepareDropboxCursor(backend), undefined);
});

test('Dropboxの初回の一覧だけ親の版をまとめて計算し、通信断後も更新を止めない', async () => {
  for (const interrupt of [false, true]) {
    const folder = '/truefav/posts/';
    let active = true;
    let revision = 'old';
    let calls = 0;
    const backend = {
      put() {},
      _request() {},
      _getMetadata() {},
      _uploadSimple() {},
      _shareIfNeeded() {},
      _revCache: {
        set() {},
        get: () => revision,
        deactivatePropagation() {
          active = false;
        },
        activatePropagation() {
          revision = 'complete';
          active = true;
        },
      },
      async _getFolder(path: string) {
        if (path === folder && !calls++) {
          assert.equal(active, false);
          if (interrupt) throw new Error('offline');
        } else assert.equal(active, true);
        return { statusCode: 200, body: { file: { ETag: 'one' } }, revision };
      },
    };
    installDropboxPutFix(backend);
    await backend._getFolder('/truefav/articles/');
    if (interrupt) await assert.rejects(backend._getFolder(folder), /offline/);
    else
      assert.deepEqual(await backend._getFolder(folder), {
        statusCode: 200,
        body: { file: { ETag: 'one' } },
        revision: 'complete',
      });
    assert.equal(active, true);
    await backend._getFolder(folder);
  }
});

test(
  'real Dropbox adapter and SyncOwner refresh, upload, pull, protect races, and disconnect',
  { timeout: 30_000 },
  async (context) => {
    const originalFetch = globalThis.fetch;
    type Stored = { value: unknown; rev: string };
    const files = new Map<string, Stored>();
    let version = 0;
    let race: 'update' | 'create' | undefined;
    const uploadModes: string[] = [];
    let listedFolders = false;
    const metadata = (path: string, file: Stored) => ({
      '.tag': 'file',
      name: path.split('/').pop(),
      path_display: path,
      path_lower: path.toLowerCase(),
      rev: file.rev,
      server_modified: '2026-10-31T00:00:00Z',
      size: JSON.stringify(file.value).length,
    });
    const missing = () =>
      Response.json(
        {
          error_summary: 'path/not_found/',
          error: { '.tag': 'path', path: { '.tag': 'not_found' } },
        },
        { status: 409 },
      );
    const conflict = () =>
      Response.json(
        {
          error_summary: 'path/conflict/file/',
          error: {
            '.tag': 'path',
            path: {
              reason: { '.tag': 'conflict', conflict: { '.tag': 'file' } },
              upload_session_id: 'fixture-upload-session',
            },
          },
        },
        { status: 409 },
      );
    globalThis.fetch = async (input, options = {}) => {
      const url = new URL(String(input)),
        headers = new Headers(options.headers);
      if (url.pathname === '/oauth2/token') {
        assert.equal(url.origin, 'https://api.dropboxapi.com');
        const form = new URLSearchParams(String(options.body));
        assert.equal(form.get('grant_type'), 'refresh_token');
        assert.equal(form.get('refresh_token'), 'fixture-refresh');
        assert.equal(form.get('client_id'), 'fixture-public-key');
        assert.equal(form.has('client_secret'), false);
        return Response.json({
          access_token: 'fixture-token',
          token_type: 'bearer',
          expires_in: 14_400,
        });
      }
      assert.equal(headers.get('Authorization'), 'Bearer fixture-token');
      if (url.pathname === '/2/files/get_metadata') {
        const { path } = JSON.parse(String(options.body)),
          file = files.get(path);
        return file ? Response.json(metadata(path, file)) : missing();
      }
      if (url.pathname === '/2/files/delete_v2') {
        assert.equal(url.origin, 'https://api.dropboxapi.com');
        assert.equal(options.method, 'POST');
        const { path, parent_rev } = JSON.parse(String(options.body));
        assert.match(path, /^\/remotestorage\/truefav\/posts\/(?:\d+|web-[a-f0-9]{64})\.json$/);
        assert.ok(parent_rev);
        const file = files.get(path);
        if (!file)
          return Response.json(
            {
              error: {
                '.tag': 'path_lookup',
                path_lookup: { '.tag': 'not_found' },
              },
            },
            { status: 409 },
          );
        if (file.rev !== parent_rev)
          return Response.json(
            {
              error: {
                '.tag': 'path_write',
                path_write: { '.tag': 'conflict' },
              },
            },
            { status: 409 },
          );
        files.delete(path);
        return Response.json({ metadata: metadata(path, file) });
      }
      if (url.pathname === '/2/files/upload') {
        assert.equal(
          headers.get('Content-Type'),
          'application/octet-stream',
          'document uploads must not use the RPC JSON content type',
        );
        const args = JSON.parse(headers.get('Dropbox-API-Arg')!);
        if (race) {
          files.set(args.path, {
            value: { winner: race },
            rev: `rev-${++version}`,
          });
          race = undefined;
        }
        const file = files.get(args.path),
          mode = args.mode['.tag'];
        uploadModes.push(mode);
        if (mode === 'add' && file) {
          assert.equal(args.strict_conflict, true);
          assert.equal(args.autorename, false);
          return conflict();
        }
        if (mode === 'update' && (!file || file.rev !== args.mode.update)) {
          assert.equal(args.strict_conflict, true);
          return conflict();
        }
        const saved = {
          value: JSON.parse(String(options.body)),
          rev: `rev-${++version}`,
        };
        files.set(args.path, saved);
        return Response.json(metadata(args.path, saved));
      }
      if (url.pathname === '/2/files/download') {
        const { path } = JSON.parse(headers.get('Dropbox-API-Arg')!),
          file = files.get(path);
        if (!file) return missing();
        return Response.json(file.value, {
          headers: {
            'Dropbox-API-Result': JSON.stringify(metadata(path, file)),
          },
        });
      }
      if (url.pathname === '/2/files/list_folder') {
        const { path, recursive } = JSON.parse(String(options.body));
        const entries = [...files.entries()]
          .filter(
            ([name]) =>
              name.startsWith(`${path}/`) && (recursive || !name.slice(path.length + 1).includes('/')),
          )
          .map(([name, value]) => metadata(name, value));
        // グループの一覧は直下だけを読む。利用者が作ったサブフォルダーもカードに含めない。
        if (!recursive && path === '/remotestorage/truefav/posts' && entries.length) {
          const folder = {
            '.tag': 'folder',
            name: 'extra',
            path_display: path + '/extra',
            path_lower: path + '/extra',
          };
          listedFolders = true;
          const pins = [...files.keys()].some((file) => file.startsWith(path + '/pins-v1/'))
            ? [
                {
                  '.tag': 'folder',
                  name: 'pins-v1',
                  path_display: path + '/pins-v1',
                  path_lower: path + '/pins-v1',
                },
              ]
            : [];
          return Response.json({
            entries: [folder, ...pins, ...entries],
            cursor: 'fixture-cursor',
            has_more: false,
          });
        }
        // Dropbox の再帰一覧には、指定したフォルダー自身と途中のフォルダーも含まれる。
        // ファイルだけの応答では、これらをカードと誤認しても検出できない。
        if (recursive && entries.length) {
          const folders = new Set<string>([path]);
          for (const file of entries) {
            let parent = file.path_display.slice(0, file.path_display.lastIndexOf('/'));
            while (parent.length > path.length) {
              folders.add(parent);
              parent = parent.slice(0, parent.lastIndexOf('/'));
            }
          }

          const directories = [...folders].map((folder) => ({
            '.tag': 'folder',
            name: folder.split('/').pop(),
            path_display: folder,
            path_lower: folder.toLowerCase(),
          }));
          listedFolders = true;
          return Response.json({
            entries: [...directories, ...entries],
            cursor: 'fixture-cursor',
            has_more: false,
          });
        }
        return Response.json({
          entries,
          cursor: 'fixture-cursor',
          has_more: false,
        });
      }
      if (url.pathname === '/2/files/list_folder/continue')
        return Response.json({
          entries: [...files.entries()].map(([name, value]) => metadata(name, value)),
          cursor: 'fixture-cursor',
          has_more: false,
        });
      throw new Error(`Unexpected Dropbox fixture request: ${url}`);
    };
    let rs: RemoteStorage | undefined;
    try {
      rs = await createBackend('dropbox');
      const first = await rs.remote.put(
        postPath,
        documentA as unknown as XMLHttpRequestBodyInit,
        'application/json',
        { ifNoneMatch: '*' },
      );
      assert.equal(first.statusCode, 200);
      assert.ok(first.revision);
      assert.deepEqual((await rs.remote.get(postPath)).body, documentA);
      assert.ok(((await rs.remote.get('/truefav/posts/')).body as Record<string, unknown>)['123.json']);
      const updated = await rs.remote.put(
        postPath,
        documentB as unknown as XMLHttpRequestBodyInit,
        'application/json',
        { ifMatch: first.revision },
      );
      assert.equal(updated.statusCode, 200);
      assert.deepEqual((await rs.remote.get(postPath)).body, documentB);
      race = 'update';
      assert.equal(
        (
          await rs.remote.put(postPath, documentA as unknown as XMLHttpRequestBodyInit, 'application/json', {
            ifMatch: updated.revision,
          })
        ).statusCode,
        412,
      );
      assert.deepEqual((await rs.remote.get(postPath)).body, {
        winner: 'update',
      });
      const newPath = '/truefav/posts/456.json';
      race = 'create';
      assert.equal(
        (
          await rs.remote.put(newPath, documentA as unknown as XMLHttpRequestBodyInit, 'application/json', {
            ifNoneMatch: '*',
          })
        ).statusCode,
        412,
      );
      assert.deepEqual((await rs.remote.get(newPath)).body, {
        winner: 'create',
      });
      assert.deepEqual(uploadModes, ['add', 'update', 'update', 'add']);
      const unconditionalPath = '/truefav/posts/789.json';
      assert.equal(
        (
          await rs.remote.put(
            unconditionalPath,
            documentA as unknown as XMLHttpRequestBodyInit,
            'application/json',
            {},
          )
        ).statusCode,
        200,
      );
      assert.equal(uploadModes.at(-1), 'overwrite');
      await checkArticles(rs, 'dropbox');
      assert.deepEqual((await rs.remote.get(unconditionalPath)).body, documentA);
      await dispose(rs);
      rs = undefined;
      // The earlier direct tests store minimal documents, not complete TrueFav posts.
      // Remove only that fixture data before the application-level synchronization.
      files.clear();
      listedFolders = false;
      await runSyncLifecycle(
        context,
        'dropbox',
        ...packedFixture(
          (name) => files.get(`/remotestorage/truefav/posts/${name}`)?.value,
          (name, value) => {
            files.set(`/remotestorage/truefav/posts/${name}`, {
              value,
              rev: `rev-${++version}`,
            });
          },
        ),
        () => version,
      );
      assert.ok(listedFolders, '復元時にフォルダーを含む一覧を読み込んだ');
    } finally {
      if (rs) await dispose(rs);
      globalThis.fetch = originalFetch;
    }
  },
);
