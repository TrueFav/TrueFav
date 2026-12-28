import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { forceCloseDatabase, indexedDB as memory } from 'fake-indexeddb';
import { InterruptedRestore, restoreBackup, verifyBackup, writeBackup } from '../src/lib/backup';
import { writeOfflineHtml } from '../src/lib/offline-viewer';
import { backupBlob } from '../src/lib/backup';
import { appendJournal } from '../src/lib/daily-store';
import { decryptBackup, writeEncryptedBackup } from '../src/lib/encrypted-backup';
import { createPreferenceStore } from '../src/lib/library-preferences';
import { countUnconfirmed, fileRecords, trackFile, noteDownload } from '../src/lib/backup-record';
import { createShortcutStore, portableShortcuts } from '../src/lib/library-shortcuts';
import { listCardPins, listTagPins, reorderPins, setCardPin } from '../src/lib/pins';
import { createHash } from 'node:crypto';
import { currentLanguage, languages, setLanguage } from '../src/lib/i18n';
import { syncArticles } from '../src/lib/article-sync';
import type { Remote } from 'remotestoragejs/release/types/remote';
import {
  articleSnapshot,
  listArticleIndexes,
  listPending,
  listPosts,
  markSynced,
  readArticleBodies,
  removePosts,
  mergeRemote,
  saveBookmark,
  saveNote,
  savePost,
  setMeta,
  subscribe,
  updateAnnotations,
  updateMemo,
  updateTags,
  updateTrash,
} from '../src/lib/repository';
import { bookmarkId } from '../src/lib/bookmark';
import { searchArticles, unpack } from '../src/lib/article-search';
import { attached, red } from './image-fixture';
import { authorProfile } from '../src/lib/post-details';
import { sharedCard } from '../src/lib/mcp-scope';
import { exportCSV, exportJSON, parseImport } from '../src/lib/transfer';

