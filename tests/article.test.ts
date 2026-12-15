import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { Window } from 'happy-dom';
import { extractArticle, ARTICLE_LIMIT } from '../src/lib/article';
import { searchArticles, prepareArticle } from '../src/lib/article-search';
import { createBookmark } from '../src/lib/bookmark';
import { filterPosts, isNoteArticleUrl } from '../src/lib/query';
import { exportCSV, exportJSON } from '../src/lib/transfer';
import {
  articleSnapshot,
  clearArticleIndex,
  getSettings,
  listArticleIndexes,
  listPosts,
  mergeRemote,
  readArticleBodies,
  removePosts,
  replaceOnRevisit,
  revisitTarget,
  saveBookmark,
  setRevisitSite,
  updateSettings,
  updateTags,
} from '../src/lib/repository';
import type { Bookmark } from '../src/lib/types';
import { demoArticles, demoPosts } from '../src/ui/demo';

const url = 'https://note.com/test/n/n012345';
const draft = { title: '週末の散歩', url, text: '小さな本屋の紹介' };
const signal = () => new AbortController().signal;
test('note article paths are distinct from profiles, magazines, search and links on other hosts', () => {
  for (const href of [
    url,
    url + '?from=share#intro',
    'https://www.note.com/my_name/n/nabc123/',
    'https://note.com/n/nabc123',
  ])
    assert.ok(isNoteArticleUrl(href), href);
  for (const href of [
    'https://note.com/',
    'https://note.com/test',
    'https://note.com/test/m/m0123',
    'https://note.com/search?q=' + url,
    url + '/comments',
    'https://note.com/test/n/',
    'https://note.com.example/test/n/n012345',
    'https://example.org/?next=' + url,
  ]) {
    assert.equal(isNoteArticleUrl(href), false, href);
  }
});

test('articles are distinct from links and ordinary pages even without search terms or domain tags', async () => {
  const note = await createBookmark({ url, title: '', text: '' });
  const profile = {
    ...(await createBookmark({ ...draft, url: 'https://note.com/test' })),
    tags: ['note.com'],
  };
  const blog = await createBookmark({ ...draft, url: 'https://example.org/blog/123' });
  const site = await createBookmark({
    ...draft,
    url: 'https://example.org/',
    text: '概要 https://example.org/help',
  });
  const video = await createBookmark({ ...draft, url: 'https://www.youtube.com/watch?v=demo1234567' });
  const indexed = new Set([blog.id, video.id]);
  const pages = [note, profile, blog, site, video];
  const before = JSON.stringify(pages);
  assert.deepEqual(
    new Set(filterPosts(pages, { kind: 'articles' }, undefined, indexed)),
    new Set([note, blog]),
  );
  assert.deepEqual(new Set(filterPosts(pages, { kind: 'all' }, undefined, indexed)), new Set(pages));
  assert.deepEqual(filterPosts(pages, { kind: 'links' }, undefined, indexed), []);
  assert.deepEqual(filterPosts(pages, { kind: 'articles', text: '本屋' }, undefined, indexed), [blog]);
  assert.deepEqual(filterPosts(pages, { kind: 'articles', tags: ['note.com'] }, undefined, indexed), []);
  indexed.clear();
  assert.deepEqual(filterPosts(pages, { kind: 'articles' }, undefined, indexed), [note]);
  assert.deepEqual(filterPosts([blog], { kind: 'all' }, undefined, indexed), [blog]);
  assert.equal(JSON.stringify(pages), before);
});

test('sample articles keep full-text search and remain separate from their referring posts', async () => {
  const items = demoPosts();
  const pages = items.filter((p): p is Bookmark => p.kind === 'bookmark');
  const blog = pages.find((p) => demoArticles.get(p.url)?.includes('ネルドリップ'))!;
  const { index, body } = await prepareArticle(blog.id, {
    text: demoArticles.get(blog.url)!,
    truncated: false,
  });
  const indexes = new Map([[blog.id, index]]);
  const hits = await searchArticles(pages, indexes, 'ネルドリップ', async () => [body], signal());
  assert.deepEqual(
    filterPosts(items, { kind: 'articles', text: 'ネルドリップ', tags: ['珈琲'] }, hits, indexes),
    [blog],
  );
  assert.deepEqual(filterPosts(items, { kind: 'all', text: 'ネルドリップ' }, hits, indexes), [blog]);
  assert.ok(
    filterPosts(items, { kind: 'links' }, hits, indexes).some(
      (p) => p.kind === 'post' && p.links.includes(blog.url),
    ),
  );
  assert.ok(!filterPosts(items, { kind: 'links' }, hits, indexes).includes(blog));
});

