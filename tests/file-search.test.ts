import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { createArticleSearch } from '../src/integrations/articles/search';
import { prepareArticle } from '../src/lib/article-search';
import { writeBackup } from '../src/lib/backup';
import type { FileCache } from '../src/lib/file-cache';
import { createFileSearch, searchableFile } from '../src/lib/file-search';
import { fileTerms } from '../src/lib/file-terms';
import { createLibraryQuery, filterPosts, searchText, type SearchCache } from '../src/lib/query';
import {
  clearFileCache,
  listPending,
  loadFileCache,
  removePosts,
  saveBookmark,
  setFileCache,
} from '../src/lib/repository';
import type { Bookmark, Favorite, Query } from '../src/lib/types';

function card(): Bookmark {
  return {
    kind: 'bookmark',
    id: crypto.randomUUID(),
    url: 'https://drive.google.com/file/d/' + crypto.randomUUID() + '/view',
    title: '旅の記録',
    text: '',
    tags: ['参考', 'drive.google.com'],
    updatedAt: '2026-01-01T00:00:00.000Z',
    savedAt: '2026-01-01T00:00:00.000Z',
  };
}

function data(text: string): FileCache {
  return { name: '議事録.pdf', size: 2560, sha256: 'b'.repeat(64), terms: fileTerms(text) };
}

type Options = Parameters<typeof createFileSearch>[0];
function library(read: Options['read']) {
  const cache: SearchCache = new WeakMap();
  const visible = createLibraryQuery(cache);
  let ready: () => void;
  const files = createFileSearch({ cache, read, renderGrid: () => ready() });
  async function search(
    posts: Favorite[],
    query: Query,
    enabled = true,
    indexes?: ReadonlyMap<string, unknown>,
  ) {
    if (files.waiting(posts, query, enabled, indexes))
      await new Promise<void>((resolve) => {
        ready = resolve;
      });
    assert.equal(files.waiting(posts, query, enabled, indexes), false);
    return visible(posts, query, undefined, indexes, files.matches);
  }
  return { cache, visible, files, search };
}

test('検索情報は選択した画面だけで使い、バックアップや同期・通常検索に混ぜない', async (t) => {
  const page = await saveBookmark({ url: card().url, title: '旅の記録', text: '' });
  t.after(() => removePosts([page.id]));
  await setFileCache(page, data('湖畔の青い小屋で ＣＡＦＥ 休憩'));
  const rows = [page];
  const read = t.mock.fn(loadFileCache);
  const { search, cache, files, visible } = library(read);
  const q: Query = { text: '旅 "cafe 休憩" -大雨', kind: 'files' };
  assert.deepEqual(await search(rows, q, false), []);
  assert.deepEqual(await search(rows, { ...q, journal: 'only' }), []);
  assert.deepEqual(await search(rows, {}), rows);
  assert.equal(read.mock.callCount(), 0);
  assert.deepEqual(await search(rows, q), rows);
  assert.deepEqual(await search(rows, { ...q, journal: 'only' }), []);
  assert.equal(files.matches.size, 0);
  assert.deepEqual(await search(rows, { text: '議事録 -小屋' }), []);
  assert.deepEqual(await search(rows, { text: '-小屋' }), []);
  assert.equal(read.mock.callCount(), 1);

  const privateData = /青い小屋|議事録|"terms"|b{64}/;
  assert.doesNotMatch(searchText(page, cache), privateData);
  assert.deepEqual(visible(rows, q), []);
  assert.deepEqual(filterPosts(rows, q), []);
  const pending = (await listPending()).find((p) => p.id === page.id);
  assert.ok(pending);
  assert.doesNotMatch(JSON.stringify(pending), privateData);
  const chunks: Blob[] = [];
  await writeBackup(async (chunk) => {
    chunks.push(chunk);
  });
  assert.doesNotMatch(await new Blob(chunks).text(), privateData);

  assert.deepEqual(await search(rows, q, false), []);
  assert.equal(files.matches.size, 0);
  assert.deepEqual(await search(rows, q), rows);
  assert.equal(read.mock.callCount(), 2);
  await clearFileCache(page);
  files.reset();
  assert.deepEqual(await search(rows, q), []);
});

test('個別のクラウドリンクがあるカードだけを対象に、名前とサイズだけでも探せる', async (t) => {
  const cloud = card();
  const legacy = {
    ...card(),
    url: 'https://files.truefav.invalid/' + crypto.randomUUID(),
    file: { name: '旧名.pdf', size: 2560, modified: 1 },
  };
  const linked = { ...legacy, fileCloudUrl: card().url };
  const folder = 'https://drive.google.com/drive/folders/abc';
  const excluded = [
    legacy,
    { ...legacy, fileCloudUrl: folder },
    { ...card(), url: folder },
    { ...card(), url: 'https://example.org/' },
    { ...card(), deletedAt: '2026-01-01T01:00:00Z' },
    { ...card(), trashedAt: '2026-01-01T01:00:00Z' },
  ];
  assert.ok(excluded.every((item) => !searchableFile(item)));
  const entry: FileCache = {
    name: '資料.pdf',
    size: 2560,
    get sha256(): string {
      throw new Error('ファイルの識別用ハッシュは検索に使わない');
    },
    get thumbnail(): Blob {
      throw new Error('表紙は検索に使わない');
    },
  };
  const read = t.mock.fn(async (page: Bookmark) => (page === linked ? entry : undefined));
  const { search, files } = library(read);
  const rows = [linked, cloud, ...excluded];
  assert.deepEqual(await search(rows, { text: '資料', tags: ['別タグ'] }), []);
  assert.deepEqual(await search(rows, { text: '資料', sourceSite: 'example.org' }), []);
  assert.equal(read.mock.callCount(), 0);
  assert.deepEqual(await search(rows, { text: '資料 2560' }), [linked]);
  assert.deepEqual(await search(rows, { text: '資料 kib' }), [linked]);
  assert.equal(read.mock.callCount(), 2);
  assert.equal(files.incomplete, false);
});