// Switch to a fresh in-memory database, never a browser profile.
async function fresh() {
  assert.equal(indexedDB, memory);
  await new Promise<void>((resolve, reject) => {
    const request = memory.deleteDatabase('truefav');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

async function snapshot() {
  const parts: Blob[] = [];
  const stats = await writeBackup(async (part) => {
    parts.push(part);
  });
  return { file: new Blob(parts), stats };
}

const draft = {
  url: 'https://backup.example/a',
  title: '記事タイトル',
  text: '概要',
  postedAt: '2024-01-01',
};
const article = { text: '検索の手がかりは珈琲豆\n' + 'あ'.repeat(4000), truncated: true };

test('保存した検索は選択時だけコピーし、取消や破損では反映せず、既存の条件を残す', async () => {
  await fresh();
  const store = createShortcutStore(false);
  await saveBookmark(draft);
  await store.change({ type: 'save', name: '散歩', query: { text: 'private search', tags: ['散歩'] } });
  await store.change({ type: 'pin', tag: '散歩', pinned: true });
  const ordinary = await (await backupBlob()).file.text();
  assert.doesNotMatch(ordinary, /private search/);
  assert.deepEqual(JSON.parse(ordinary.split('\n')[0]).shortcuts, {
    pinned: ['散歩'],
    searches: [],
  });
  const options = { includeShortcuts: true };
  const { file } = await backupBlob(undefined, undefined, options);
  const content = await file.text();
  const saved = JSON.parse(content.split('\n')[0]).shortcuts;
  assert.equal(saved.searches[0].query.text, 'private search');
  saved.searches[0].query.futureFilter = true;
  assert.throws(() => portableShortcuts(saved));
  const parts: Blob[] = [];
  await writeBackup(
    async (part) => {
      parts.push(part);
    },
    undefined,
    undefined,
    { project: (post) => post, articles: false },
    options,
  );
  assert.doesNotMatch(await new Blob(parts).text(), /private search|shortcuts/);
  await fresh();
  await store.change({ type: 'save', name: '散歩', query: { text: 'local' } });
  await store.change({ type: 'pin', tag: '本', pinned: true });
  const before = await store.load();
  const counts = { searches: 1, pinned: 1 };
  assert.equal(
    await restoreBackup(file, (stats) => {
      assert.deepEqual(stats.shortcuts, counts);
      return false;
    }),
    undefined,
  );
  await assert.rejects(restoreBackup(new Blob([content.replace('private search', 'changed')])));
  assert.deepEqual(await store.load(), before);
  assert.equal((await listPosts()).length, 0);
  assert.deepEqual((await restoreBackup(file))?.shortcuts, counts);
  assert.deepEqual((await restoreBackup(file))?.shortcuts, { searches: 0, pinned: 0 });
  const after = await store.load();
  assert.deepEqual(after.pinned, ['本', '散歩']);
  assert.deepEqual(
    after.searches.map((s) => [s.name, s.query.text]),
    [
      ['散歩', 'local'],
      ['散歩 (2)', 'private search'],
    ],
  );
});

test('メモと記事のピンを指定順で追加し、既存のピンやゴミ箱を変更しない', async () => {
  await fresh();
  const a = await saveNote({ memo: '旅程' });
  const b = await saveBookmark(draft);
  const c = await saveBookmark({
    ...draft,
    url: 'https://backup.example/not-on-target',
  });
  const d = await saveNote({ memo: 'ゴミ箱' });
  for (const post of [a, b, c, d]) await setCardPin(post.id, true);
  await reorderPins('card', [d.id, c.id, a.id, b.id]);
  await updateTrash([d], 'move');
  const { file } = await backupBlob();
  const content = await file.text();
  assert(!content.includes(d.id));
  const legacy = await backupBlob(undefined, undefined, {
    legacyHandoff: true,
  });
  assert.doesNotMatch(await legacy.file.text(), /"pin":/);
  const parts: Blob[] = [];
  await writeBackup(
    async (block) => {
      parts.push(block);
    },
    undefined,
    undefined,
    {
      project: (post) => post,
      articles: false,
    },
  );
  assert.doesNotMatch(await new Blob(parts).text(), /"pin":|shortcuts/);
  await fresh();
  const local = await saveNote({ memo: '元からあるピン' });
  await setCardPin(local.id, true);
  const trashed = await saveBookmark({ ...draft, url: c.url });
  await updateTrash([trashed], 'move');
  await restoreBackup(file, (stats) => {
    assert.equal(stats.shortcuts?.cards, 3);
    return false;
  });
  assert.deepEqual(await listCardPins(), [local.id]);
  assert.equal((await restoreBackup(file))?.shortcuts?.cards, 2);
  assert.deepEqual(await listCardPins(), [local.id, a.id, b.id]);
  assert.equal((await restoreBackup(file))?.shortcuts?.cards, 0);
  assert.deepEqual(await listCardPins(), [local.id, a.id, b.id]);
  assert.deepEqual(await listTagPins(), []);
  assert.equal((await listPosts()).find((r) => r.id === a.id)?.updatedAt, a.updatedAt);
  await fresh();
});

test('検査値が正しくても、不正なピン順位や重複順位なら1件も取り込まない', async () => {
  await fresh();
  await saveNote({ memo: '一つ目' });
  await saveNote({ memo: '二つ目' });
  const [header, a, b, footer] = (await (await backupBlob()).file.text()).trimEnd().split('\n');
  await fresh();
  for (const pin of [0, -1, 1.5, '1', 1, Number.MAX_SAFE_INTEGER + 1]) {
    const rows = [
      header,
      JSON.stringify({ ...JSON.parse(a), pin }),
      JSON.stringify({ ...JSON.parse(b), pin: 1 }),
    ];
    const hash = rows.reduce(
      (previous, row) =>
        createHash('sha256')
          .update(previous + row + '\n')
          .digest('hex'),
      '',
    );
    const file = new Blob([[...rows, JSON.stringify({ ...JSON.parse(footer), hash })].join('\n') + '\n']);
    await assert.rejects(verifyBackup(file));
    await assert.rejects(restoreBackup(file));
    assert.deepEqual(await listPosts(), []);
  }
});

test('ファイルを閉じた時点のカードと記事だけを数え、ダウンロード開始と未送信の本文は区別する', async () => {
  await fresh();
  const saved = await saveBookmark(draft, 'capture', article);
  const posts = await listPosts();
  const versions = await articleSnapshot();
  const pending = new Set([saved.id]);
  const track = trackFile('jsonl');
  await backupBlob(undefined, undefined, track);
  await noteDownload();
  const before = await fileRecords();
  assert.ok(before.download);
  assert.equal(before.receipt, undefined);
  assert.equal(countUnconfirmed(posts, versions, pending, 'drive'), 1);
  assert.equal(countUnconfirmed(posts, versions, new Set(), 'drive'), 1);
  await track.completed();
  const { receipt } = await fileRecords();
  assert.equal(countUnconfirmed(posts, versions, pending, undefined, receipt), 0);
  assert.equal(
    countUnconfirmed([{ id: saved.id, updatedAt: 'newer' }], versions, pending, undefined, receipt),
    1,
  );
  const v = versions.get(saved.id)!;
  v.digest = 'newer';
  assert.equal(countUnconfirmed(posts, versions, pending, 'drive', receipt), 1);
  v.confirmed = { account: 'drive', etag: 'v2' };
  assert.equal(countUnconfirmed(posts, versions, new Set(), 'dropbox', receipt), 1);
  assert.equal(countUnconfirmed(posts, versions, new Set(), 'drive', receipt), 0);
  assert.equal(countUnconfirmed(posts, versions, pending, 'drive', receipt), 1);
});

test('閲覧用HTMLは5言語で空の一覧、複数ブロック、本文と画像を復元可能なまま保持する', async (t) => {
  await fresh();
  const original = currentLanguage();
  t.after(async () => {
    setLanguage(original);
    await fresh();
  });
  const digest = (s: string) => createHash('sha256').update(s).digest('base64');
  const prepare = async () => {
    const chunks: Blob[] = [];
    const stats = await writeOfflineHtml(async (chunk) => {
      chunks.push(chunk);
    });
    const html = await new Blob(chunks).text();
    assert.match(html, /default-src 'none'/);
    for (const name of ['script', 'style']) {
      const [match] = [...html.matchAll(new RegExp('<' + name + '>([\\s\\S]+?)</' + name + '>', 'g'))];
      assert.ok(match);
      assert.ok(html.includes(name + "-src 'sha256-" + digest(match[1]) + "'"));
    }
    const parts = [...html.matchAll(/<pre hidden data-hash="([^"]+)">([^<]+)<\/pre>/g)].map((m) => {
      const text = m[2].replaceAll('&lt;', '<').replaceAll('&amp;', '&');
      assert.equal(digest(text), m[1]);
      return text;
    });
    const file = new Blob(parts);
    const checked = await verifyBackup(file);
    assert.equal(checked.count, stats.count);
    assert.equal(checked.articles, stats.articles);
    return { file, html, stats, blocks: parts.length };
  };
  for (const lang of Object.keys(languages)) {
    setLanguage(lang);
    const { html, stats } = await prepare();
    assert.ok(html.includes('<html lang="' + lang + '">'));
    assert.deepEqual(stats, { count: 0, articles: 0 });
  }

  const literal = '</pre><script>untrusted()</script>&lt; 漢字 🍵\n\u2028 &amp; &#60;';
  const saved = await saveBookmark({ ...draft, attachments: attached(), memo: literal }, 'capture', article);
  for (let i = 0; i < 33; i++) await saveBookmark({ ...draft, url: draft.url + i });
  const trash = await saveBookmark({ ...draft, title: 'hidden-in-bin', url: draft.url + 'x' });
  await updateTrash([trash], 'move');
  await setMeta('truefav:sync-credentials', { token: 'unrelated-credential' });
  const { file, html, stats, blocks } = await prepare();
  assert.deepEqual(stats, { count: 34, articles: 1 });
  assert.equal(blocks, 4);
  assert.doesNotMatch(html, /hidden-in-bin|unrelated-credential|<script>untrusted/);
  await fresh();
  assert.deepEqual(await restoreBackup(file), { imported: 34, restored: 1, skipped: 0 });
  const restored = (await listPosts()).find((entry) => entry.id === saved.id)!;
  assert.equal(restored.memo, saved.memo);
  assert.equal(restored.attachments?.images[0].data, red);
  assert.equal(await unpack((await readArticleBodies([saved.id]))[0]!), article.text);
});

test('保存領域が一時的に開けない場合も、接続が強制終了した場合も次の操作で復旧する', async (t) => {
  await fresh();
  const open = memory.open.bind(memory);
  let attempts = 0;
  let connection!: IDBDatabase;
  t.mock.method(memory, 'open', (...args: Parameters<typeof open>) => {
    if (++attempts === 1) throw new DOMException('一時的に開けません。', 'QuotaExceededError');
    const request = open(...args);
    request.addEventListener('success', () => {
      connection = request.result;
    });
    return request;
  });

  await assert.rejects(listPosts(), { name: 'QuotaExceededError' });
  const saved = await saveBookmark(draft, 'capture', article);
  assert.equal(attempts, 2);
  const closed = new Promise<void>((resolve) => connection.addEventListener('close', () => resolve()));
  // fake-indexeddb 6 の型宣言ではインスタンスの代わりにコンストラクターを要求する。
  (forceCloseDatabase as unknown as (db: IDBDatabase) => void)(connection);
  await closed;

  const [posts, pending, bodies] = await Promise.all([
    listPosts(),
    listPending(),
    readArticleBodies([saved.id]),
  ]);
  assert.equal(attempts, 3);
  assert.deepEqual(posts, [saved]);
  assert.deepEqual(pending, [saved]);
  assert.equal(await unpack(bodies[0]!), article.text);
  await updateMemo(saved.id, '再接続後のメモ');
  assert.equal((await listPending())[0].memo, '再接続後のメモ');
  await fresh();
});

// 指定の1件で、書き込みを予約できない場合と、予約後に取り消される場合を再現する。
function failPendingWrite(t: TestContext, at: number, failure: 'quota' | 'abort') {
  const put = IDBObjectStore.prototype.put;
  let count = 0;
  t.mock.method(
    IDBObjectStore.prototype,
    'put',
    function (this: IDBObjectStore, ...args: Parameters<typeof put>) {
      if (this.name !== 'pending' || ++count !== at) return put.apply(this, args);
      if (failure === 'quota') {
        throw new DOMException('空き容量がありません。', 'QuotaExceededError');
      }

      const request = put.apply(this, args);
      request.addEventListener('success', () => this.transaction.abort());
      return request;
    },
  );
}

test('a failed bookmark edit keeps the previous card, article and sync state until retry', async (t) => {
  await fresh();
  const saved = await saveBookmark(draft, 'capture', article);
  await markSynced(saved.id, saved.updatedAt);
  const before = await articleSnapshot();
  const indexes = await listArticleIndexes();
  let notifications = 0;
  t.after(subscribe(() => notifications++));

  const edit = () =>
    saveBookmark({ ...draft, title: '改訂版' }, 'edit', { text: '新しい本文', truncated: false });
  failPendingWrite(t, 1, 'quota');
  await assert.rejects(edit(), { name: 'QuotaExceededError' });

  assert.deepEqual(await listPosts(), [saved]);
  assert.deepEqual(await listPending(), []);
  assert.deepEqual(await articleSnapshot(), before);
  assert.deepEqual(await listArticleIndexes(), indexes);
  assert.equal(await unpack((await readArticleBodies([saved.id]))[0]!), article.text);
  assert.equal(notifications, 0);

  const retried = await edit();
  assert.equal(retried.title, '改訂版');
  assert.deepEqual(await listPosts(), [retried]);
  assert.deepEqual(await listPending(), [retried]);
  assert.equal(await unpack((await readArticleBodies([saved.id]))[0]!), '新しい本文');
  assert.equal(notifications, 1);
  await fresh();
});

test('portable backup restores cards, independent article revisions, truncated text and search offline', async () => {
  await fresh();
  const p = await saveBookmark({ ...draft, attachments: attached() }, 'capture', article);
  await updateMemo(p.id, '手書きのメモ');
  await updateTags([p.id], ['資料']);
  await savePost({
    kind: 'post',
    id: '31415926535',
    source: 'like',
    text: 'サンプル',
    links: [],
    media: [],
    url: 'https://x.com/example/status/31415926535',
    author: { name: '例', handle: 'example' },
    postedAt: null,
  });
  const removed = await saveBookmark({ ...draft, url: draft.url + '2', title: '消した項目' });
  await removePosts([removed.id]);
  await setMeta('truefav:sync-credentials', { token: 'not-for-the-backup' });
  const before = await listPosts(),
    revision = (await articleSnapshot()).get(p.id)!;
  const { file, stats } = await snapshot();
  assert.deepEqual(stats, { count: 2, articles: 1 });
  assert.doesNotMatch(await file.text(), /not-for-the-backup|消した項目|article-index|confirmed|etag/);
  await fresh();
  assert.deepEqual(await restoreBackup(file), { imported: 2, restored: 1, skipped: 0 });
  assert.deepEqual(await listPosts(), before);
  assert.deepEqual((await listPosts()).find((item) => item.id === p.id)?.attachments, attached());
  assert.equal((await listPending()).length, 2);
  const index = await listArticleIndexes();
  assert.equal(index.get(p.id)?.truncated, true);
  assert.equal((await articleSnapshot()).get(p.id)?.updatedAt, revision.updatedAt);
  const hits = await searchArticles([p], index, '珈琲豆', readArticleBodies, new AbortController().signal);
  assert.ok(hits.has(p.id));
  assert.equal(await unpack((await readArticleBodies([p.id]))[0]!), article.text);
  await fresh();
});

test('手動の投稿者情報とSNSの操作履歴が再保存・別端末・バックアップ復元で一致する', async () => {
  await fresh();
  const avatarOverride = 'data:image/webp;base64,' + red;
  const examples = [
    ['youtube', 'https://www.youtube.com/watch?v=test1234567', '', 'https://www.youtube.com/@sample'],
    [
      'bluesky',
      'https://bsky.app/profile/sample.example/post/3abcxy2',
      'sample.example',
      'https://bsky.app/profile/sample.example',
    ],
    [
      'misskey',
      'https://misskey.io/notes/abc123',
      'sample@remote.example',
      'https://misskey.io/@sample@remote.example',
    ],
    [
      'mastodon',
      'https://mastodon.social/@sample/1234567',
      'sample@mastodon.social',
      'https://mastodon.social/@sample',
    ],
  ] as const;

  for (const [network, url, handle, profile] of examples) {
    const author = handle ? { name: '取得した名前', handle } : undefined;
    const input = { url, title: network, text: handle ? '公開本文' : '' };
    const first = await saveBookmark(input, 'capture', undefined, 'like', { network, author });
    const authorOverride = handle ? '手入力の名前' : '@sample';
    await updateAnnotations(first.id, {
      authorOverride,
      avatarOverride,
      memo: '自分だけのメモ',
      tags: ['資料'],
    });

    // 同じ投稿を別の操作で再保存。今回はAPIから本文も名前も取れなかった場合。
    const again = await saveBookmark({ url, title: '', text: '' }, 'capture', undefined, 'bookmark', {
      network,
    });
    assert.equal(again.id, first.id);
    assert.equal(again.savedAt, first.savedAt);
    assert.equal(again.text, input.text);
    assert.equal(again.authorOverride, authorOverride);
    assert.equal(again.avatarOverride, avatarOverride);
    assert.equal(again.memo, '自分だけのメモ');
    assert.deepEqual(again.tags, ['資料']);
    assert.deepEqual(again.social?.actions, ['like', 'bookmark']);
    assert.deepEqual(again.social?.author, author);
    assert.equal(authorProfile(again), profile);

    const shared = sharedCard(again, { memos: false, images: true });
    assert.ok(shared);
    assert.equal(shared.avatarOverride, undefined);
    assert.equal(shared.memo, undefined);
  }

  // 同期の送信待ちを通信時のJSONに通し、空の端末で2回受け取る。
  const before = await listPosts();
  const queue = await listPending();
  assert.equal(before.length, examples.length);
  assert.equal(queue.length, examples.length);
  for (const format of ['json', 'csv'] as const) {
    const data = format === 'json' ? exportJSON(before) : exportCSV(before);
    assert.deepEqual(parseImport(data, format).posts, before);
  }
  const { file } = await snapshot();
  await fresh();
  for (const record of queue) {
    const remote = JSON.parse(JSON.stringify(record));
    assert.equal(await mergeRemote(remote), true);
    assert.equal(await mergeRemote(remote), false);
  }
  assert.deepEqual(await listPosts(), before);
  assert.deepEqual(await listPending(), []);

  // さらに別の空の端末へJSONLから復元し、2度目の復元で増えないことを確認する。
  await fresh();
  assert.equal((await restoreBackup(file))?.imported, examples.length);
  assert.equal((await restoreBackup(file))?.imported, 0);
  assert.deepEqual(await listPosts(), before);
  assert.equal((await listPending()).length, examples.length);
  await fresh();
});

test('a backup fills absent text once, never overwrites edits or resurrects a deletion', async () => {
  await fresh();
  const { id } = await saveBookmark(draft, 'capture', article);
  const { file } = await snapshot();
  await fresh();
  await saveBookmark(draft);
  await updateMemo(id, '新しいメモ');
  assert.deepEqual(await restoreBackup(file), { imported: 0, restored: 1, skipped: 0 });
  assert.equal((await listPosts())[0].memo, '新しいメモ');
  await saveBookmark(draft, 'capture', { text: '二版', truncated: false });
  assert.equal((await restoreBackup(file))?.skipped, 1);
  assert.equal(await unpack((await readArticleBodies([id]))[0]!), '二版');
  await saveBookmark(draft, 'capture', null);
  const cleared = await snapshot();
  assert.equal((await restoreBackup(file))?.skipped, 1);
  await fresh();
  await restoreBackup(cleared.file);
  assert.equal((await articleSnapshot()).get(id)?.digest, null);
  assert.equal((await restoreBackup(file))?.restored, 0);
  await removePosts([id]);
  assert.equal((await restoreBackup(file))?.skipped, 1);
  assert.equal((await listPosts()).length, 0);
  assert.equal((await listArticleIndexes()).size, 0);
  await fresh();
});

test('画像と本文が揃っているカードの再取り込みでカード本体を読み直さない', async (t) => {
  await fresh();
  for (let i = 0; i < 34; i++)
    await saveBookmark({ ...draft, url: draft.url + i, attachments: attached() }, 'capture', article);
  const { file } = await snapshot();
  const before = await listPending();
  await fresh();
  const get = IDBObjectStore.prototype.get;
  let reads = 0;
  const spy = t.mock.method(
    IDBObjectStore.prototype,
    'get',
    function (this: IDBObjectStore, ...args: Parameters<typeof get>) {
      if (this.name === 'posts') reads++;
      return get.apply(this, args);
    },
  );
  assert.deepEqual(await restoreBackup(file), { imported: 34, restored: 34, skipped: 0 });
  assert.deepEqual(await restoreBackup(file), { imported: 0, restored: 0, skipped: 34 });
  assert.equal(reads, 0);
  spy.mock.restore();
  assert.deepEqual(await listPending(), before);
  assert.deepEqual(await listPosts(), before);
  await fresh();
});

test('移行先だけのカードが多数あっても末尾の編集・削除・ゴミ箱・送信待ちを残す', async () => {
  await fresh();
  const pages = await Promise.all(
    Array.from({ length: 16 }, async (_, i) => {
      const url = draft.url + i;
      return { url, id: await bookmarkId(url) };
    }),
  );
  pages.sort((a, b) => a.id.localeCompare(b.id));
  const first = pages[0],
    deleted = pages[13],
    trash = pages[14],
    edited = pages[15];
  for (const { url } of [first, deleted, trash, edited]) {
    await saveBookmark({ ...draft, url, attachments: attached() }, 'capture', article);
  }
  const { file } = await snapshot();
  await fresh();
  // 最初のIDだけが未登録。残る3件は一括取得の上限より後ろにある。
  for (const { url } of pages.slice(1)) await saveBookmark({ ...draft, url });
  await removePosts([deleted.id]);
  const toTrash = (await listPosts()).find((row) => row.id === trash.id)!;
  await updateTrash([toTrash], 'move');
  await updateMemo(edited.id, '移行先での編集');
  const previous = await listPending();
  assert.deepEqual(await restoreBackup(file), { imported: 1, restored: 2, skipped: 2 });
  const pending = await listPending();
  assert.equal(pending[0].id, first.id);
  assert.deepEqual(pending[0].attachments, attached());
  assert.deepEqual(pending.slice(1), previous);
  assert.deepEqual([...(await listArticleIndexes()).keys()].sort(), [first.id, edited.id]);
  assert.deepEqual(await restoreBackup(file), { imported: 0, restored: 0, skipped: 4 });
  assert.deepEqual(await listPending(), pending);
  await fresh();
});

test('preflight rejects tampered, reordered, or truncated input before any batch is committed', async () => {
  await fresh();
  for (let i = 0; i < 36; i++) await saveBookmark({ ...draft, url: draft.url + i }, 'capture', article);
  const { file } = await snapshot(),
    raw = await file.text();
  await fresh();
  const lines = raw.trimEnd().split('\n');
  [lines[1], lines[2]] = [lines[2], lines[1]];
  for (const data of [
    raw.slice(0, -10),
    raw.replace('記事タイトル', '上書き'),
    raw.replace('珈琲豆', '豆'),
    lines.join('\n'),
    raw + '{}\n',
    '',
    raw.replace('"version":1', '"version":9'),
  ]) {
    await assert.rejects(restoreBackup(new Blob([data])));
  }
  assert.equal(
    await restoreBackup(file, (stats) => {
      assert.equal(stats.count, 36);
      return false;
    }),
    undefined,
  );
  assert.equal((await listPosts()).length, 0);
  assert.equal((await listPending()).length, 0);
  assert.equal((await listArticleIndexes()).size, 0);
  await fresh();
});

test('改行や日本語が細切れになっても、カードの照合値と自動保存の変更判定を維持する', async () => {
  await fresh();
  await saveBookmark({ ...draft, attachments: attached(), memo: '夕暮れ🌄' }, 'new', article);
  const parts: Blob[] = [];
  let fingerprint = '';
  await writeBackup(
    async (part) => {
      parts.push(part);
    },
    undefined,
    (hash) => {
      fingerprint = hash;
    },
  );
  const original = new Blob(parts);
  const text = await original.text();
  const records = text.trimEnd().split('\n').slice(1, -1);
  // 自動保存で使う以前の照合値を独立して計算する。改行は行末とまとまりの末尾に1つずつ。
  const data = new TextEncoder().encode(records.join('\n') + '\n\n');
  const expected = Buffer.from(await crypto.subtle.digest('SHA-256', data)).toString('hex');
  assert.equal(fingerprint, expected);

  const input = new Blob([text.trimEnd().replaceAll('\n', '\r\n')]);
  const bytes = new Uint8Array(await input.arrayBuffer());
  input.stream = () =>
    new ReadableStream({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 31) controller.enqueue(bytes.slice(i, i + 31));
        controller.close();
      },
    });
  assert.deepEqual(await verifyBackup(input), await verifyBackup(original));
  await fresh();
});