test('a personal memo and an article body can contribute different search terms', async () => {
  const page = await createBookmark({ ...draft, memo: '次の旅行で行きたい' });
  const { index, body } = await prepareArticle(page.id, { text: '隣に喫茶店があります。', truncated: false });
  const q = { text: '旅行 本屋 喫茶店' };
  const hits = await searchArticles(
    [page],
    new Map([[page.id, index]]),
    q.text,
    async () => [body],
    signal(),
  );
  assert.deepEqual(filterPosts([page], q, hits), [page]);
  assert.deepEqual(filterPosts([page], { text: '喫茶店 -旅行' }, hits), []);
});

async function extract(html: string, head = '') {
  const window = new Window({ url });
  try {
    window.document.head.innerHTML = head;
    window.document.body.innerHTML = html;
    return extractArticle(ARTICLE_LIMIT, window.document as unknown as Document);
  } finally {
    await window.happyDOM.close();
  }
}

test('note-style article extraction keeps inline text, paragraphs and headings, excludes page chrome and hidden text', async () => {
  const data = await extract(`<nav>メニュー</nav><article>プロフィール
    <div class="note-common-styles__textnote-body">
    <h2>見出し</h2><p>京都で<strong>珈琲</strong>を飲んだ。</p>
    <span hidden>不可視</span><div aria-hidden="true">読み上げ対象外</div>
    <div style="display:none">非表示</div><div style="visibility:hidden">隠し</div>
    <form>入力項目<textarea>編集中</textarea></form><div contenteditable="true">下書き</div>
    <style>p {color: red}</style><script type="application/ld+json">{"articleBody":"非公開"}</script>
    <p>駅前の<a href="/">古本市</a>も楽しみ。</p>
    <section id="comments">コメント</section><aside>サイドバー</aside><div class="o-commentList">返信</div>
    <div class="related-posts">関連記事</div><div class="ad-container">広告</div>
    <article>関連記事カード</article><footer>会社情報</footer></div></article>`);
  assert.deepEqual(data, {
    url,
    text: '見出し 京都で珈琲を飲んだ。 駅前の古本市も楽しみ。',
    truncated: false,
  });
});

test('no full-page fallback, article feeds, hidden parents or link lists; safe fallback for article meta', async () => {
  for (const html of [
    '<p>ページ全体</p>',
    '<main><p>管理画面</p></main>',
    '<article>その1</article><article>その2</article>',
    '<section hidden><article>内部</article></section>',
    '<article><a href="#">目次だけ</a></article>',
    '<article data-testid="tweet">SNSの一覧</article>',
  ]) {
    assert.equal(await extract(html), null);
  }
  assert.equal(
    (
      await extract(
        '<main>別の文言<p>話の流れ</p><footer>コピーライト</footer></main>',
        '<meta property="og:type" content="article">',
      )
    )?.text,
    '話の流れ',
  );
  assert.equal((await extract('<div itemprop="articleBody">本文だけ</div>'))?.text, '本文だけ');
  assert.equal((await extract('<article>記事本文<article>別の投稿</article></article>'))?.text, '記事本文');
  assert.equal(
    (
      await extract(
        '<div itemprop="articleBody">外側<div class="note-common-styles__textnote-body">内側</div></div>',
      )
    )?.text,
    '内側',
  );
});

test('article cap, empty body, and surrogate boundary', async () => {
  const prefix = '文'.repeat(ARTICLE_LIMIT - 1);
  assert.deepEqual(await extract('<article>' + prefix + '𠮷末尾</article>'), {
    url,
    text: prefix,
    truncated: true,
  });
  assert.equal((await extract('<article>' + prefix + '完</article>'))?.truncated, false);
  assert.equal(await extract('<article> <button>ボタン</button> </article>'), null);
});

