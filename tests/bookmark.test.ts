import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { Window } from 'happy-dom';
import { createBookmark, readPageMetadata, relatedItems } from '../src/lib/bookmark';
import { filterPosts } from '../src/lib/query';
import { exportCSV, exportJSON, importData, parseImport } from '../src/lib/transfer';
import { saveBookmark, listPosts, mergeRemote, removePosts, updateTags } from '../src/lib/repository';
import { normalizePost, publicationDate } from '../src/lib/validation';
import type { Post } from '../src/lib/types';

const url = 'https://example.com/guide?chapter=1';
const draft = {
  url,
  title: 'ある技術記事',
  text: '冒頭の説明。'.repeat(120) + '半角のＡＢＣや分かち書きについて。',
};
const post: Post = {
  kind: 'post',
  id: '6789001',
  text: 'おすすめの記事',
  author: { handle: 'a', name: 'A' },
  url: 'https://x.com/a/status/6789001',
  postedAt: null,
  savedAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  media: [],
  links: [url + '&utm_source=social', url],
  tags: [],
  source: 'like',
};

test('page metadata uses description, falls back to OG, and keeps article text separate', async () => {
  const window = new Window({ url });
  try {
    window.document.title = '文書タイトル';
    window.document.body.textContent = '非公開の本文';
    const read = () => readPageMetadata(window.document as unknown as Document);
    assert.deepEqual({ ...read() }, { title: '文書タイトル', url, text: '' });
    window.document.head.innerHTML =
      '<meta property="og:title" content="見出し"><meta property="og:description" content="概要">';
    assert.deepEqual({ ...read() }, { title: '見出し', url, text: '概要' });
    window.document.head.innerHTML += '<meta name="description" content="  検索できる概要  ">';
    assert.equal(read().text, '検索できる概要');
  } finally {
    await window.happyDOM.close();
  }
});

test('page metadata prefers publication to changes, and scopes structured dates to this page', async () => {
  const window = new Window({ url });
  try {
    const doc = window.document;
    const read = () =>
      readPageMetadata(doc as unknown as Document)
        .publicationDates?.map(publicationDate)
        .find(Boolean);
    const graph = [
      { '@type': 'NewsArticle', url: 'https://other.example/', datePublished: '2022-01-02' },
      { '@type': 'Comment', datePublished: '2026-03-04' },
      {
        '@type': 'BlogPosting',
        mainEntityOfPage: { '@id': url + '#article' },
        datePublished: '2025-06-09T11:45:13+09:00',
        dateModified: '2026-03-02',
      },
    ];
    doc.head.innerHTML =
      '<meta property="article:modified_time" content="2026-01-01">' +
      '<script type="application/ld+json">{bad json</script>' +
      '<script type="application/ld+json">' +
      JSON.stringify([{ '@graph': graph }]) +
      '</script>';
    doc.body.innerHTML = '<time datetime="2018-07-07"></time>';
    assert.equal(read(), '2025-06-09T02:45:13.000Z');
    doc.head.innerHTML += '<meta property="article:published_time" content="2023-02-29">';
    assert.equal(read(), '2025-06-09T02:45:13.000Z');
    doc.head.querySelector('meta[property="article:published_time"]')!.setAttribute('content', '2024-02-29');
    assert.equal(read(), '2024-02-29');
    doc.head.innerHTML =
      '<script type="application/ld+json">{"@type":"WebPage","mainEntity":{"@type":"Article","datePublished":"2025-01-02"}}</script>';
    assert.equal(read(), '2025-01-02');
    doc.head.innerHTML = '<meta name="dateModified" content="2026-10-02">';
    doc.body.innerHTML += '<time class="updated" datetime="2026-10-02"></time>';
    assert.equal(read(), undefined);
    doc.body.innerHTML += '<time itemprop="datePublished" datetime="2024-12-12"></time>';
    assert.equal(read(), '2024-12-12');
    doc.body.innerHTML += '<time class="published" datetime="2025-12-12"></time>';
    assert.equal(read(), undefined, 'do not guess which article on a listing is the bookmark');
  } finally {
    await window.happyDOM.close();
  }
});

