import { test } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { Window } from 'happy-dom';
import { createBookmark } from '../src/lib/bookmark';
import { isolatedMetadata } from './isolated-metadata';
import { attached } from './image-fixture';
import { firstPublication } from '../src/lib/publication';
import { filterPosts, tagSuggestions } from '../src/lib/query';
import {
  commitReview,
  listPending,
  listPosts,
  markSynced,
  mergeRemote,
  removePosts,
  saveBookmark,
  updateAnnotations,
} from '../src/lib/repository';
import { fillSavedNico } from '../src/integrations/niconico/revisit';
import { authorProfile, postAuthor } from '../src/lib/post-details';
import { exportCSV, exportJSON, parseImport } from '../src/lib/transfer';
import { normalizeBookmark } from '../src/lib/validation';
import { demoPosts } from '../src/ui/demo';

const movie = 'https://www.nicovideo.jp/watch/sm714032';
const drawing = 'https://seiga.nicovideo.jp/seiga/im714032';

// Recreate the isolated-world function without imports or module state.
async function capture(url: string, body: string, head = '', includeTags = true, thumbnail = false) {
  const win = new Window({ url, settings: { disableJavaScriptEvaluation: true } });
  try {
    win.document.head.innerHTML = head;
    win.document.body.innerHTML = body;
    return isolatedMetadata(win.document, includeTags, thumbnail);
  } finally {
    await win.happyDOM.close();
  }
}

test('Nico bylines only use the current work and a verified account link', async () => {
  const body =
    '<main><aside><a href="/user/22">おすすめ</a></aside>' +
    '<div class="comment"><a href="/user/12">返信した人</a></div>' +
    '<div data-video-id="sm300"><a rel="author" href="/user/555">別の作品</a></div>' +
    '<a href="https://evil.example/user/77" rel="author">別サイト</a>' +
    '<div data-anchor="watch-video-owner"><a href="/user/131?ref=watch">夜の鍵盤</a></div></main>';
  const video = await capture(movie, body);
  assert.deepEqual(video.nicoAuthor, { name: '夜の鍵盤', id: '131' });
  assert.equal((await capture(movie, body, '', false)).nicoAuthor, undefined);
  assert.equal(
    (await capture(movie, body, '<link rel="canonical" href="/watch/sm99">')).nicoAuthor,
    undefined,
  );
  assert.equal((await capture('https://www.nicovideo.jp/mylist/13', body)).nicoAuthor, undefined);
  assert.equal((await capture('https://other.example/watch/sm714032', body)).nicoAuthor, undefined);
  const multiple = '<main><a rel="author" href="/user/11">A</a><a rel="author" href="/user/12">B</a></main>';
  assert.equal((await capture(movie, multiple)).nicoAuthor, undefined);
  assert.equal(
    (await capture(movie, '<main><p><a href="/user/11">紹介した人</a></p></main>')).nicoAuthor,
    undefined,
  );
  assert.deepEqual((await capture(movie, '<span data-anchor="video-owner-name">演奏者</span>')).nicoAuthor, {
    name: '演奏者',
  });
  const mobile = await capture(
    movie.replace('www.', 'sp.'),
    body,
    '<link rel="canonical" href="' + movie + '">',
  );
  assert.deepEqual(mobile.nicoAuthor, video.nicoAuthor);
  const illust = await capture(
    drawing,
    '<div class="user_info"><a href="/user/illust/345"><strong>水彩の人</strong>さん</a></div>',
  );
  assert.deepEqual(illust.nicoAuthor, { name: '水彩の人', id: '345' });
  assert.equal(authorProfile(await createBookmark(illust)), 'https://seiga.nicovideo.jp/user/illust/345');
});

