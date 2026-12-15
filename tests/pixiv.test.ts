import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { Window } from 'happy-dom';
import {
  bookmarkCardTitle,
  isPixivWorkBookmark,
  normalizePixivWork,
  pixivWorkFromPage,
  readPixivWork,
} from '../src/lib/pixiv';
import { createBookmark } from '../src/lib/bookmark';
import {
  fillSavedPixiv,
  listArticleIndexes,
  listPending,
  listPosts,
  mergeRemote,
  removePosts,
  revisitTarget,
  saveBookmark,
  setRevisitSite,
  updateTags,
} from '../src/lib/repository';
import { filterPosts, tagGroups } from '../src/lib/query';
import { normalizePost } from '../src/lib/validation';
import { exportCSV, exportJSON, parseImport } from '../src/lib/transfer';
import { prepareArticle, searchArticles } from '../src/lib/article-search';

const origin = 'https://www.pixiv.net';
const art = origin + '/artworks/889001';
const novel = origin + '/novel/show.php?id=889002';
const work = { title: '雨あがり', author: '水と光', tags: ['紫陽花', '街並み'] };
const extract = (url: string, doc: Document) => pixivWorkFromPage(url, readPixivWork(url, doc));

test('one pixiv work only, keeping the original tags and skipping translations, comments and related works', async () => {
  const win = new Window({ url: origin + '/en/artworks/889001?source=share' });
  const doc = win.document as unknown as Document;
  try {
    doc.head.innerHTML =
      '<link rel="canonical" href="' + art + '"><meta property="og:title" content="古い表示">';
    doc.body.innerHTML = `<main><figure><figcaption><h1>雨あがり</h1>
      <p><a href="/users/2">友人</a><a href="/tags/無関係/artworks">紹介</a></p>
      <footer><ul><li><a href="/tags/%E7%B4%AB%E9%99%BD%E8%8A%B1/artworks">紫陽花 Hydrangea</a></li>
      <li><a href="/tags/街並み/artworks">街並み</a><a href="/tags/街並み/artworks">街並み</a></li>
      <li><a href="https://example.org/tags/他サイト/artworks">他</a></li></ul></footer></figcaption></figure>
      <div id="comments"><a href="/users/999">返信者</a></div>
      <article><h1>おすすめ</h1><a rel="tag" href="/tags/別作品/artworks">別作品</a></article></main>
      <aside><h2><a href="/users/123">水と光</a></h2></aside>`;
    assert.deepEqual(extract(art, doc), { ...work, authorId: '123' });
    assert.equal(readPixivWork(novel, doc), undefined);
    win.happyDOM.setURL(origin + '/artworks/889003');
    assert.equal(readPixivWork(art, doc), undefined);
    assert.equal(readPixivWork(origin + '/artworks/889003', doc), undefined);
  } finally {
    await win.happyDOM.close();
  }
});

test('novel metadata and public page title fallback, without reading the story', async () => {
  const win = new Window({ url: novel + '&foo=1' });
  const doc = win.document as unknown as Document;
  try {
    doc.body.innerHTML =
      '<main><article><header><h1>雨あがり</h1><a rel="author" href="/users/567">水と光</a></header><p>本文は取り込まない</p><a rel="tag" href="/tags/短編/novels">短編</a></article></main>';
    assert.deepEqual(extract(novel, doc), { ...work, authorId: '567', tags: ['短編'] });
    doc.body.innerHTML = '';
    doc.head.innerHTML =
      '<meta property="og:title" content="#小説 雨あがり - 水と光の小説 - pixiv"><meta property="article:tag" content="短編">';
    assert.deepEqual(extract(novel, doc), { ...work, tags: ['短編'] });
    doc.head.innerHTML = '<meta name="author" content="水と光"><meta property="og:title" content="雨あがり">';
    assert.deepEqual(extract(novel, doc), { title: work.title, author: work.author });
    doc.head.innerHTML = '<title>pixiv</title>';
    assert.equal(readPixivWork(novel, doc), undefined);
  } finally {
    await win.happyDOM.close();
  }
});