test('URLとIDが食い違う記録で復元できないファイルを完成させない', async () => {
  await fresh();
  const saved = await saveBookmark(draft);
  const connection = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = memory.open('truefav');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = connection.transaction('posts', 'readwrite');
      tx.objectStore('posts').put({ ...saved, url: 'https://backup.example/another' });
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    connection.close();
  }

  const parts: Blob[] = [];
  await assert.rejects(
    writeBackup(async (part) => {
      parts.push(part);
    }),
  );
  assert.doesNotMatch(await new Blob(parts).text(), /"end":true/);
  await fresh();
});

// ファイル選択後、検査と復元の間に内容が変わった状態を再現する。
test('事前検査後の差し替えでは、確認した内容と異なるカードを1件も保存しない', async () => {
  await fresh();
  for (let i = 0; i < 65; i++) await saveBookmark({ ...draft, url: draft.url + i });
  const rows = await listPosts();
  const { file } = await snapshot();

  // 別の正常なバックアップに差し替えた場合も、件数と末尾のハッシュだけでは防げない。
  await updateMemo(rows[2].id, '確認していないメモ');
  const other = (await snapshot()).file;
  await fresh();

  function replacedBy(next: Blob) {
    const source = new Blob([file]);
    let reads = 0;
    source.stream = () => (++reads === 1 ? file : next).stream();
    return source;
  }

  await assert.rejects(restoreBackup(replacedBy(other)));
  assert.equal((await listPosts()).length, 0);

  // 最初のまとまりだけが同じなら、次のまとまりで止まる。未確認の部分は同期待ちにも残らない。
  const raw = await file.text();
  const lines = raw.split('\n');
  lines[35] = lines[35].replace('記事タイトル', '差し替え');
  await assert.rejects(restoreBackup(replacedBy(new Blob([lines.join('\n')]))), /32/);
  assert.deepEqual(await listPosts(), rows.slice(0, 32));
  assert.deepEqual(await listPending(), rows.slice(0, 32));
  assert.deepEqual(await restoreBackup(file), { imported: 33, restored: 0, skipped: 32 });
  assert.deepEqual(await listPosts(), rows);
  await fresh();
});

