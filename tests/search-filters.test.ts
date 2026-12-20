import assert from 'node:assert/strict';
import test from 'node:test';
import { authorFilter } from '../src/lib/author-filter';
import { createLibraryQuery, filterPosts } from '../src/lib/query';
import type { Bookmark, Query } from '../src/lib/types';

function page(id: string, channel: string, tags: string[] = ['youtube.com']): Bookmark {
  return {
    kind: 'bookmark',
    id,
    title: '湖の朝',
    text: '',
    url: 'https://www.youtube.com/watch?v=abcdefghij' + id,
    tags,
    youtubeChannel: 'https://www.youtube.com/@' + channel,
    authorOverride: '空の人',
    savedAt: '2026-01-0' + id + 'T00:00:00.000Z',
    updatedAt: '2026-01-09T00:00:00.000Z',
  };
}

test('保存元・種類・未整理・投稿者を重ねても、条件を外すたび元の母集団から絞り直す', () => {
  const first = page('1', 'ao');
  const tagged = page('2', 'ao', ['youtube.com', '旅行']);
  const other = page('3', 'sora');
  const article = {
    ...page('4', 'ao', ['example.org']),
    youtubeChannel: undefined,
    url: 'https://example.org/lake',
  };
  const trashed = { ...page('5', 'ao'), trashedAt: first.savedAt };
  const cards = [other, tagged, article, first, trashed];
  const search = createLibraryQuery(new WeakMap());
  const ids = (q: Query) => search(cards, q).map((c) => c.id);
  const author = authorFilter(first);
  assert.ok(author);
  const q: Query = {
    kind: 'video',
    untagged: true,
    sourceSite: 'youtube.com',
    text: '湖 -夜',
    sort: 'saved-asc',
  };
  assert.deepEqual(ids({ ...q, author }), ['1']);
  assert.deepEqual(ids(q), ['1', '3']);
  assert.deepEqual(ids({ ...q, author, untagged: false }), ['1', '2']);
  assert.deepEqual(ids({ ...q, sourceSite: 'example.org' }), []);
  assert.deepEqual(ids({ ...q, author, tags: ['旅行'], untagged: false }), ['2']);
  assert.deepEqual(ids({}), ['4', '3', '2', '1']);
  assert.deepEqual(ids({ ...q, author }), ['1']);
});

test('従来の未整理指定も有効で、保存元の自動タグだけなら記事本文の検索にも含める', () => {
  const article = {
    ...page('1', 'ao', ['example.org']),
    youtubeChannel: undefined,
    url: 'https://example.org/1',
  };
  const cards = [article, { ...article, id: '2', tags: ['example.org', '旅行'] }, page('3', 'sora')];
  const matches = new Map(cards.map(({ id }) => [id, { terms: new Set(['窓際']) }]));
  const legacy = filterPosts(cards, { kind: 'untagged' });
  assert.deepEqual(
    legacy.map((c) => c.id),
    ['3', '1'],
  );
  assert.deepEqual(filterPosts(cards, { untagged: true }), legacy);
  const q: Query = { text: '窓際', sourceSite: 'example.org', untagged: true, kind: 'articles' };
  assert.deepEqual(filterPosts(cards, q, matches, matches), [article]);
  assert.deepEqual(filterPosts(cards, { ...q, kind: 'files' }, matches, matches), []);
});
