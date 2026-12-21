import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { bookmarkId, createBookmark } from '../src/lib/bookmark';
import { commitWrites, request } from '../src/lib/indexed-db';
import {
  commitMcpRequest,
  commitReview,
  getMeta,
  handoffTransaction,
  listPending,
  listPosts,
  listRecords,
  markSynced,
  mergeRemote,
  removePosts,
  restoreBatch,
  saveBookmark,
  saveNote,
  savePost,
  setMeta,
  updateMemo,
  updateTrash,
} from '../src/lib/repository';
import { findSavedLink, SavedLinkError, savedLinkKey } from '../src/lib/saved-link';
import { savedLinkPrefix } from '../src/lib/saved-link-index';
import { normalizeCapture } from '../src/lib/validation';

const draft = (url: string) => ({
  url,
  title: '最初のタイトル',
  text: '',
  memo: '手元のメモ',
  tags: ['残す'],
});
const tweet = (id: string) => normalizeCapture({ id, author: { handle: 'now' }, source: 'like' });
const duplicate =
  (id: string, trashed = false) =>
  (e: unknown) =>
    e instanceof SavedLinkError && e.id === id && e.trashed === trashed;
const root = 'https://saved-link.example/';

test('追跡用の指定だけを除き、リンク先や閲覧位置を変える指定は区別する', () => {
  const url = root + 'a?name=b%20c&n=2#x';
  assert.notEqual(savedLinkKey(root + 'a?utm_source=news&?id=2'), root + 'a?id=2');
  assert.equal(savedLinkKey(root + 'a?utm_source=news&name=b%20c&n=2&fbclid=123#x'), url);
  for (const other of [
    'a?name=b%20c&n=2#y',
    'a?name=b%20c&n=2&n=3#x',
    'a?n=2&name=b%20c#x',
    'a?name=b%20c&n=2&ref=abc#x',
    'a?name=b%20c&n=2&utm_unknown=v#x',
  ])
    assert.notEqual(savedLinkKey(root + other), url);
  const watch = 'https://www.youtube.com/watch?v=different01';
  for (const other of [
    watch + '&v=another0001',
    watch + '&t=75',
    watch + '&list=one',
    watch + '#comment',
    'https://youtu.be/different01?start=6',
    'https://youtu.be.invalid/different01',
  ])
    assert.notEqual(savedLinkKey(other), watch);
  const post = 'https://x.com/name/status/123';
  for (const other of [
    post + '/photo/2',
    post + '0',
    post + '#quote',
    post.replace('x.com', 'x.com.invalid'),
  ])
    assert.notEqual(savedLinkKey(post), savedLinkKey(other));
  assert.equal(savedLinkKey('https://user:pass@x.com/a/status/1'), '');
  assert.equal(savedLinkKey('about:blank'), '');
});

test('手動で登録した旧ドメインのXを自動取得・確認で複製せず、ゴミ箱の復元を案内する', async (t) => {
  const post = tweet('720000000000001');
  const manual = await saveBookmark(
    draft('https://mobile.twitter.com/old/status/' + post.id + '?s=20&t=link'),
    'new',
  );
  t.after(() => removePosts([manual.id, post.id]));
  await markSynced(manual.id, manual.updatedAt);
  for (const preview of [true, false]) await assert.rejects(savePost(post, preview), duplicate(manual.id));
  assert.deepEqual(
    (await listPosts()).find((p) => p.id === manual.id),
    manual,
  );
  assert.equal(
    (await listPending()).some((p) => p.id === manual.id || p.id === post.id),
    false,
  );
  assert.equal(findSavedLink([manual], post.url), manual);
  await updateTrash([manual], 'move');
  await assert.rejects(savePost(post), duplicate(manual.id, true));
  const old = (await listRecords()).find((p) => p.id === manual.id)!;
  assert.equal(findSavedLink([old], post.url), undefined);
  assert.equal(findSavedLink([old], post.url, true), old);
  await updateTrash([old], 'purge');
  assert.equal((await savePost(post)).id, post.id);
});

test('Xの自動取得後は手動URLを弾き、本文中の別リンクは保存できる', async (t) => {
  const post = await savePost({ ...tweet('720000000000002'), links: [root + 'article'] });
  t.after(() => removePosts([post.id]));
  await updateMemo(post.id, '書きかけ');
  for (const mode of ['new', 'capture'] as const)
    await assert.rejects(
      saveBookmark(draft('https://x.com/i/web/status/' + post.id), mode),
      duplicate(post.id),
    );
  const article = await saveBookmark(draft(post.links[0]), 'new');
  t.after(() => removePosts([article.id]));
  assert.equal(findSavedLink([post], article.url), undefined);
  const next = await savePost({ ...post, source: 'bookmark' });
  assert.equal(next.memo, '書きかけ');
});

test('短縮・通常・Shortsのどれを先に保存しても元URL・ID・入力を保護する', async (t) => {
  const urls = (id: string) => [
    'https://youtu.be/' + id + '?si=test',
    'https://www.youtube.com/watch?v=' + id,
    'https://www.youtube.com/shorts/' + id,
  ];
  for (const i of [0, 1, 2]) {
    const forms = urls('savealias0' + i);
    const one = await saveBookmark(draft(forms[i]), 'new');
    t.after(() => removePosts([one.id]));
    assert.equal(one.id, await bookmarkId(forms[i]));
    for (const url of forms)
      await assert.rejects(saveBookmark({ ...draft(url), memo: '上書き不可' }, 'new'), duplicate(one.id));
    assert.deepEqual(
      (await listPosts()).find((p) => p.id === one.id),
      one,
    );
  }
});