test('work headings win over sharing labels and exclude buttons, reading aids, tags and author links', async () => {
  const win = new Window({ url: art });
  const doc = win.document as unknown as Document;
  try {
    doc.head.innerHTML = '<meta property="og:title" content="#絵 別の見出し - 水と光のイラスト - pixiv">';
    doc.body.innerHTML = `<main><figure><figcaption><h1><a rel="tag" href="/tags/絵/artworks">#絵 </a><span>#1 <ruby>夏<rt>なつ</rt></ruby> - 海 / 朝</span><button>翻訳</button><span hidden>非表示</span><a rel="author" href="/users/123">水と光</a></h1></figcaption></figure></main>`;
    const before = doc.body.innerHTML;
    const info = extract(art, doc);
    assert.equal(info?.title, '#1 夏 - 海 / 朝');
    assert.equal(info?.author, '水と光');
    assert.deepEqual(info?.tags, ['絵']);
    assert.equal(doc.body.innerHTML, before);
    assert.equal(
      bookmarkCardTitle(await createBookmark({ url: art, title: '資料用', text: '', pixiv: info })),
      '#1 夏 - 海 / 朝',
    );
  } finally {
    await win.happyDOM.close();
  }
});

test('work title is cleaned at capture while manual titles preserve punctuation', async () => {
  for (const [pageTitle, title] of [
    ['#紫陽花 #街並み 雨あがり - 水と光のイラスト - pixiv', '雨あがり'],
    ['#漫画 #1 雨あがり - 水と光のマンガ - pixiv', '#1 雨あがり'],
    ['#短編 雨 - 光 / 朝 - 水と光の小説 - pixiv', '雨 - 光 / 朝'],
    ['#summer Water - Light - Aki’s illustrations - pixiv', 'Water - Light'],
    ['summer, original / Water / Light / June 3rd, 2025 - pixiv', 'Water / Light'],
    ['#1 旅のはじまり', '#1 旅のはじまり'],
    ['#春', '#春'],
    ['海 - 朝 / 夕', '海 - 朝 / 夕'],
  ]) {
    assert.equal(pixivWorkFromPage(art, { pageTitle })?.title, title);
    const manual = await createBookmark({ url: art, title: pageTitle, text: '' });
    assert.equal(bookmarkCardTitle(manual), pageTitle);
    assert.equal(bookmarkCardTitle({ ...manual, pixiv: pixivWorkFromPage(art, { pageTitle }) }), title);
  }
  const page = await createBookmark({ url: novel, title: '自分の資料用タイトル', text: '', pixiv: work });
  assert.equal(bookmarkCardTitle(page), work.title);
  assert.deepEqual(filterPosts([page], { text: '自分の資料用タイトル 雨あがり' }), [page]);
  assert.equal(page.title, '自分の資料用タイトル');
});

test('only pixiv work URLs exclude the description, even without saved metadata', async () => {
  const draft = { title: '資料', text: 'ページの説明', memo: '自分用の覚え書き' };
  for (const url of [
    art,
    novel,
    origin + '/en/artworks/3389?ref=share',
    'https://pixiv.net/novel/show.php?id=812',
  ]) {
    const page = await createBookmark({ ...draft, url });
    assert.equal(isPixivWorkBookmark(page), true);
    assert.deepEqual(filterPosts([page], { text: 'ページの説明' }), []);
    assert.deepEqual(filterPosts([page], { text: '資料 覚え書き -ページの説明' }), [page]);
    assert.deepEqual(filterPosts([page], { text: '資料 -覚え書き' }), []);
    assert.equal(page.text, draft.text);
  }
  for (const url of [
    origin + '/users/5',
    'https://pixiv.net.example/novel/show.php?id=812',
    'https://note.com/test',
  ]) {
    const page = await createBookmark({ ...draft, url });
    page.tags = ['pixiv.net'];
    assert.equal(isPixivWorkBookmark(page), false);
    assert.deepEqual(filterPosts([page], { text: '覚え書き ページの説明' }), [page]);
  }
});