test('an interrupted restore keeps only complete batches and respects edits on retry', async (t) => {
  await fresh();
  for (let i = 0; i < 65; i++) await saveBookmark({ ...draft, url: draft.url + i }, 'capture', article);
  const original = await listPosts();
  const { file } = await snapshot();
  await fresh();

  // 最初の32件の確定後、次のまとまりの途中で停止する。
  failPendingWrite(t, 35, 'abort');
  await assert.rejects(restoreBackup(file), (error) => {
    assert.ok(error instanceof InterruptedRestore);
    assert.match(error.message, /32.*32/);
    assert.equal(error.imported, 32);
    assert.equal(error.restored, 32);
    return true;
  });
  const committed = original.slice(0, 32);
  assert.deepEqual(await listPosts(), committed);
  assert.deepEqual(await listPending(), committed);
  assert.equal((await listArticleIndexes()).size, 32);
  assert.equal((await articleSnapshot()).size, 32);
  assert.equal((await readArticleBodies([original[32].id]))[0], undefined);

  // 空き容量を確保する間に編集・削除した項目を再取り込みで戻さない。
  await updateMemo(committed[0].id, '再試行前の編集');
  await removePosts([committed[1].id]);
  assert.deepEqual(await restoreBackup(file), { imported: 33, restored: 33, skipped: 32 });
  const restored = await listPosts();
  assert.equal(restored.length, 64);
  assert.equal(restored[0].memo, '再試行前の編集');
  assert.equal(
    restored.some((post) => post.id === committed[1].id),
    false,
  );
  assert.equal((await listArticleIndexes()).size, 64);
  assert.equal(await unpack((await readArticleBodies([original[32].id]))[0]!), article.text);
  await fresh();
});