test('an X permalink bookmark only takes its own post date, not the first reply', async () => {
  const window = new Window({ url: post.url + '?s=20' });
  try {
    window.document.body.innerHTML =
      '<a href="/b/status/543"><time datetime="2025-10-02"></time></a>' +
      '<a href="/a/status/6789001"><time datetime="2025-10-01T12:45:06Z"></time></a>';
    assert.deepEqual(readPageMetadata(window.document as unknown as Document).publicationDates, [
      '2025-10-01T12:45:06Z',
    ]);
  } finally {
    await window.happyDOM.close();
  }
});

test('calendar dates, explicit offsets and local times retain their precision, invalid dates are ignored', async () => {
  assert.equal(publicationDate('2024-02-29'), '2024-02-29');
  assert.equal(publicationDate('2026-10-21 14:55'), '2026-10-21T14:55');
  assert.equal(publicationDate('2025-05-03T00:15:00+0900'), '2025-05-02T15:15:00.000Z');
  for (const invalid of ['2025-02-29', '2026-02-30T15:45:21Z', '2025-01-01T25:00Z', '2023', 'invalid', 123]) {
    assert.equal(publicationDate(invalid), undefined);
  }
  assert.equal((await createBookmark({ ...draft, postedAt: '2025-02-29' })).postedAt, undefined);
});

test('mixed publication sort orders posts and articles together with undated items always last', async () => {
  const page = await createBookmark({ ...draft, postedAt: '2018-12-02' });
  const newer = { ...post, id: '11111', postedAt: '2025-11-01T03:00:00.000Z' };
  const missing = { ...page, id: 'no-date', postedAt: undefined, savedAt: '2024-01-01T00:00:00.000Z' };
  const items = [post, page, missing, newer];
  assert.deepEqual(filterPosts(items, { sort: 'posted-desc' }), [newer, page, post, missing]);
  assert.deepEqual(filterPosts(items, { sort: 'posted-asc' }), [page, newer, missing, post]);
  assert.deepEqual(filterPosts(items, { sort: 'saved-asc' })[0], missing);
  const sameDay = { ...newer, postedAt: new Date('2018-12-02T01:00').toISOString() };
  assert.deepEqual(filterPosts([sameDay, page], { sort: 'posted-asc' }), [page, sameDay]);
});

test('search includes the full description, domain, title and tags with positive and negative terms', async () => {
  const page = { ...(await createBookmark(draft)), tags: ['技術'] };
  const tagged = { ...post, tags: ['x.com'] };
  const posts = [tagged, page];
  assert.deepEqual(filterPosts(posts, { text: '技術記事 example.com abc 分かち -機械', tags: ['技術'] }), [
    page,
  ]);
  assert.deepEqual(filterPosts(posts, { text: '記事 -分かち' }), [tagged]);
  assert.deepEqual(filterPosts(posts, { kind: 'all', text: '分かち' }), [page]);
  assert.deepEqual(filterPosts(posts, { tags: ['x.com'] }), [tagged]);
  assert.deepEqual(filterPosts(posts, { kind: 'links' }), [tagged]);
  assert.deepEqual(filterPosts(posts, { kind: 'text' }), []);
});

test('X media filters match each actual attachment once, ignoring a video poster', () => {
  const image = { type: 'image' as const, url: 'https://example.com/picture.jpg' };
  const video = { type: 'video' as const, url: post.url, previewUrl: image.url };
  const photo = { ...post, id: '1', media: [image, image] };
  const clip = { ...post, id: '2', media: [video] };
  const both = { ...post, id: '3', media: [video, image], links: [] };
  const items = [photo, clip, both, post];
  assert.deepEqual(filterPosts(items, { kind: 'image' }), [photo, both]);
  assert.deepEqual(filterPosts(items, { kind: 'video' }), [clip, both]);
  assert.deepEqual(filterPosts(items, { kind: 'text' }), []);
  assert.deepEqual(filterPosts(items, { kind: 'links' }), [photo, clip, post]);
});

