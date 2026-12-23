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
import { authorProfile } from '../src/lib/post-details';
import {
  commitReview,
  listArticleIndexes,
  listPending,
  listPosts,
  listRecords,
  markSynced,
  mergeRemote,
  removePosts,
  revisitTarget,
  saveBookmark,
  setRevisitSite,
  updateAnnotations,
  updateTags,
  updateTrash,
} from '../src/lib/repository';
import { fillSavedPixiv } from '../src/integrations/pixiv/revisit';
import { attached } from './image-fixture';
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

test('作者のアイコンが先にある場合と、見出しのない作者欄でもプロフィールを特定する', async () => {
  const win = new Window({ url: art });
  const doc = win.document as unknown as Document;
  try {
    const main = '<main><h1>雨あがり</h1></main>';
    const links =
      '<a href="/users/123"><img alt="プロフィール画像"></a><a href="/en/users/123/?from=work"><span>水と光</span></a>';
    doc.body.innerHTML = main + '<aside><h2>' + links + '</h2></aside>';
    assert.deepEqual(extract(art, doc), { title: work.title, author: work.author, authorId: '123' });

    doc.head.innerHTML = '<meta property="og:title" content="雨あがり - 水と光のイラスト - pixiv">';
    doc.body.innerHTML = main + '<div></div><aside>' + links + '<a href="/users/123">水と光</a></aside>';
    const pixiv = extract(art, doc);
    assert.equal(pixiv?.authorId, '123');
    const card = await createBookmark({ url: art, title: '自分の題名', text: '', pixiv });
    assert.equal(authorProfile(card), origin + '/users/123');

    doc.body.innerHTML = main + '<aside><a href="/users/123"><img alt="水と光"></a></aside>';
    assert.equal(extract(art, doc)?.authorId, '123');
    doc.head.innerHTML = '';
    assert.equal(extract(art, doc)?.authorId, undefined);
  } finally {
    await win.happyDOM.close();
  }
});

