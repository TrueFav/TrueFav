// UIの描画やディスク読み込みを除き、一覧で使う検索・集計・記事本文の照合を計測する。
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { createLibraryQuery, summarizeTags } from '../src/lib/query.ts';
import { relatedItems } from '../src/lib/bookmark.ts';
import { prepareArticle, searchArticles } from '../src/lib/article-search.ts';
import { sampleCounts, sampleRecord } from './sample-library.mjs';

function time(fn) {
  const start = performance.now();
  const count = fn();
  return { ms: Math.round((performance.now() - start) * 10) / 10, count };
}

// 10件に1件の記事だけに検索語を含める。2種類の本文を使い回し、索引でどこまで読み込みを絞れるかを測る。
async function measureArticles(pages, cache) {
  const sample = '丘から港を見下ろす小さな宿。'.repeat(30);
  const keyword = '灯台巡り';
  const regular = await prepareArticle('a', { text: sample, truncated: false });
  const match = await prepareArticle('b', { text: sample + keyword, truncated: false });
  const indexes = new Map();
  const bodies = new Map();
  for (const [i, page] of pages.entries()) {
    const item = i % 10 === 0 ? match : regular;
    indexes.set(page.id, { ...item.index, id: page.id });
    bodies.set(page.id, item.body);
  }

  let readCount = 0;
  const start = performance.now();
  const hits = await searchArticles(
    pages,
    indexes,
    keyword,
    async (ids) => {
      readCount += ids.length;
      return ids.map((id) => bodies.get(id));
    },
    new AbortController().signal,
    cache,
  );
  const ms = Math.round(performance.now() - start);
  assert.equal(hits.size, pages.length / 10);
  assert.ok(readCount < pages.length);
  return { indexed: pages.length, readCount, hits: hits.size, ms };
}

for (const n of sampleCounts) {
  const items = Array.from({ length: n }, (_, i) => sampleRecord(i));
  items.sort((a, b) => (a.id < b.id ? -1 : 1));
  const cache = new WeakMap();
  const search = createLibraryQuery(cache);
  const run = (text) => time(() => search(items, { text, sort: 'saved-desc' }).length);
  const order = run('');
  const initial = run('sample');
  const repeated = [
    'music',
    'technology',
    'read later',
    'お気に入り',
    'sample -missing',
    'sample music',
    '記事',
    'not-found',
    'お気に入り',
  ].map(run);
  const tags = time(() => summarizeTags(items).groups.tags.length);
  const links = time(() => relatedItems(items).size);
  const searchMedian = repeated.map((a) => a.ms).sort((a, b) => a - b)[4];
  const hits = repeated.map((a) => a.count);
  assert.equal(order.count, n);
  assert.equal(initial.count, n);
  assert.deepEqual(hits, [n, n, n * 0.9, n / 10, n, n, n, 0, n / 10]);
  assert.equal(tags.count, 80);
  assert.equal(links.count, n);
  const articles = await measureArticles(
    items.filter((item) => item.kind === 'bookmark'),
    cache,
  );
  console.log(
    JSON.stringify({ n, order: order.ms, cold: initial.ms, searchMedian, hits, tags, links, articles }),
  );
}