test('search ignores pixiv summaries and bodies without reading them or excluding regular articles', async () => {
  const text = 'この作品「雨あがり」は「紫陽花」等のタグがつけられた「水と光」さんのイラストです。';
  const page = await createBookmark({ url: art, title: '自分のタイトル', text, pixiv: work });
  const article = await createBookmark({ url: 'https://note.com/example/n/1', title: '記事', text: '' });
  const content = { text: '検索専用の一節', truncated: false };
  const old = await prepareArticle(page.id, content);
  const other = await prepareArticle(article.id, content);
  const indexes = new Map([
    [page.id, old.index],
    [article.id, other.index],
  ]);
  const pages = [page, article];
  assert.deepEqual(filterPosts(pages, { text: '"タグがつけられた"' }), []);
  assert.deepEqual(filterPosts(pages, { text: '雨あがり 水と光 #紫陽花 自分のタイトル -この作品' }), [page]);
  for (const text of ['一節', '-一節']) {
    const hits = await searchArticles(
      pages,
      indexes,
      text,
      async (ids) => {
        assert.deepEqual(ids, [article.id]);
        return [other.body];
      },
      new AbortController().signal,
    );
    assert.deepEqual([...hits.keys()], [article.id]);
    hits.set(page.id, { terms: new Set(['一節']) });
    assert.deepEqual(filterPosts(pages, { text }, hits), text === '一節' ? [article] : [page]);
  }
});

test('a memo-only edit replaces or clears the searchable memo without indexing a pixiv body', async () => {
  const draft = { url: origin + '/artworks/593805', title: '参考資料', text: '' };
  const page = await saveBookmark(draft, 'capture', { text: '自動取得した本文', truncated: false });
  try {
    assert.equal((await listArticleIndexes()).has(page.id), false);
    const noted = await saveBookmark({ ...draft, memo: '  表紙の参考  ' }, 'edit');
    assert.ok(noted.updatedAt > page.updatedAt);
    assert.equal(noted.memo, '表紙の参考');
    assert.deepEqual(filterPosts([noted], { text: '表紙' }), [noted]);
    const edited = await saveBookmark({ ...draft, memo: '色見本' }, 'edit');
    assert.deepEqual(filterPosts([edited], { text: '色見本 -表紙' }), [edited]);
    const empty = await saveBookmark({ ...draft, memo: '  ' }, 'edit');
    assert.ok(empty.updatedAt > edited.updatedAt);
    assert.equal(empty.memo, undefined);
    assert.deepEqual(filterPosts([empty], { text: '色見本' }), []);
    assert.deepEqual(
      (await listPending()).find((p) => p.id === page.id),
      empty,
    );
  } finally {
    await removePosts([page.id]);
  }
});

test('site-wide refresh skips pixiv works but still allows other pages on the same host', async () => {
  const urls = [origin + '/artworks/593801', novel, origin + '/users/593801'];
  const pages = await Promise.all(urls.map((url) => saveBookmark({ url, title: 'テスト', text: '' })));
  try {
    await setRevisitSite(origin, true);
    assert.equal(await revisitTarget(urls[0]), undefined);
    assert.equal(await revisitTarget(urls[1]), undefined);
    assert.equal((await revisitTarget(urls[2]))?.id, pages[2].id);
  } finally {
    await setRevisitSite(origin, false);
    await removePosts(pages.map((page) => page.id));
  }
});

test('accept only bounded work data on pixiv URLs', () => {
  for (const url of [
    origin + '/users/123',
    origin + '.example/artworks/1',
    'https://www.youtube.com/watch?v=demo1234567',
  ]) {
    assert.equal(normalizePixivWork(url, work), undefined);
  }
  assert.equal(
    normalizePixivWork(art, { author: {}, title: 'a'.repeat(2050), tags: [' ', 123, null] }),
    undefined,
  );
  const tags = Array.from({ length: 12 }, (_, i) => '絵' + i);
  assert.deepEqual(normalizePixivWork(novel, { author: '  例  ', tags: ['絵0', ...tags], token: 'ignore' }), {
    author: '例',
    tags: tags.slice(0, 10),
  });
});