test('暗号化した日付メモの復元を再開し、追記・ピン・表示形式と保存した検索を保持する', async (t) => {
  await fresh();
  t.after(fresh);
  const preferences = createPreferenceStore(false);
  const shortcuts = createShortcutStore(false);
  // 32件の境界をまたぐ日付メモを作る。新しい端末に導入していない表示形式も含める。
  for (let i = 1; i <= 35; i++) {
    const day = new Date(Date.UTC(2026, 0, i)).toISOString().slice(0, 10);
    await appendJournal(day, '- [ ] 荷造り ' + i);
  }
  const original = await listPosts();
  const first = original[0];
  const last = original.at(-1)!;
  await setCardPin(first.id, true);
  await setCardPin(last.id, true);
  await preferences.setTag('旅', { icon: 'image', layout: 'custom-grid' });
  await preferences.setOrder(['旅', '予定']);
  await preferences.setSyncSearches(true);
  await shortcuts.change({ type: 'save', name: '準備', query: { text: '荷造り', journal: 'only' } });
  const password = '日付メモを別の端末へ移すための試験';
  const parts: Blob[] = [];
  await writeEncryptedBackup(
    password,
    async (part) => {
      parts.push(part);
    },
    undefined,
    undefined,
    { includeShortcuts: true },
  );
  await fresh();
  const file = await decryptBackup(new Blob(parts), password);
  assert.equal((await verifyBackup(file)).count, 35);
  assert.deepEqual(await listPending(), []);

  failPendingWrite(t, 34, 'quota');
  await assert.rejects(
    restoreBackup(file),
    (error) => error instanceof InterruptedRestore && error.imported === 32,
  );
  assert.deepEqual(await listPosts(), original.slice(0, 32));
  assert.deepEqual(await listCardPins(), []);
  assert.deepEqual((await shortcuts.load()).searches, []);
  assert.equal((await preferences.load()).tags.size, 0);
  const edited = await appendJournal(first.daily!.journal!, '- [x] 切符を購入');
  assert.equal(edited.id, first.id);

  assert.deepEqual(await restoreBackup(file), {
    imported: 3,
    restored: 0,
    skipped: 32,
    shortcuts: { cards: 2, searches: 1, pinned: 0 },
  });
  const after = [edited, ...original.slice(1)];
  assert.deepEqual(await listPosts(), after);
  assert.deepEqual(await listPending(), after);
  assert.deepEqual(await listCardPins(), [last.id, first.id]);
  const settings = await preferences.load();
  assert.deepEqual(settings.tags.get('旅'), { icon: 'image', layout: 'custom-grid' });
  assert.deepEqual(settings.order, ['旅', '予定']);
  assert.equal(settings.syncSearches, false);
  const saved = await shortcuts.load();
  assert.equal(saved.searches.length, 1);
  assert.equal(saved.searches[0].query.journal, 'only');
  assert.equal((await restoreBackup(file))?.skipped, 35);
  assert.deepEqual(await shortcuts.load(), saved);
  assert.deepEqual(await listCardPins(), [last.id, first.id]);
  assert.deepEqual(await listPending(), after);
});