test('静画のログイン前の作品欄から投稿日時を読み、投稿者と一致した作品一覧だけをリンクする', async () => {
  const crumb = (id: string, name = '水彩の人') =>
    `<ul class="sg_pankuzu"><li><a href="/user/illust/${id}">${name}&nbsp;さんのイラスト</a></li></ul>`;
  const fields = `<div id="login_im"><table id="illust_area"><tr><td>
      <div class="lg_txt_illust">投稿者：<strong>水彩の人</strong>&nbsp;さん</div>
      <div class="lg_txt_illust">説明：<strong>別の人</strong><a href="/user/illust/222">協力者</a></div>
      <div class="lg_txt_date">2021年11月30日 15:44:11 投稿</div>
    </td></tr></table></div>`;
  const body = crumb('123') + fields + crumb('123');
  const result = await capture(drawing, body);
  assert.deepEqual(result.nicoAuthor, { name: '水彩の人', id: '123' });
  assert.equal(firstPublication(result.publicationDates), '2021-11-30T15:44:11');
  assert.equal(result.text, '');
  assert.equal((await capture(drawing, body, '', false)).nicoAuthor, undefined);
  assert.equal((await capture(drawing, crumb('123'))).nicoAuthor, undefined);
  for (const extra of [
    crumb('1', '別の人'),
    crumb('1') + crumb('2'),
    crumb('1').replace('/user/', 'https://example.org/user/'),
  ])
    assert.deepEqual((await capture(drawing, fields + extra)).nicoAuthor, { name: '水彩の人' });
  const stale = await capture(drawing, body, '<link rel="canonical" href="/seiga/im222">');
  assert.equal(stale.nicoAuthor, undefined);
  assert.equal(stale.publicationDates, undefined);
  assert.equal((await capture(movie, body)).nicoAuthor, undefined);
  assert.equal((await capture(movie, body)).publicationDates, undefined);
});

test('Nico accepts an unambiguous work author without collecting descriptions or arbitrary URLs', async () => {
  const record = {
    '@type': 'VideoObject',
    url: movie,
    author: { name: 'ピアノ教室', url: 'https://ch.nicovideo.jp/ch543' },
  };
  const head =
    '<script type="application/ld+json">' +
    JSON.stringify([record, { ...record, url: movie + '2', author: '別人' }]) +
    '</script>';
  const info = await capture(movie, '', head);
  assert.deepEqual(info.nicoAuthor, { name: 'ピアノ教室', id: 'ch543' });
  assert.equal(info.text, '');
  assert.equal(authorProfile(await createBookmark(info)), 'https://ch.nicovideo.jp/ch543');
  const meta = await capture(movie, '', '<meta name="author" content="ピアノの先生">');
  assert.deepEqual(meta.nicoAuthor, { name: 'ピアノの先生' });
  assert.equal(authorProfile(await createBookmark(meta)), undefined);
  assert.equal(normalizeBookmark({ ...info, url: 'https://example.org/' }).nicoAuthor, undefined);
  for (const id of ['javascript:bad', '4/../6', 'https://other.example', '0', 'ch543']) {
    const entry = await createBookmark({ url: drawing, title: '', text: '', nicoAuthor: { name: '人', id } });
    assert.deepEqual(entry.nicoAuthor, { name: '人' });
    assert.equal(authorProfile(entry), undefined);
  }
});

test('Nico review, edits, Cloud, CSV and JSON keep bylines independent from personal names', async () => {
  const draft = { url: movie + '1', title: 'テスト動画', text: '', nicoAuthor: { name: '作者A', id: '148' } };
  const preview = await saveBookmark(draft, 'capture', undefined, 'like', undefined, true);
  assert.equal(postAuthor(preview), '作者A');
  await commitReview(preview, {});
  const saved = (await listPosts()).find((p) => p.id === preview.id)!;
  assert.deepEqual(filterPosts([saved], { text: '作者A' }), [saved]);
  await updateAnnotations(saved.id, { authorOverride: '自分の呼び名' });
  const edited = await saveBookmark({ url: draft.url, title: '編集', text: '' }, 'edit');
  const repeat = await saveBookmark({ url: draft.url, title: '', text: '' });
  assert.equal(repeat.updatedAt, edited.updatedAt);
  assert.equal(postAuthor(repeat), '自分の呼び名');
  assert.equal(authorProfile(repeat), 'https://www.nicovideo.jp/user/148');
  for (const [format, encode] of [
    ['json', exportJSON],
    ['csv', exportCSV],
  ] as const)
    assert.deepEqual(parseImport(encode([repeat]), format).posts, [repeat]);
  assert.deepEqual(
    (await listPending()).find((p) => p.id === saved.id),
    repeat,
  );
  await removePosts([saved.id]);
});

