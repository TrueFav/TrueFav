import assert from 'node:assert/strict';
import test from 'node:test';
import { createArticleSearch } from '../src/integrations/articles/search';
import { prepareArticle, type ArticleIndex } from '../src/lib/article-search';
import { orderLibraryRows, type ArticleMatch, type SearchCache } from '../src/lib/query';
import { QUERY_KINDS, type Bookmark, type Favorite } from '../src/lib/types';
import { describeSearch, kindFilters, librarySorts } from '../src/ui/library-options';
import { createLibraryResults } from '../src/ui/library-results';

const savedAt = '2026-01-20T12:00:00.000Z';
const page: Bookmark = {
  kind: 'bookmark',
  id: 'a',
  savedAt,
  updatedAt: savedAt,
  url: 'https://example.org/garden',
  title: '庭園ガイド',
  text: '開園日',
  tags: ['京都'],
};
function snapshot() {
  return {
    posts: [page] as Favorite[],
    indexes: new Map<string, ArticleIndex>(),
    bodyHits: new Map<string, ArticleMatch>(),
    searched: '',
  };
}

test('索引を必要なときだけ読み、同期前に要求した古い索引を破棄する', async () => {
  const library = snapshot();
  const stale = await prepareArticle(page.id, { text: '前の本文', truncated: false });
  const requests: ((rows: Map<string, ArticleIndex>) => void)[] = [];
  let renders = 0;
  const source = createLibraryResults({
    library,
    articles: createArticleSearch,
    loadIndexes: () => new Promise((resolve) => requests.push(resolve)),
    read: async () => assert.fail('本文を要求しない'),
    renderGrid: () => renders++,
    onError: () => assert.fail('索引の読込に失敗'),
  });
  assert.equal(source.run({}).waiting, false);
  assert.equal(source.run({ text: '庭園' }, { skipArticles: true }).waiting, false);
  assert.equal(source.run({ kind: 'video', text: '庭園' }).waiting, false);
  assert.equal(source.run({ text: '庭園', journal: 'only' }).waiting, false);
  assert.equal(requests.length, 0);
  assert.equal(source.run({ kind: 'articles' }).waiting, true);
  const partial = source.run({ text: '庭園' });
  assert.equal(partial.waiting, true);
  assert.deepEqual(partial.matches(), [page]);
  assert.equal(requests.length, 1);
  source.replace([{ ...page, title: '新しい版' }]);
  assert.equal(source.run({ kind: 'articles' }).waiting, true);
  requests[0](new Map([[page.id, stale.index]]));
  await Promise.resolve();
  assert.equal(renders, 0);
  assert.equal(library.indexes.size, 0);
  requests[1](new Map());
  await Promise.resolve();
  assert.equal(renders, 1);
  assert.deepEqual(source.run({ kind: 'articles' }).matches(), []);
});

test('索引の取得失敗では再描画のループを防ぎ、次の検索で読み直す', async () => {
  let attempts = 0;
  let errors = 0;
  const source = createLibraryResults({
    library: snapshot(),
    loadIndexes: async () => {
      if (++attempts === 1) throw new Error('read failed');
      return new Map();
    },
    read: async () => [],
    renderGrid: () => {},
    onError: () => errors++,
  });
  const query = { kind: 'articles' } as const;
  assert.ok(source.run(query).waiting);
  await Promise.resolve();
  assert.equal(errors, 1);
  assert.equal(source.run({ ...query }).waiting, false);
  assert.equal(attempts, 1);
  source.run({});
  assert.ok(source.run(query).waiting);
  await Promise.resolve();
  assert.equal(source.run(query).waiting, false);
  assert.equal(attempts, 2);
});

test('カードと本文をまたぐ検索は追加の語も同じ条件で照合し、検索中は前の一致を表示しない', async () => {
  const library = snapshot();
  const { index, body } = await prepareArticle(page.id, { text: '青い風車と川', truncated: false });
  library.indexes.set(page.id, index);
  const cache: SearchCache = new WeakMap();
  cache.extraTerms = (card) => card.tags;
  let redraw!: () => void;
  const source = createLibraryResults({
    library,
    cache,
    articles: createArticleSearch,
    read: async (ids) => ids.map(() => body),
    renderGrid: () => redraw(),
    onError: () => assert.fail('本文検索に失敗'),
  });
  const query = { text: '京都 "青い風車" -大阪' };
  await new Promise<void>((resolve) => {
    redraw = resolve;
    assert.equal(source.run(query).waiting, true);
  });
  assert.deepEqual(source.run(query).matches(), [page]);
  assert.match(library.bodyHits.get(page.id)?.excerpt ?? '', /青い風車/);
  assert.equal(source.run({ ...query, journal: 'only' }).waiting, false);
  assert.equal(library.bodyHits.size, 0);
  const next = source.run({ text: '青い風車 -川' });
  assert.equal(next.waiting, true);
  assert.deepEqual(next.matches(), []);
  source.replace([page]);
  assert.equal(library.bodyHits.size, 0);
  assert.equal(library.searched, '');
});

test('本文検索のない版ではカードだけを照合し、ファイルの一致は渡した検索にだけ使う', () => {
  const source = createLibraryResults({
    library: snapshot(),
    loadIndexes: async () => assert.fail('索引の読込は不要'),
    read: async () => assert.fail('本文の読込は不要'),
    renderGrid: () => assert.fail('再描画は不要'),
    onError: () => assert.fail('読込は不要'),
  });
  const query = { text: '庭園 橋' };
  const files = new Map([[page, new Set(['橋'])]]);
  const result = source.run(query, { includeFiles: true });
  assert.equal(result.waiting, false);
  assert.deepEqual(result.matches(files), [page]);
  assert.deepEqual(source.run(query).matches(), []);
  assert.deepEqual(source.run({ text: '京都' }).matches(), []);
});

test('表示中のカードだけをピン順に並べ、保存検索には選択肢と同じ名前を表示する', () => {
  const rows = [page, { ...page, id: 'b' }, { ...page, id: 'c' }, { ...page, id: 'd' }];
  const pins = new Set(['d', 'absent', 'b']);
  assert.deepEqual(
    orderLibraryRows(rows, pins).map(({ id }) => id),
    ['d', 'b', 'a', 'c'],
  );
  assert.deepEqual(
    orderLibraryRows(rows, pins, true).map(({ id }) => id),
    ['d', 'b'],
  );
  assert.deepEqual(orderLibraryRows(rows, new Set(), true), []);
  assert.deepEqual(
    rows.map(({ id }) => id),
    ['a', 'b', 'c', 'd'],
  );
  assert.deepEqual(
    kindFilters().map(({ kind }) => kind),
    QUERY_KINDS.filter((kind) => kind !== 'untagged'),
  );
  for (const { kind, label } of kindFilters()) {
    for (const [sort, name] of librarySorts()) {
      assert.deepEqual(describeSearch({ kind, sort }), kind === 'all' ? [name] : [label, name]);
    }
  }
});