test('同名の複数IDや本文・コメント・別作品から作者を決めない', async () => {
  const win = new Window({ url: art });
  const doc = win.document as unknown as Document;
  try {
    doc.head.innerHTML = '<meta name="author" content="水と光">';
    const link = '<a href="/users/567">水と光</a>';
    const main = '<main><h1>雨あがり</h1><p>' + link + '</p><article>' + link + '</article></main>';
    doc.body.innerHTML =
      main +
      `<aside><nav>${link}</nav><div id="comments">${link}</div>
      <div hidden>${link}</div><div data-illust-id="555">${link}</div>
      <a href="https://www.pixiv.net.invalid/users/456">水と光</a>
      <a href="https://bad@www.pixiv.net/users/456">水と光</a>
      <a href="/users/456/bookmarks/artworks">水と光</a>
      <a href="/users/456">別の人</a></aside>`;
    assert.deepEqual(extract(art, doc), { title: work.title, author: work.author });
    doc.body.innerHTML =
      main + '<aside><h2><a href="/users/123">水と光</a></h2><h2>' + link + '</h2></aside>';
    assert.deepEqual(extract(art, doc), { title: work.title, author: work.author });
    doc.head.innerHTML = '';
    assert.deepEqual(extract(art, doc), { title: work.title, author: work.author });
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
    assert.equal(noted.memo, '  表紙の参考  ');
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

const metaPreview = (id: number, endpoint = 'decorate') => ({
  previewUrl: 'https://embed.pixiv.net/' + endpoint + '.php?illust_id=' + id,
});

async function savedWork(id: string) {
  const saved = (await listPosts()).find((post) => post.id === id);
  assert.ok(saved?.kind === 'bookmark');
  return saved;
}

test('作品情報が揃ったpixivカードでもメタ画像URLの変更だけを同期し、画像本体は保存しない', async (t) => {
  const url = origin + '/artworks/889011';
  const draft = { url, title: '資料', text: '', memo: '手書き', pixiv: { ...work, authorId: '567' } };
  const first = await saveBookmark(draft, 'capture', undefined, 'bookmark');
  t.after(() => removePosts([first.id]));
  await markSynced(first.id, first.updatedAt);
  await fillSavedPixiv(origin + '/en/artworks/889011?ref=share', async (canonical) => {
    assert.equal(canonical, url);
    return metaPreview(889011);
  });
  const saved = await savedWork(first.id);
  assert.ok(saved.updatedAt > first.updatedAt);
  assert.deepEqual(saved, {
    ...first,
    updatedAt: saved.updatedAt,
    pixiv: { ...draft.pixiv, ...metaPreview(889011) },
  });
  assert.deepEqual(
    (await listPending()).find((p) => p.id === saved.id),
    saved,
  );
  assert.deepEqual(parseImport(exportJSON([saved]), 'json').posts, [saved]);
  assert.deepEqual(parseImport(exportCSV([saved]), 'csv').posts, [saved]);

  await markSynced(saved.id, saved.updatedAt);
  await fillSavedPixiv(url, async () => ({ title: '新しい見出し', ...metaPreview(889011) }));
  await fillSavedPixiv(url, async () => metaPreview(889099));
  await fillSavedPixiv(url, async () => undefined);
  assert.deepEqual(await savedWork(saved.id), saved);
  assert.equal(
    (await listPending()).some((p) => p.id === saved.id),
    false,
  );

  await fillSavedPixiv(url, async () => metaPreview(889011, 'artwork'));
  const updated = await savedWork(first.id);
  assert.ok(updated.updatedAt > saved.updatedAt);
  assert.deepEqual(updated.pixiv, { ...draft.pixiv, ...metaPreview(889011, 'artwork') });
  assert.equal(updated.attachments, undefined);
  assert.deepEqual(
    (await listPending()).find((p) => p.id === first.id),
    updated,
  );
});

test('pixivの再訪と自動保存は同じ作品の新しい1枚目を保ち、古い画像や共有用画像に戻さない', async (t) => {
  const id = 889015;
  const url = origin + '/artworks/' + id;
  const image = 'https://i.pximg.net/img-master/img/2026/02/01/00/00/00/889015_p0_master1200.jpg';
  const thumb = image.replace('/img-master/', '/c/600x1200_90_webp/img-master/');
  const draft = { url, title: '自分の題名', text: '', memo: '手書き' };
  const capture = (previewUrl: string, preview = false) =>
    saveBookmark({ ...draft, pixiv: { previewUrl } }, 'capture', undefined, 'like', undefined, preview);
  const first = await capture(thumb);
  t.after(() => removePosts([first.id]));
  assert.equal(first.pixiv?.previewUrl, thumb);

  const win = new Window({ url, settings: { enableImageFileLoading: false } });
  t.after(() => win.happyDOM.close());
  const doc = win.document as unknown as Document;
  doc.body.innerHTML = '<main><figure><img src="' + image + '"></figure></main>';
  await fillSavedPixiv(url + '?ref=example', async (canonical) => extract(canonical, doc));
  const upgraded = await savedWork(first.id);
  assert.equal(upgraded.pixiv?.previewUrl, image);
  assert.equal(upgraded.url, first.url);
  assert.equal(upgraded.savedAt, first.savedAt);
  assert.equal(upgraded.memo, first.memo);
  assert.equal(upgraded.title, first.title);
  await markSynced(upgraded.id, upgraded.updatedAt);

  for (const previewUrl of [
    metaPreview(id).previewUrl,
    thumb,
    image.replace('/2026/', '/2025/'),
    image.replace('/02/01/', '/02/31/'),
    image.replace('889015', '889016'),
    image + '?signature=secret',
  ]) {
    await fillSavedPixiv(url, async () => ({ previewUrl }));
    assert.deepEqual(await capture(previewUrl), upgraded);
  }
  assert.equal(
    (await listPending()).some((post) => post.id === first.id),
    false,
  );
  const latest = image.replace('/02/01/', '/02/02/');
  const pending = await capture(latest, true);
  assert.equal(pending.pixiv?.previewUrl, latest);
  assert.deepEqual(await savedWork(first.id), upgraded);
  await commitReview(pending, {});
  assert.equal((await savedWork(first.id)).pixiv?.previewUrl, latest);
  await fillSavedPixiv(url, async () => ({ previewUrl: image }));
  assert.equal((await savedWork(first.id)).pixiv?.previewUrl, latest);
});

test('pixivの手動添付を優先し、表紙を外したカードでは作品情報だけを補う', async (t) => {
  const draft = { url: origin + '/artworks/889012', title: '絵', text: '' };
  const first = await saveBookmark({ ...draft, attachments: attached() });
  t.after(() => removePosts([first.id]));
  const read = async () => ({
    ...work,
    authorId: '567',
    previewUrl: 'https://i.pximg.net/img-master/img/2026/01/01/00/00/00/889012_p0_master1200.jpg',
  });
  await fillSavedPixiv(first.url, read);
  const saved = await savedWork(first.id);
  assert.deepEqual(saved.attachments, attached());
  assert.deepEqual(saved.pixiv, { ...work, authorId: '567' });
  const skip = t.mock.fn(read);
  await fillSavedPixiv(first.url, skip);

  const images = attached().images;
  const unselected = await saveBookmark({ ...draft, attachments: { images } }, 'edit');
  assert.equal(unselected.pixiv?.coverCleared, true);
  assert.deepEqual(unselected.attachments, { images });
  await fillSavedPixiv(first.url, skip);
  const removed = await saveBookmark({ ...draft, attachments: { images: [] } }, 'edit');
  assert.equal(removed.attachments, undefined);
  await fillSavedPixiv(first.url, skip);
  assert.equal(skip.mock.callCount(), 0);
  const recaptured = await saveBookmark({ ...draft, pixiv: await read() }, 'capture', undefined, 'bookmark');
  assert.deepEqual(recaptured.pixiv, { ...work, authorId: '567', coverCleared: true });
  assert.deepEqual(parseImport(exportCSV([recaptured]), 'csv').posts, [recaptured]);
});

test('確認画面・注釈編集での表紙削除と、手動での再選択を尊重する', async (t) => {
  const draft = { url: origin + '/artworks/889013', title: '朝', text: '' };
  const review = await saveBookmark(
    { ...draft, attachments: attached() },
    'capture',
    undefined,
    undefined,
    undefined,
    true,
  );
  t.after(() => removePosts([review.id]));
  await commitReview(review, { attachments: { images: [] } });
  await fillSavedPixiv(draft.url, async () => metaPreview(889013));
  const cleared = await savedWork(review.id);
  assert.deepEqual(cleared.pixiv, { coverCleared: true });
  assert.equal(cleared.attachments, undefined);

  await updateAnnotations(review.id, { attachments: attached() });
  const chosen = await savedWork(review.id);
  assert.deepEqual(chosen.attachments, attached());
  assert.equal(chosen.pixiv?.coverCleared, undefined);
  await updateAnnotations(review.id, { attachments: { images: [] } });
  await fillSavedPixiv(draft.url, async () => ({ ...work, ...metaPreview(889013) }));
  assert.deepEqual((await savedWork(review.id)).pixiv, { ...work, coverCleared: true });
});

test('再訪の読み取り中に中断・編集・ゴミ箱移動があっても、古いプレビューを書き込まない', async (t) => {
  const url = origin + '/artworks/889014';
  const read = t.mock.fn(async () => metaPreview(889014));
  await fillSavedPixiv(url, read);
  const first = await saveBookmark({ url, title: '絵', text: '' });
  t.after(() => removePosts([first.id]));
  const controller = new AbortController();
  await fillSavedPixiv(
    url,
    async () => {
      controller.abort();
      return metaPreview(889014);
    },
    controller.signal,
  );
  assert.deepEqual(await savedWork(first.id), first);
  await fillSavedPixiv(url, async () => {
    await updateAnnotations(first.id, { memo: '別タブで追記' });
    return metaPreview(889014);
  });
  const edited = await savedWork(first.id);
  assert.equal(edited.memo, '別タブで追記');
  assert.equal(edited.pixiv, undefined);
  await fillSavedPixiv(url, async () => {
    await updateTrash([edited], 'move');
    return metaPreview(889014);
  });
  await fillSavedPixiv(url, read);
  const trashed = (await listRecords()).find((p) => p.id === first.id);
  assert.ok(trashed?.kind === 'bookmark' && trashed.trashedAt && !trashed.pixiv);
  await removePosts([first.id]);
  await fillSavedPixiv(url, read);
  assert.equal(read.mock.callCount(), 0);
});