test('静画は同じ作品の共有用画像、構造化データ、作品欄だけを候補にし、署名や原画は読まない', async () => {
  const image = 'https://lohas.nicoseiga.jp/thumb/714032i';
  const read = async (head: string, body = '', url = drawing) =>
    (await capture(url, body, head, false, true)).seigaThumbnails;
  const meta = `<meta property="og:image" content="${image}">`;
  const signed = `<meta property="og:image" content="${image}?sig=private">`;
  const card = `<meta name="twitter:image" content="${image}">`;
  assert.deepEqual(await read(signed + card, '', drawing + '?ref=home'), [image]);
  assert.deepEqual(await read(meta + card), [image]);
  assert.deepEqual(await read(meta.replace('714032', '714033') + card), [image]);
  assert.equal((await capture(drawing, '', meta)).seigaThumbnails, undefined);
  assert.equal(await read(meta + '<link rel="canonical" href="/seiga/im3">'), undefined);
  for (const page of [movie, drawing.replace('/seiga/im', '/tag/im'), drawing.replace('https:', 'http:')])
    assert.equal(await read(meta, '', page), undefined);

  const node = (url: string) =>
    '<script type="application/ld+json">' +
    JSON.stringify({ '@type': 'VisualArtwork', url, thumbnailUrl: [image] }) +
    '</script>';
  assert.deepEqual(await read(node(drawing)), [image]);
  assert.equal(await read(node(drawing + '1')), undefined);

  const preview = `<img data-src="${image.slice(6)}">`;
  assert.deepEqual(await read('', `<div id="illust_image">${preview}</div>`), [image]);
  assert.deepEqual(await read('', `<div id="login_im"><div id="illust_area">${preview}</div></div>`), [
    image,
  ]);
  assert.equal(await read('', `<aside id="illust_image">${preview}</aside>`), undefined);
  assert.equal(await read('', `<div data-illust-id="34" id="illust_image">${preview}</div>`), undefined);
  assert.equal(await read(signed + meta.replace('/thumb/', '/priv/'), `<main>${preview}</main>`), undefined);
});

test('静画の再訪では未設定の画像、投稿者、日付だけを補い、作品タグや手動解除を保つ', async () => {
  const signal = new AbortController().signal;
  const url = drawing + '2';
  const info = {
    nicoAuthor: { name: '花の人', id: '31' },
    postedAt: '2026-07-01',
    nicoTags: ['新しいタグ'],
    pageImage: 'https://lohas.nicoseiga.jp/thumb/7140322i',
  };
  let reads = 0;
  const read = async () => {
    reads++;
    return info;
  };
  await fillSavedNico(url, read, signal);
  assert.equal(reads, 0);
  const first = await saveBookmark({ url, title: '花', text: '', nicoTags: ['元のタグ'] });
  await markSynced(first.id, first.updatedAt);
  await fillSavedNico(url + '?ref=home', read, signal);
  await fillSavedNico(url, read, signal);
  assert.equal(reads, 1);
  const filled = (await listPending()).find((p) => p.id === first.id);
  assert.ok(filled?.kind === 'bookmark');
  assert.equal(filled.savedAt, first.savedAt);
  assert.equal(filled.postedAt, info.postedAt);
  assert.equal(filled.pageImage, info.pageImage);
  assert.deepEqual(filled.nicoTags, first.nicoTags);
  assert.deepEqual(filled.nicoAuthor, info.nicoAuthor);
  const cleared = await saveBookmark({
    url: drawing + '3',
    title: '絵',
    text: '',
    authorOverride: '',
    postedAt: info.postedAt,
    pageImage: '',
  });
  await fillSavedNico(cleared.url, read, signal);
  assert.equal(reads, 1);
  const deleted = await saveBookmark({ url: drawing + '4', title: '削除', text: '' });
  await fillSavedNico(
    deleted.url,
    async () => {
      await removePosts([deleted.id]);
      return info;
    },
    signal,
  );
  assert.equal(
    (await listPosts()).some((p) => p.id === deleted.id),
    false,
  );
  await removePosts([cleared.id, first.id]);
});

