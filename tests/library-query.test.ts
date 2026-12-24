import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { applyLocalEdits, type LocalEdits } from '../src/lib/library-edits';
import {
  subscribe,
  updateMemo,
  updateTags,
  saveBookmark,
  saveNote,
  removePosts,
} from '../src/lib/repository';
import { relatedItems } from '../src/lib/bookmark';
import { unorganized } from '../src/lib/domain-tags';
import { createLibraryQuery, filterPosts, summarizeTags } from '../src/lib/query';
import type { Bookmark, Post, Query } from '../src/lib/types';

const savedAt = '2026-01-20T12:00:00.000Z';
const page: Bookmark = {
  id: 'c',
  kind: 'bookmark',
  savedAt,
  updatedAt: savedAt,
  text: '公園の散歩',
  title: '午後の写真',
  url: 'https://example.org/walk',
  tags: ['example.org', '写真'],
  postedAt: '2025-01-15',
};
const other: Bookmark = {
  ...page,
  id: 'a',
  title: '河原',
  text: '夕方',
  url: 'https://example.org/river',
  tags: ['example.org'],
  postedAt: undefined,
};
const post: Post = {
  id: 'b',
  kind: 'post',
  savedAt: '2026-01-18T12:00:00.000Z',
  updatedAt: savedAt,
  text: '朝の散歩',
  url: 'https://x.com/photo/status/12345',
  tags: [],
  postedAt: null,
  author: { name: '撮影者', handle: 'photo' },
  media: [],
  links: [page.url],
  source: 'like',
};

test('一覧の表示順を再利用しても検索条件と記事の一致箇所は毎回反映する', () => {
  const items = [page, post, other];
  const search = createLibraryQuery(new WeakMap());
  const matches = new Map([[page.id, { terms: new Set(['灯台']) }]]);
  for (const sort of ['saved-desc', 'saved-asc', 'posted-desc', 'posted-asc'] as const) {
    const queries: Query[] = [
      {},
      { text: '散歩' },
      { text: '灯台' },
      { text: '-灯台' },
      { tags: ['写真'] },
      { kind: 'untagged' },
      { sourceSite: 'example.org' },
      { kind: 'links' },
      { text: '存在しない' },
      {},
    ];
    for (const query of queries) {
      const q = { ...query, sort };
      assert.deepEqual(search(items, q, matches), filterPosts(items, q, matches));
    }
  }
  assert.deepEqual(items, [page, post, other]);
  assert.deepEqual(search(items, { sort: 'saved-asc' }), [post, other, page]);
  assert.deepEqual(search(items, { text: '灯台', sort: 'saved-asc' }), []);
});

test('「今日のメモ」は日付やマイタグに依存せず、一覧と検索で同じ条件を使う', () => {
  const note: Bookmark = {
    ...page,
    id: 'a',
    url: 'https://notes.truefav.invalid/' + crypto.randomUUID(),
    memo: '窓際の散歩',
    tags: ['今日のメモ'],
    daily: { later: true },
  };
  const journal = {
    ...note,
    id: 'b',
    url: 'https://notes.truefav.invalid/' + crypto.randomUUID(),
    daily: { journal: '2024-02-29' },
    tags: [],
  };
  const tagged = {
    ...journal,
    id: 'c',
    url: 'https://notes.truefav.invalid/' + crypto.randomUUID(),
    daily: { journal: '2025-01-01' },
    tags: ['今日のメモ'],
  };
  const posts = [tagged, journal, note];
  const search = createLibraryQuery(new WeakMap());
  assert.deepEqual(search(posts, {}), [note]);
  assert.deepEqual(search(posts, { text: '窓際' }), [note]);
  assert.deepEqual(search(posts, { journal: 'include' }), [note, journal, tagged]);
  assert.deepEqual(search(posts, { journal: 'only', text: '窓際' }), [journal, tagged]);
  assert.deepEqual(search(posts, { journal: 'only', untagged: true }), [journal]);
  assert.deepEqual(search(posts, { journal: 'only', tags: ['今日のメモ'] }), [tagged]);
  assert.deepEqual(search(posts, { journal: 'include', tags: ['今日のメモ'] }), [note, tagged]);
  assert.deepEqual(search(posts, { journal: 'exclude', text: '窓際' }), [note]);
  assert.deepEqual(search(posts, {}), [note]);
  assert.deepEqual(filterPosts([{ ...journal, trashedAt: savedAt }], { journal: 'only' }), []);
});

test('日誌を除いた通常一覧の表示順を再利用し、含めるときは日誌も並べ直す', () => {
  let reads = 0;
  const cards = [page, other, { ...page, id: 'd', daily: { journal: '2026-01-20' } }].map((card) => ({
    ...card,
    get savedAt() {
      reads++;
      return savedAt;
    },
  }));
  const search = createLibraryQuery(new WeakMap());
  assert.equal(search(cards, {}).length, 2);
  assert.ok(reads > 0);
  reads = 0;
  assert.equal(search(cards, { text: '-雨' }).length, 2);
  assert.equal(reads, 0);
  assert.equal(search(cards, { journal: 'include' }).length, 3);
  assert.ok(reads > 0);
});