test('compressed body supports mixed fields, partial and quoted terms, exclusions, and short snippets', async () => {
  const page = await createBookmark(draft);
  const text =
    '長い文章が続きます。'.repeat(1800) + '末尾だけの秘密。Ｎｅｌ Ｄｒｉｐ は東京のネルドリップ店。';
  const { index, body } = await prepareArticle(page.id, { text, truncated: false });
  assert.ok(index.bytes < new TextEncoder().encode(text).length);
  assert.ok(body instanceof Uint8Array);
  const run = async (q: string) => {
    const hits = await searchArticles([page], new Map([[page.id, index]]), q, async () => [body], signal());
    return { result: filterPosts([page], { text: q }, hits), snippet: hits.get(page.id)?.excerpt };
  };
  const hit = await run('散歩 本屋 "nel drip" リップ -大阪');
  assert.equal(hit.result.length, 1);
  assert.ok(hit.snippet && hit.snippet.length < 100 && hit.snippet.includes('Ｎｅｌ Ｄｒｉｐ'));
  assert.equal((await run('本屋 -秘密')).result.length, 0);
  assert.equal((await run('-末尾')).result.length, 0);
  assert.equal((await run('秘密 -本屋')).result.length, 0);
  assert.equal((await run('散歩 末尾 ない単語')).result.length, 0);
  assert.equal((await run('末')).result.length, 1);
  assert.equal((await run('京都')).result.length, 0);
  assert.equal((await run('週末')).snippet, undefined);
});

test('index filters candidates before reading bodies; collisions cannot produce false matches and cancellation stops batches', async () => {
  const page = await createBookmark(draft);
  const { index, body } = await prepareArticle(page.id, { text: '川沿いの水車小屋', truncated: false });
  const lookup = new Map([[page.id, index]]);
  await searchArticles([page], lookup, '水族館', async () => assert.fail('unexpected read'), signal());
  index.bits.fill(0xffffffff);
  const controller = new AbortController();
  const pages = Array.from({ length: 130 }, (_, i) => ({ ...page, id: 'test-' + i }));
  const all = new Map(pages.map((p) => [p.id, index]));
  let reads = 0;
  const hits = await searchArticles(
    pages,
    all,
    '水族館',
    async (ids) => {
      reads++;
      if (reads === 2) controller.abort();
      return ids.map(() => body);
    },
    controller.signal,
  );
  assert.equal(hits.size, 0);
  assert.equal(reads, 2);
});

test('候補の読み込み中に中断したら、残りのページを調べず抜粋も作らない', async () => {
  const page = await createBookmark(draft);
  const { index, body } = await prepareArticle(page.id, { text: '川沿いのカフェ', truncated: false });
  const controller = new AbortController();
  const indexes = new Map(Array.from({ length: 120 }, (_, i) => [String(i), index]));
  let visited = 0;
  function* pages() {
    for (const id of indexes.keys()) {
      visited++;
      yield { ...page, id };
    }
  }

  const hits = await searchArticles(
    pages(),
    indexes,
    'カフェ',
    async (ids) => {
      assert.equal(ids.length, 24);
      assert.equal(visited, ids.length);
      controller.abort();
      return ids.map(() => body);
    },
    controller.signal,
  );
  assert.equal(visited, 24);
  assert.equal(hits.size, 0);
});

test('長い本文の抜粋は前後の絵文字を途中で切らず、正規化で長さが変わる語も表示する', async () => {
  const page = await createBookmark(draft);
  // 切り出し位置が前後とも絵文字の2文字目に来るようにする。
  const before = '前'.repeat(21000) + '🌿' + '川'.repeat(17);
  const after = '山'.repeat(34) + '🍁' + '後'.repeat(21000);
  const { index, body } = await prepareArticle(page.id, { text: before + '㌔' + after, truncated: false });
  const hits = await searchArticles(
    [page],
    new Map([[page.id, index]]),
    'キロ',
    async () => [body],
    signal(),
  );
  assert.equal(hits.get(page.id)?.excerpt, '…' + '川'.repeat(17) + 'キロ' + '山'.repeat(34) + '…');
});