test('静画の再訪中に追加された添付を優先し、別作品の画像や手動で外した画像を補わない', async (t) => {
  const signal = new AbortController().signal;
  const url = drawing + '5';
  const pageImage = 'https://lohas.nicoseiga.jp/thumb/7140325i';
  const card = await saveBookmark({
    url,
    title: '手動のタイトル',
    text: '',
    postedAt: '2026-01-01',
    nicoAuthor: { name: '水彩の人', id: '345' },
  });
  t.after(() => removePosts([card.id]));
  await markSynced(card.id, card.updatedAt);
  await fillSavedNico(url, async () => ({ pageImage: pageImage.replace('7140325', '714032') }), signal);
  assert.ok(!(await listPending()).some((p) => p.id === card.id));
  await fillSavedNico(
    url,
    async () => {
      await updateAnnotations(card.id, { attachments: attached() });
      return { pageImage };
    },
    signal,
  );
  await fillSavedNico(url, async () => assert.fail(), signal);
  const updated = (await listPosts()).find((p) => p.id === card.id);
  assert.ok(updated?.kind === 'bookmark' && updated.attachments);
  assert.equal(updated.pageImage, undefined);
  await updateAnnotations(card.id, { attachments: { images: [] } });
  await fillSavedNico(url, async () => assert.fail(), signal);
});

test('Nico watch captures ordered work tags alongside dates and skips unrelated links', async () => {
  const head =
    '<link rel="canonical" href="' +
    movie +
    '"><meta property="video:release_date" content="2026-06-07">' +
    '<meta property="video:tag" content="以前のタグ"><meta name="keywords" content="汎用キーワード">';
  const body =
    '<main data-video-id="sm714032"><div data-anchor="watch-video-tags">' +
    '<a href="/tag/作業用BGM?ref=watch">作業用BGM</a><a href="/tag/C%23">C#</a><a href="/tag/C%23">C#</a>' +
    '<a href="https://other.example/tag/別サイト">別サイト</a><a href="/tag/%FF">不正</a></div>' +
    '<aside><a href="/tag/広告">広告</a></aside><div class="comment"><a href="/tag/コメント">コメント</a></div>' +
    '<div class="description"><a href="/tag/説明">説明</a></div><div class="VideoCard"><a href="/tag/おすすめ">おすすめ</a></div>' +
    '<div data-video-id="sm123"><a href="/tag/別作品">別作品</a></div></main>';
  const result = await capture(movie + '?ref=home', body, head);
  assert.deepEqual(result.nicoTags, ['作業用BGM', 'C#']);
  assert.deepEqual(result.publicationDates, ['2026-06-07']);
  assert.equal(result.text, '');
  assert.equal((await capture(movie, body, head, false)).nicoTags, undefined);
  assert.equal((await capture(movie, body, head.replace('sm714032', 'sm100'))).nicoTags, undefined);
  assert.equal((await capture(movie.replace('/watch/', '/mylist/'), body)).nicoTags, undefined);
});

test('Seiga accepts numeric owner IDs and rejects other illustrations and unscoped tags', async () => {
  const body =
    '<div id="tag_area" data-illust-id="714032"><a href="/tag/絵?target=illust">絵</a>' +
    '<a href="/tag/背景">背景</a><span data-illust-id="345"><a href="/tag/別の絵">別の絵</a></span></div>' +
    '<a href="/tag/サイト共通">サイト共通</a>';
  assert.deepEqual((await capture(drawing, body)).nicoTags, ['絵', '背景']);
  assert.equal(
    (await capture(drawing.replace('seiga.nicovideo.jp', 'example.org'), body)).nicoTags,
    undefined,
  );
});

