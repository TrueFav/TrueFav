import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import 'fake-indexeddb/auto';
import { Window } from 'happy-dom';
import { searchArticles } from '../src/lib/article-search';
import { fetchPageDetails } from '../src/lib/page-details';
import {
  articleSnapshot,
  listArticleIndexes,
  listPosts,
  readArticleBodies,
  removePosts,
  saveBookmark,
  updatePageDetails,
} from '../src/lib/repository';

const page = 'https://news.example.org/manual-page-details';
const headers = { 'Content-Type': 'text/html; charset=UTF-8' };
const signal = new AbortController().signal;

function fixture(t: TestContext) {
  const win = new Window({ url: 'https://localhost/' });
  const old = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: win.document });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'document', old);
    else Reflect.deleteProperty(globalThis, 'document');
    return win.happyDOM.close();
  });
}

test('手動の取得は公開HTTPSへ1回だけ。画像URLは解決し、本文は非表示部分やメニューを除く', async (t) => {
  fixture(t);
  const html =
    '<head><title>元のタイトル</title><meta property="og:title" content="新しい見出し">' +
    '<meta name="description" content="短い概要"><meta property="og:image" content="/photo.jpg"></head>' +
    '<body><article>最初の段落<aside>広告</aside><p style="display:none">非表示</p>' +
    '<p>次の段落</p><script>throw Error()</script></article></body>';
  const request = t.mock.method(globalThis, 'fetch', async () => new Response(html, { headers }));
  for (const url of [
    'http://example.org/',
    'https://localhost/',
    page + '?token=value',
    'https://127.0.0.1/',
  ])
    assert.equal(await fetchPageDetails(url, signal), undefined);
  assert.equal(await fetchPageDetails(page, AbortSignal.abort()), undefined);
  assert.equal(request.mock.callCount(), 0);
  assert.deepEqual(await fetchPageDetails(page + '#fragment', signal), {
    title: '新しい見出し',
    text: '短い概要',
    pageImage: 'https://news.example.org/photo.jpg',
    article: { text: '最初の段落 次の段落', truncated: false },
  });
  assert.equal(request.mock.callCount(), 1);
  const [url, options] = request.mock.calls[0].arguments;
  assert.equal(url, page);
  assert.equal(options?.credentials, 'omit');
  assert.equal(options?.mode, 'cors');
  assert.equal(options?.referrerPolicy, 'no-referrer');
  assert.equal(options?.redirect, 'error');
  assert.equal(options?.cache, 'no-store');
});

test('サイズ超過・HTML以外・エラー応答では、途中まで取得した候補も返さない', async (t) => {
  fixture(t);
  const html = '<article>記事</article>';
  const responses = [
    new Response(html + ' '.repeat(2 * 1024 * 1024), { headers }),
    new Response(html),
    new Response(html, { status: 403, headers }),
  ];
  t.mock.method(globalThis, 'fetch', async () => responses.shift()!);
  for (let i = 0; i < 3; i++) assert.equal(await fetchPageDetails(page, signal), undefined);
});

test('選択した項目だけを保存し、検索索引と独立した本文版を更新する。古いプレビューは拒否する', async (t) => {
  const card = await saveBookmark(
    { url: page, title: '手入力', text: '元の概要', memo: '自分の記録', tags: ['旅先'] },
    'new',
  );
  t.after(() => removePosts([card.id]));
  const selected = {
    pageImage: 'https://news.example.org/photo.jpg',
    article: { text: '新着記事の固有語', truncated: false },
  };
  assert.equal(await updatePageDetails(card, undefined, selected), true);
  const readCard = async () => (await listPosts()).find((row) => row.id === card.id);
  const latest = await readCard();
  assert.ok(latest?.kind === 'bookmark');
  assert.notEqual(latest.updatedAt, card.updatedAt);
  assert.deepEqual(latest, { ...card, updatedAt: latest.updatedAt, pageImage: selected.pageImage });
  const version = (await articleSnapshot()).get(card.id);
  assert.ok(version?.digest);
  const hits = await searchArticles(
    [latest],
    await listArticleIndexes(),
    '固有語',
    readArticleBodies,
    signal,
  );
  assert.ok(hits.has(card.id));
  assert.equal(await updatePageDetails(card, version, { title: '古いカード' }), false);
  assert.equal(
    await updatePageDetails(latest, version, { article: { text: '更新後', truncated: false } }),
    true,
  );
  assert.equal(await updatePageDetails(latest, version, { ...selected, title: '古い本文' }), false);
  assert.deepEqual(await readCard(), latest);
  assert.deepEqual(await readArticleBodies([card.id]), ['更新後']);
});