test('記事とファイルの一致を組み合わせても件数・並び順・タグ絞り込みが正しい', async () => {
  const page = card();
  const article = { ...card(), url: 'https://example.org/book', savedAt: '2026-02-01T00:00:00.000Z' };
  const posts = [page, article];
  const { search, visible, files } = library(async () => data('小屋の風景'));
  const q: Query = { text: '小屋', tags: ['参考'] };
  const articles = new Map([[article.id, { terms: new Set(['小屋']) }]]);
  const indexes = new Map([[article.id, true]]);
  assert.deepEqual(await search(posts, q), [page]);
  assert.deepEqual(visible(posts, q, articles, indexes, files.matches), [article, page]);
  assert.deepEqual(visible(posts, { ...q, sort: 'saved-asc' }, articles, indexes, files.matches), posts);
  assert.deepEqual(visible(posts, { ...q, kind: 'articles' }, articles, indexes, files.matches), [article]);
  assert.deepEqual(visible(posts, { ...q, kind: 'files' }, articles, indexes, files.matches), [page]);
});

test('旧カードの記事とファイルにまたがる検索は有効時だけ行い、通常の記事の余分な読み込みを避ける', async (t) => {
  const page = card();
  const normal = { ...card(), url: 'https://example.org/book' };
  const posts = [page, normal];
  const { search, visible, files, cache } = library(async () => data('小屋の風景'));
  const { index, body } = await prepareArticle(page.id, { text: '見学の記録', truncated: false });
  const indexes = new Map([
    [page.id, index],
    [normal.id, { ...index, id: normal.id }],
  ]);
  const state = { posts, indexes, bodyHits: new Map(), searched: '' };
  const read = t.mock.fn(async (ids: string[]) => ids.map(() => body));
  let ready!: () => void;
  const waiting = createArticleSearch({
    library: state,
    cache,
    read,
    renderGrid: () => ready(),
    onError: () => assert.fail('記事の検索に失敗'),
  });
  async function find(enabled: boolean, text = '旅 見学 小屋') {
    const q: Query = { text, kind: 'articles' };
    await search(posts, q, enabled, indexes);
    if (waiting(q, enabled))
      await new Promise<void>((resolve) => {
        ready = resolve;
      });
    return visible(posts, q, state.bodyHits, indexes, files.matches);
  }

  assert.deepEqual(await find(false), []);
  assert.equal(read.mock.callCount(), 0);
  assert.deepEqual(await find(true), [page]);
  assert.deepEqual(read.mock.calls[0].arguments[0], [page.id]);
  assert.deepEqual(await find(false), []);
  assert.equal(read.mock.callCount(), 1);
  assert.deepEqual(await find(true, '小屋 -見学'), []);
});

test('検索中に一覧が変わったら遅れて届いた情報を破棄し、同じIDと日時でも読み直す', async () => {
  const page = card();
  let began!: () => void;
  let finish!: () => void;
  const started = new Promise<void>((resolve) => {
    began = resolve;
  });
  const resume = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let calls = 0;
  const { files, search } = library(async () => {
    if (++calls === 1) {
      began();
      await resume;
      return data('以前の内容');
    }
    return data('現在の内容');
  });
  assert.ok(files.waiting([page], { text: '以前' }, true));
  await started;
  assert.equal(files.waiting([], { text: '以前' }, true), false);
  const next = [{ ...page }];
  const result = search(next, { text: '以前' });
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(calls, 1, '同時に読み込むのは1件のみ');
  finish();
  assert.deepEqual(await result, []);
  assert.deepEqual(await search(next, { text: '現在' }), next);
  assert.equal(calls, 2);
  assert.equal(files.matches.has(page), false);
  files.reset();
  assert.equal(files.matches.size, 0);
});

test('4MiBを超える分は次の検索で読み直し、1件の取得失敗で他の検索を止めない', async (t) => {
  const entry = data('索引'.repeat(50_000));
  const pages = Array.from({ length: 17 }, card);
  const broken = card();
  const posts = [broken, ...pages];
  const read = t.mock.fn(async (page: Bookmark) => {
    if (page === broken) throw new Error('読み込み失敗');
    return entry;
  });
  const { files, search } = library(read);
  assert.deepEqual(await search(posts, { text: '末尾' }), []);
  assert.equal(files.incomplete, true);
  assert.equal(read.mock.callCount(), 18);
  assert.equal((await search(posts, { text: '索引' })).length, 17);
  // 最大長のビット列と名前を合わせて15件分まで保持。残り2件と失敗した1件を再試行する。
  assert.equal(read.mock.callCount(), 21);
});