test('article life cycle is independent of metadata exports and edits, and follows deletion', async () => {
  const first = await saveBookmark(draft);
  const get = async (page: Bookmark, q: string) => {
    const hits = await searchArticles([page], await listArticleIndexes(), q, readArticleBodies, signal());
    return filterPosts([page], { text: q }, hits).length;
  };
  const saved = await saveBookmark(draft, 'capture', { text: '記事本文の固有語', truncated: false });
  assert.deepEqual(saved, first);
  assert.equal(await get(saved, '固有語'), 1);
  await updateTags([saved.id], ['旅行']);
  const edited = await saveBookmark({ ...draft, text: '自分のメモ' }, 'edit');
  assert.equal(await get(edited, '固有語'), 1);
  await saveBookmark(draft);
  assert.equal(await get(edited, '固有語'), 1);
  const posts = await listPosts();
  for (const dump of [exportJSON(posts), exportCSV(posts), JSON.stringify(posts)])
    assert.ok(!dump.includes('固有語'));
  const changed = await saveBookmark(draft, 'capture', { text: '二度目の本文', truncated: true });
  assert.equal(changed.savedAt, first.savedAt);
  assert.equal(changed.text, edited.text);
  assert.deepEqual(changed.tags, ['旅行']);
  assert.equal(await get(changed, '固有語'), 0);
  assert.equal(await get(changed, '二度目'), 1);
  assert.ok((await listArticleIndexes()).get(first.id)?.truncated);
  await saveBookmark(draft, 'edit', null);
  assert.equal(await get(first, '二度目'), 0);
  await saveBookmark(draft, 'capture', { text: '再取得', truncated: false });
  await removePosts([saved.id]);
  assert.equal((await listArticleIndexes()).has(saved.id), false);
  assert.deepEqual(await readArticleBodies([saved.id]), [undefined]);
  const restored = await saveBookmark(draft, 'capture', { text: '再取得', truncated: false });
  const future = '2099-01-01T00:00:00.000Z';
  await mergeRemote({ ...restored, updatedAt: future, deletedAt: future });
  assert.deepEqual(await readArticleBodies([saved.id]), [undefined]);
  assert.equal((await listArticleIndexes()).has(saved.id), false);
});

test('bulk cleanup affects only article metadata and payloads', async () => {
  await updateSettings({ indexArticles: false });
  const page = await saveBookmark({ ...draft, url: url + '/other' }, 'capture', {
    text: '保存済み',
    truncated: false,
  });
  await clearArticleIndex();
  assert.equal((await listArticleIndexes()).size, 0);
  assert.deepEqual(await readArticleBodies([page.id]), [undefined]);
  assert.equal((await getSettings()).indexArticles, false);
  assert.ok((await listPosts()).some((p) => p.id === page.id));
  await updateSettings({ indexArticles: true });
  await removePosts([page.id]);
});

test('revisits require exact URL and site opt-in; stale reads cannot undo edits or deletions', async () => {
  const origin = new URL(url).origin;
  const entry = { ...draft, url: url + '?id=refresh' };
  const saved = await saveBookmark(entry, 'capture', {
    text: '以前の記事です。'.repeat(80),
    truncated: false,
  });
  const prepare = (text: string) => prepareArticle(saved.id, { text, truncated: false });
  try {
    assert.equal(await revisitTarget(entry.url), undefined);
    await setRevisitSite(origin, true);
    assert.equal(await revisitTarget(entry.url + '&other=value'), undefined);
    await updateSettings({ indexArticles: false });
    assert.equal(await revisitTarget(entry.url), undefined);
    await updateSettings({ indexArticles: true });
    const first = (await revisitTarget(entry.url))!;
    assert.equal(await replaceOnRevisit(first, await prepare('ログインが必要です。')), false);
    assert.equal(await replaceOnRevisit(first, await prepare('以前の記事です。'.repeat(80))), false);
    assert.deepEqual((await articleSnapshot()).get(saved.id), first.previous);
    const updated = await prepare('本文が変わりました。'.repeat(80));
    assert.equal(await replaceOnRevisit(first, updated), true);
    assert.deepEqual(
      (await listPosts()).find((p) => p.id === saved.id),
      saved,
    );
    assert.equal(await replaceOnRevisit(first, await prepare('これより古い記事。'.repeat(80))), false);
    const next = (await revisitTarget(entry.url))!;
    await setRevisitSite(origin, false);
    assert.equal(await replaceOnRevisit(next, await prepare('更新を停止した記事。'.repeat(80))), false);
    await setRevisitSite(origin, true);
    await saveBookmark(entry, 'edit', null);
    assert.equal(await revisitTarget(entry.url), undefined);
    assert.equal(await replaceOnRevisit(next, updated), false);
    assert.equal((await listArticleIndexes()).has(saved.id), false);
  } finally {
    await setRevisitSite(origin, false);
    await updateSettings({ indexArticles: true });
    await removePosts([saved.id]);
  }
});