test('social capture, manual title, search, backup and remote restore keep work tags independent', async () => {
  const draft = { url: art, title: '', text: '', pixiv: work };
  const first = await saveBookmark(draft, 'capture', undefined, 'like');
  assert.equal(first.title, work.title);
  assert.deepEqual(first.tags, ['pixiv.net']);
  assert.deepEqual(tagGroups([first]), { tags: [], sites: [{ tag: 'pixiv.net', count: 1 }] });
  await updateTags([first.id], ['資料']);
  const page = await saveBookmark(
    { url: art, title: '+手入力', text: '', memo: '+次の表紙の参考に。\n自分用のメモ' },
    'edit',
  );
  assert.deepEqual(page.pixiv, work);
  assert.deepEqual(
    filterPosts([page], {
      text: '雨あがり 水と光 #紫陽花 手入力',
      workTag: { site: 'pixiv', name: '街並み' },
    }),
    [page],
  );
  assert.deepEqual(filterPosts([page], { text: 'メモ #紫陽花 "表紙の参考"' }), [page]);
  assert.deepEqual(filterPosts([page], { text: '-街並み' }), []);
  assert.deepEqual(filterPosts([page], { workTag: { site: 'pixiv', name: '資料' } }), []);
  assert.deepEqual(filterPosts([page], { tags: ['街並み'] }), []);
  for (const [format, encode] of [
    ['json', exportJSON],
    ['csv', exportCSV],
  ] as const) {
    assert.deepEqual(parseImport(encode([page]), format).posts, [page]);
  }
  const next = await saveBookmark({ ...draft, pixiv: { tags: ['梅雨'] } }, 'capture', undefined, 'like');
  assert.equal(next.savedAt, first.savedAt);
  assert.deepEqual(next.pixiv, { ...work, tags: ['梅雨'] });
  assert.deepEqual(next.tags, ['資料']);
  assert.equal(next.title, '+手入力');
  assert.equal(next.memo, page.memo);
  assert.equal(
    (await saveBookmark({ url: art, title: '', text: '' }, 'capture', undefined, 'like')).updatedAt,
    next.updatedAt,
  );
  const remote = normalizePost({ ...next, pixiv: work, updatedAt: '2098-03-01T00:00:00.000Z' });
  assert.equal(await mergeRemote(remote), true);
  assert.deepEqual(
    (await listPosts()).find((p) => p.id === page.id),
    remote,
  );
});

test('opening a pixiv link only fills gaps, queues the update once and cannot restore a deleted work', async () => {
  let reads = 0;
  const read = async () => {
    reads++;
    return work;
  };
  await fillSavedPixiv(novel, read);
  assert.equal(reads, 0);
  const first = await saveBookmark({ url: novel, title: '', text: '' }, 'capture', undefined, 'bookmark');
  await fillSavedPixiv(novel + '&source=share', read);
  const updated = (await listPosts()).find((p) => p.id === first.id);
  assert.ok(updated?.kind === 'bookmark');
  assert.equal(updated.title, work.title);
  assert.equal(updated.savedAt, first.savedAt);
  assert.deepEqual(updated.pixiv, work);
  assert.deepEqual(updated.social, first.social);
  assert.deepEqual(
    (await listPending()).find((p) => p.id === first.id),
    updated,
  );
  await fillSavedPixiv(novel, async () => ({ ...work, authorId: '567' }));
  const complete = (await listPosts()).find((p) => p.id === first.id);
  assert.ok(complete?.kind === 'bookmark');
  assert.deepEqual(complete.pixiv, { ...work, authorId: '567' });
  await fillSavedPixiv(novel, read);
  assert.equal(reads, 1);
  const manual = await saveBookmark(
    { url: origin + '/en/artworks/889007', title: '自分の題名', text: '', memo: '自分の説明' },
    'new',
  );
  await fillSavedPixiv(manual.url, async () => ({ author: work.author }));
  const partial = (await listPosts()).find((p) => p.id === manual.id);
  assert.ok(partial?.kind === 'bookmark');
  assert.deepEqual(partial.pixiv, { author: work.author });
  assert.equal(partial.title, '自分の題名');
  assert.equal(partial.memo, '自分の説明');
  await fillSavedPixiv(manual.url, async () => {
    await removePosts([manual.id]);
    return work;
  });
  assert.equal(
    (await listPosts()).some((p) => p.id === manual.id),
    false,
  );
});