test('確認中に別タブで追加されたカードを上書きせず、同時保存も1件にする', async (t) => {
  const url = root + 'simultaneous';
  const preview = await saveBookmark(draft(url), 'capture', undefined, undefined, undefined, true);
  const results = await Promise.allSettled(
    ['?gclid=g', '?utm_campaign=b'].map((q) => saveBookmark(draft(url + q), 'new')),
  );
  const saved = results.find((result) => result.status === 'fulfilled')!;
  t.after(() => removePosts([saved.value.id]));
  assert.ok(duplicate(saved.value.id)(results.find((result) => result.status === 'rejected')?.reason));
  await assert.rejects(commitReview(preview, {}), duplicate(saved.value.id));
  const post = tweet('720000000000003');
  const capture = await savePost(post, true);
  const manual = await saveBookmark(draft(post.url));
  t.after(() => removePosts([manual.id, post.id]));
  await assert.rejects(commitReview(capture, {}), duplicate(manual.id));
});

test('旧データ・同期・バックアップの別表記を残し、次の追加から重複を防ぐ', async (t) => {
  const url = root + 'legacy';
  const one = await createBookmark(draft(url + '?utm_medium=old'));
  const two = await createBookmark(draft(url + '?utm_source=sync'));
  const three = await createBookmark(draft(url + '?fbclid=restore'));
  const tx = await handoffTransaction('readwrite');
  await commitWrites(tx, () => {
    tx.objectStore('meta').delete(IDBKeyRange.bound(savedLinkPrefix, savedLinkPrefix + '\uffff'));
    tx.objectStore('posts').add(one);
  });
  t.after(() => removePosts([one.id, two.id, three.id]));
  await assert.rejects(saveBookmark(draft(url), 'new'), duplicate(one.id));
  assert.equal(await mergeRemote(two), true);
  assert.equal((await restoreBatch([{ post: three }])).imported, 1);
  assert.equal(findSavedLink([one, two, three], three.url), three);
  for (const card of [one, two]) {
    await removePosts([card.id]);
    await assert.rejects(saveBookmark(draft(url), 'new'), SavedLinkError);
  }
  await removePosts([three.id]);
  const meta = (await handoffTransaction('readonly')).objectStore('meta');
  const keys = await request(meta.getAllKeys(IDBKeyRange.bound(savedLinkPrefix, savedLinkPrefix + '\uffff')));
  assert.ok(!keys.some((key) => [one, two, three].some((card) => String(key).includes(card.id))));
});

test('索引の候補と実URLが違う場合は別に保存し、通常の追加で一覧を読み直さない', async (t) => {
  const url = root + 'candidate';
  const one = await saveBookmark(draft(url + '?utm_source=first'), 'new');
  const other = await saveBookmark(draft(root + 'unrelated'), 'new');
  t.after(() => removePosts([one.id, other.id]));
  const tx = await handoffTransaction('readwrite');
  const meta = tx.objectStore('meta');
  await commitWrites(tx, async () => {
    const keys = await request(
      meta.getAllKeys(IDBKeyRange.bound(savedLinkPrefix, savedLinkPrefix + '\uffff')),
    );
    const hit = String(keys.find((key) => String(key).endsWith(one.id)));
    assert.ok(hit.startsWith(savedLinkPrefix));
    const stale = hit.slice(0, -one.id.length) + other.id;
    meta.put(true, stale);
    t.after(async () => {
      const cleanup = await handoffTransaction('readwrite');
      await commitWrites(cleanup, () => {
        cleanup.objectStore('meta').delete(stale);
      });
    });
  });
  await removePosts([one.id]);
  const getAll = IDBObjectStore.prototype.getAll;
  t.mock.method(
    IDBObjectStore.prototype,
    'getAll',
    function (this: IDBObjectStore, ...args: Parameters<typeof getAll>) {
      assert.notEqual(this.name, 'posts');
      return getAll.apply(this, args);
    },
  );
  const saved = await saveBookmark(draft(url), 'new');
  t.after(() => removePosts([saved.id]));
  await assert.rejects(saveBookmark(draft(url + '?fbclid=x'), 'new'), duplicate(saved.id));
});

test('AIの重複したURL追加依頼は競合にし、独立メモは同文でも別々に保存する', async (t) => {
  const url = root + 'mcp';
  const stored = await saveBookmark(draft(url), 'new');
  const notes = await Promise.all([saveNote({ memo: '同じ' }), saveNote({ memo: '同じ' })]);
  t.after(() => removePosts([stored.id, ...notes.map((note) => note.id)]));
  assert.notEqual(notes[0].id, notes[1].id);
  const key = crypto.randomUUID();
  const config = 'truefav-mcp-export';
  const before = await getMeta(config);
  t.after(() => setMeta(config, before));
  await setMeta(config, { state: {}, inbox: { key, allowed: ['bookmark'], done: [] } });
  const change = {
    op: 'bookmark' as const,
    requestId: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    url: url + '?gclid=1',
  };
  assert.equal(await commitMcpRequest(key, change, 'approve'), 'conflict');
  assert.equal(await commitMcpRequest(key, change, 'dismiss'), 'dismissed');
});