test('一部だけの検索結果や編集前のデータは次の全件表示に持ち越さない', () => {
  const items = [page, other, post];
  const search = createLibraryQuery(new WeakMap());
  assert.deepEqual(search(items, { text: '河原' }), [other]);
  assert.deepEqual(search(items, {}), [other, page, post]);
  const edited = { ...page, text: '朝ごはん', savedAt: '2026-01-01T00:00:00.000Z' };
  const changed = [edited, other, { ...post, trashedAt: savedAt }];
  assert.deepEqual(search(changed, { text: '散歩' }), []);
  assert.deepEqual(search(changed, {}), [other, edited]);
  assert.deepEqual(search(changed, { text: '朝ごはん' }), [edited]);
});

test('1回で集計した未整理件数は、保存元の別名やゴミ箱が混じっても絞り込みと同じになる', () => {
  const items = [
    page,
    other,
    post,
    { ...post, id: 'd', tags: ['twitter.com'] },
    { ...other, id: 'e', tags: ['nicovideo.jp'], url: 'https://nico.ms/im12' },
    { ...other, id: 'f', trashedAt: savedAt },
    { ...post, id: 'g', deletedAt: savedAt },
  ];
  const live = items.filter((item) => !item.trashedAt && !item.deletedAt);
  const summary = summarizeTags(items);
  assert.equal(summary.untagged, live.filter(unorganized).length);
  assert.equal(summary.untagged, filterPosts(items, { kind: 'untagged' }).length);
  assert.equal(summary.groups.sites.find((row) => row.tag === 'x.com')?.count, 1);
});

test('クエリなし、空のクエリ、追跡情報付きの同じリンクを1組として扱う', () => {
  for (const tail of ['', '?', '?utm_source=example']) {
    const item = { ...post, links: [page.url + tail, page.url] };
    const links = relatedItems([item, page, other]);
    assert.deepEqual(links.get(page.id), [item]);
    assert.deepEqual(links.get(item.id), [page]);
    assert.equal(links.has(other.id), false);
  }
});

test('更新日時やIDの異なる変更、削除済み・見つからないカードがあれば部分反映を中止する', () => {
  const updated = { ...page, tags: ['保存済み'], updatedAt: '2026-01-21T00:00:00.000Z' };
  const changes = new Map([[page.id, { previous: page.updatedAt, item: updated }]]);
  const items = [page, other];
  const result = applyLocalEdits(items, changes);
  assert.deepEqual(result, [updated, other]);
  assert.equal(result![1], other);
  assert.equal(items[0], page);
  for (const item of [
    { ...page, updatedAt: '2026-01-20T12:01:00.000Z' },
    { ...page, trashedAt: savedAt },
    { ...page, deletedAt: savedAt },
    other,
  ]) {
    assert.equal(applyLocalEdits([item], changes), undefined);
  }
  assert.equal(applyLocalEdits(items, new Map([[page.id, { previous: savedAt, item: other }]])), undefined);
  changes.set('missing', { previous: savedAt, item: updated });
  assert.equal(applyLocalEdits(items, changes), undefined);
});

test('新規メモの確定を保存画面だけに通知し、重複や版のずれがあれば一覧を読み直す', async (t) => {
  const notifications: (LocalEdits | undefined)[] = [];
  const unsubscribe = subscribe((changes) => notifications.push(changes));
  t.after(unsubscribe);
  const note = await saveNote({ memo: '試験メモ' });
  t.after(() => removePosts([note.id]));
  const before = [page, { ...other, id: 'zzzz' }];
  const inserted = applyLocalEdits(before, notifications[0]!)!;
  assert.deepEqual(inserted, [before[0], note, before[1]]);
  assert.equal(before.length, 2);
  assert.deepEqual(applyLocalEdits([], notifications[0]!), [note]);
  assert.equal(applyLocalEdits(inserted, notifications[0]!), undefined);
  const edited = await saveNote({ memo: '追記' }, note);
  assert.equal(notifications.length, 2);
  const updated = applyLocalEdits(inserted, notifications[1]!)!;
  assert.deepEqual(updated[1], edited);
  assert.equal(applyLocalEdits(updated, notifications[1]!), undefined);
  assert.equal(applyLocalEdits(before, notifications[1]!), undefined);
});

test('タグとメモは保存後の版を一度だけ通知し、別の変更や対象不足なら読み直す', async (t) => {
  const saved = await saveBookmark({ url: 'https://example.org/local-edits', title: '試験', text: '概要' });
  const notifications: (LocalEdits | undefined)[] = [];
  const unsubscribe = subscribe((changes) => notifications.push(changes));
  t.after(async () => {
    unsubscribe();
    await removePosts([saved.id]);
  });
  await updateTags([saved.id, saved.id], ['本']);
  assert.equal(notifications.length, 1);
  const tagged = applyLocalEdits([saved], notifications[0]!)!;
  assert.deepEqual(tagged[0].tags, ['本']);
  await updateMemo(saved.id, '読みたい');
  assert.equal(notifications.length, 2);
  const annotated = applyLocalEdits(tagged, notifications[1]!)!;
  assert.equal(annotated[0].memo, '読みたい');
  assert.equal(applyLocalEdits([saved], notifications[1]!), undefined);
  await updateTags([saved.id, 'not-found'], ['再確認']);
  assert.equal(notifications.length, 3);
  assert.equal(notifications[2], undefined);
});