test('Nico metadata fallback requires tag metadata or structured data for this specific work', async () => {
  const head =
    '<meta name="keywords" content="無関係"><script type="application/ld+json">' +
    JSON.stringify([
      { '@type': 'VideoObject', url: movie + '9', keywords: '別の作品' },
      { '@type': 'VideoObject', url: movie, keywords: '楽器, 音楽, 楽器' },
    ]) +
    '</script>';
  assert.deepEqual((await capture(movie, '', head)).nicoTags, ['楽器', '音楽']);
  assert.deepEqual((await capture(movie, '', '<meta property="video:tag" content="ピアノ">')).nicoTags, [
    'ピアノ',
  ]);
  assert.equal((await capture(drawing, '', head)).nicoTags, undefined);
  assert.equal(normalizeBookmark({ url: 'https://example.org/', nicoTags: ['楽器'] }).nicoTags, undefined);
  assert.deepEqual(
    normalizeBookmark({ url: drawing, nicoTags: [' 雨 ', null, '雨', 'a'.repeat(101), ''] }).nicoTags,
    ['雨'],
  );
});

test('Nico tags stay independent of personal tags and refresh only on a successful re-save', async () => {
  const draft = { url: movie, title: '夜想曲', text: '' };
  const first = await saveBookmark({ ...draft, nicoTags: ['ピアノ', '夜'] }, 'capture', undefined, 'like');
  await updateAnnotations(first.id, { memo: '好き', tags: ['自分用'], authorOverride: '手書き' });
  const edited = await saveBookmark({ ...draft, title: '編集した題名', text: '感想', memo: '好き' }, 'edit');
  assert.deepEqual(edited.nicoTags, first.nicoTags);
  const repeat = await saveBookmark(draft, 'capture', undefined, 'like');
  assert.equal(repeat.updatedAt, edited.updatedAt);
  await markSynced(repeat.id, repeat.updatedAt);
  const next = await saveBookmark(
    { ...draft, nicoTags: ['楽曲', '作業用BGM'] },
    'capture',
    undefined,
    'like',
  );
  assert.ok(next.updatedAt > edited.updatedAt);
  assert.equal(next.savedAt, first.savedAt);
  assert.equal(next.title, '編集した題名');
  assert.equal(next.text, '感想');
  assert.equal(next.authorOverride, '手書き');
  assert.equal(next.memo, '好き');
  assert.deepEqual(next.nicoTags, ['楽曲', '作業用BGM']);
  assert.deepEqual(tagSuggestions([next]), ['自分用']);
  assert.deepEqual(filterPosts([next], { text: 'ピアノ' }), []);
  assert.deepEqual(filterPosts([next], { text: '作業用BGM' }), [next]);
  assert.deepEqual(filterPosts([next], { text: '作業用ｂｇｍ 好き -ピアノ' }), [next]);
  assert.deepEqual(
    (await listPending()).find((p) => p.id === next.id),
    next,
  );
  for (const [format, encode] of [
    ['json', exportJSON],
    ['csv', exportCSV],
  ] as const) {
    assert.deepEqual(parseImport(encode([next]), format).posts, [next]);
  }
  const remote = {
    ...next,
    updatedAt: new Date(Date.parse(next.updatedAt) + 1000).toISOString(),
    nicoTags: ['同期済み'],
  };
  assert.equal(await mergeRemote(remote), true);
  assert.deepEqual(
    (await listPosts()).find((p) => p.id === next.id),
    remote,
  );
});

test('Exact work filters distinguish sites and My Tags while text searches across them', async () => {
  const data = { title: '作品', text: '', nicoTags: ['水彩'] };
  const video = await createBookmark({ ...data, url: 'https://nico.ms/sm714032' });
  const illust = await createBookmark({ ...data, url: drawing });
  const items = [video, illust];
  assert.deepEqual(filterPosts(items, { workTag: { site: 'niconico', name: '水彩' } }), [video]);
  assert.deepEqual(filterPosts(items, { workTag: { site: 'seiga', name: '水彩' } }), [illust]);
  assert.deepEqual(filterPosts(items, { workTag: { site: 'pixiv', name: '水彩' } }), []);
  assert.deepEqual(filterPosts(items, { tags: ['水彩'] }), []);
  assert.equal(filterPosts(items, { text: '#水彩' }).length, 2);
  for (const term of ['作業用BGM', '水彩画']) {
    const results = filterPosts(demoPosts(), { text: term });
    assert.equal(results.length, 1);
    const [item] = results;
    assert.ok(item.kind === 'bookmark' && item.nicoTags?.includes(term));
    assert.deepEqual(filterPosts([{ ...item, nicoTags: undefined }], { text: term }), []);
  }
});