test('URL associations are bidirectional, ignore tracking and duplicates but preserve functional query strings', async () => {
  const page = await createBookmark(draft);
  const other = await createBookmark({ ...draft, url: 'https://example.com/guide?chapter=2' });
  const related = relatedItems([post, page, other]);
  assert.deepEqual(related.get(post.id), [page]);
  assert.deepEqual(related.get(page.id), [post]);
  assert.equal(related.has(other.id), false);
  assert.deepEqual(
    relatedItems([{ ...post, links: [url + '&utm_medium=post'] }, page])
      .get(page.id)
      ?.map((p) => p.id),
    [post.id],
  );
  assert.equal(relatedItems([post, { ...page, deletedAt: page.savedAt }]).size, 0);
});

test('URL and ID validation keep bookmark writes separate from X records', async () => {
  const page = await createBookmark(draft);
  assert.match(page.id, /^web-[a-f0-9]{64}$/);
  assert.throws(() => normalizePost({ ...page, id: post.id }));
  assert.throws(() => normalizePost({ ...page, id: '../bad' }));
  await assert.rejects(mergeRemote({ ...page, url: 'https://other.example/' }));
  for (const bad of [
    'javascript:alert(1)',
    'file:///C:/test',
    'https://user:pw@example.com/',
    'about:blank',
  ]) {
    await assert.rejects(createBookmark({ ...draft, url: bad }));
  }
});

test('saving the same URL fills missing metadata and preserves edits, tags and original dates', async () => {
  const first = await saveBookmark({
    ...draft,
    url: 'https://EXAMPLE.com/guide?chapter=1',
    title: '',
    text: '',
  });
  assert.equal(first.title, 'example.com');
  await updateTags([first.id], ['メモ']);
  const captured = await saveBookmark(draft);
  assert.equal(captured.id, first.id);
  assert.equal(captured.text, draft.text);
  await assert.rejects(saveBookmark(draft, 'new'));
  await saveBookmark({ ...draft, text: '編集した概要', title: '手動のタイトル' }, 'edit');
  const dated = await saveBookmark({ ...draft, postedAt: '2025-04-11T16:42:58+09:00' });
  assert.equal(dated.postedAt, '2025-04-11T07:42:58.000Z');
  assert.deepEqual(await saveBookmark(draft), dated);
  const edited = await saveBookmark({ ...draft, text: dated.text, title: dated.title }, 'edit');
  assert.equal(edited.postedAt, dated.postedAt);
  const again = await saveBookmark({ ...draft, postedAt: '2026-01-01' });
  assert.equal(again.postedAt, dated.postedAt);
  assert.equal(again.title, '手動のタイトル');
  assert.equal(again.text, '編集した概要');
  assert.equal(again.savedAt, first.savedAt);
  assert.deepEqual(again.tags, ['メモ']);
  const corrected = await saveBookmark({ ...draft, postedAt: '2024-12-12' }, 'edit');
  assert.equal(corrected.postedAt, '2024-12-12');
  assert.equal((await saveBookmark({ ...draft, postedAt: '' }, 'edit')).postedAt, undefined);
  await removePosts([again.id]);
  await assert.rejects(saveBookmark(draft, 'edit'));
  assert.equal(await mergeRemote(again), false);
  assert.equal(
    (await listPosts()).some((p) => p.id === first.id),
    false,
  );
  assert.equal((await saveBookmark(draft)).id, first.id);
});

test('mixed JSON / CSV restore page URL, title, multiline text and tags, with unsupported rows skipped', async () => {
  const page = {
    ...(await createBookmark({ ...draft, text: '段落,\n続き', postedAt: '2025-05-04' })),
    tags: ['後で 読む'],
  };
  const timed = await createBookmark({
    ...draft,
    url: url + '&part=2',
    postedAt: '2025-03-01T09:30:57+09:00',
  });
  const undated = await createBookmark({ ...draft, url: url + '&part=3' });
  for (const [format, encode] of [
    ['csv', exportCSV],
    ['json', exportJSON],
  ] as const) {
    const result = parseImport(encode([post, page, timed, undated]), format);
    assert.equal(result.skipped, 0);
    assert.equal(result.posts[0].id, post.id);
    assert.deepEqual(result.posts.slice(1), [page, timed, undated]);
  }
  assert.equal(
    (await importData(exportJSON([{ ...page, url: 'https://other.example/' }]), 'json')).skipped,
    1,
  );
});