test('offline restore, cloud transfer to a clean device, and a later deletion converge', async () => {
  await fresh();
  const page = await saveBookmark(draft, 'capture', article);
  await updateMemo(page.id, '移行元');
  const { file } = await snapshot();
  await fresh();
  await restoreBackup(file);
  let etag = 0,
    content: Record<string, unknown> | undefined;
  const name = page.id + '.json';
  const remote: Pick<Remote, 'get' | 'put'> = {
    async get(path) {
      if (path.endsWith('/'))
        return { statusCode: 200, body: etag ? { [name]: { ETag: String(etag) } } : {} };
      assert.equal(path, '/truefav/articles/' + name);
      return { statusCode: 200, body: content, revision: String(etag) };
    },
    async put(path, data, _, conditions) {
      assert.equal(path, '/truefav/articles/' + name);
      if (etag) assert.equal(conditions.ifMatch, String(etag));
      else assert.equal(conditions.ifNoneMatch, '*');
      content = JSON.parse(String(data));
      return { statusCode: 200, revision: String(++etag) };
    },
  };
  const sync = async () => syncArticles(remote, 'test', await listPosts(), () => {});
  const [parent] = await listPending();
  await sync();
  assert.equal(etag, 1);
  await fresh();
  await mergeRemote(parent);
  await sync();
  const indexes = await listArticleIndexes();
  const hits = await searchArticles(
    [page],
    indexes,
    '珈琲豆',
    readArticleBodies,
    new AbortController().signal,
  );
  assert.equal((await listPosts())[0].memo, '移行元');
  assert.ok(hits.has(page.id));
  await saveBookmark(draft, 'capture', null);
  await sync();
  assert.equal(etag, 2);
  await fresh();
  await restoreBackup(file);
  await sync();
  assert.equal((await listArticleIndexes()).size, 0);
  assert.equal((await readArticleBodies([page.id]))[0], undefined);
  assert.equal(etag, 2);
  await fresh();
});

test(
  'JSONL streams past the legacy 25-million-character limit across split UTF-8 sequences',
  { timeout: 60000 },
  async () => {
    await fresh();
    const long = { text: 'あ'.repeat(49996) + '🎨絵画', truncated: false };
    for (let i = 0; i < 501; i++) await saveBookmark({ ...draft, url: draft.url + i }, 'capture', long);
    const { file, stats } = await snapshot();
    assert.ok(file.size > 75_000_000);
    assert.equal(stats.articles, 501);
    await fresh();
    const counts: number[] = [];
    const result = await restoreBackup(
      file,
      () => true,
      (phase, n) => {
        if (phase === 'restore') counts.push(n);
      },
    );
    assert.deepEqual(result, { imported: 501, restored: 501, skipped: 0 });
    assert.ok(counts.length > 10);
    const posts = await listPosts();
    assert.equal((await listArticleIndexes()).size, 501);
    assert.equal(await unpack((await readArticleBodies([posts[500].id]))[0]!), long.text);
    await fresh();
  },
);
