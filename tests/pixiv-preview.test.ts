import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { createBookmark } from '../src/lib/bookmark';
import { sharedCard } from '../src/lib/mcp-scope';
import { normalizePixivWork, pixivPreviewUrls, pixivWorkFromPage, readPixivWork } from '../src/lib/pixiv';

const url = 'https://www.pixiv.net/artworks/123';
const shared = 'https://embed.pixiv.net/artwork.php?illust_id=123';
const decorated = 'https://embed.pixiv.net/decorate.php?illust_id=123';
const small =
  'https://i.pximg.net/c/600x1200_90_webp/img-master/img/2026/01/01/12/00/00/123_p0_master1200.jpg';
const master = small.replace('c/600x1200_90_webp/', '');
const original = master.replace('/img-master/', '/img-original/').replace('_master1200.jpg', '.png');
const square = small.replace('600x1200_90_webp', '250x250_80_a2').replace('_master1200', '_square1200');

test('pixivの作品画面で表示した1枚目の画像を共有用のメタ画像より優先する', async (t) => {
  const win = new Window({ url, settings: { enableImageFileLoading: false } });
  t.after(() => win.happyDOM.close());
  const doc = win.document as unknown as Document;
  doc.head.innerHTML = `<meta property="og:image" content="${decorated}"><meta name="twitter:image" content="${small}">`;
  doc.body.innerHTML = `<main><figure><picture><source srcset="${master}"><img src="${square}"></picture>
    <figcaption><h1>朝焼け</h1></figcaption></figure></main>`;
  const before = doc.body.innerHTML;
  const chosen = master.replace('2026/01/01', '2024/02/29');
  // pictureの選択結果はブラウザが決定する。未選択のsrcsetや代替srcより優先する。
  Object.defineProperty(doc.querySelector('img')!, 'currentSrc', { value: chosen });
  const page = readPixivWork(url, doc);
  assert.deepEqual(page?.previews, [decorated, small]);
  assert.deepEqual(pixivWorkFromPage(url, page), { title: '朝焼け', previewUrl: chosen });
  assert.equal(doc.body.innerHTML, before);
  assert.equal(pixivWorkFromPage(url, { ...page, previewUrl: original })?.previewUrl, decorated);
  assert.equal(pixivWorkFromPage(url, { ...page, previewUrl: chosen + '?secret' })?.previewUrl, decorated);
});

test('表示中の原寸リンクや正方形画像からは同じ作品の縮小画像URLだけを返す', async (t) => {
  const win = new Window({ url, settings: { enableImageFileLoading: false } });
  t.after(() => win.happyDOM.close());
  const doc = win.document as unknown as Document;
  for (const tag of [
    `<img src="${master}">`,
    `<img src="${small}">`,
    `<figure><picture><img src="${square}"></picture></figure>`,
    `<figure><a href="${original}">原寸</a></figure>`,
    `<a href="${original}"><img src="${small}"></a>`,
    `<figure><img src="${original}"></figure>`,
  ]) {
    doc.body.innerHTML = `<main>${tag}</main>`;
    const page = readPixivWork(url, doc);
    assert.equal(page?.previewUrl, master, tag);
    assert.deepEqual(pixivWorkFromPage(url, page), { previewUrl: master });
    assert.doesNotMatch(JSON.stringify(page), /img-original|square1200/);
  }
});

test('異なる投稿や日時、不正な画像パス・署名付きの画像から縮小URLを組み立てない', async (t) => {
  const win = new Window({ url, settings: { enableImageFileLoading: false } });
  t.after(() => win.happyDOM.close());
  const doc = win.document as unknown as Document;
  doc.head.innerHTML = `<meta property="og:image" content="${shared}">`;
  for (const src of [
    original.replace('123_p0', '1234_p0'),
    master.replace('123_p0', '0123_p0'),
    original.replace('_p0', '_p1'),
    original.replace('2026/01/01', '2025/02/29'),
    square.replace('12/00/00', '24/00/00'),
    master.replace('12/00/00', '12/60/00'),
    original.replace('https:', 'http:'),
    master.replace('.net/', '.net.evil.example/'),
    master.replace('.net/', '.net/../'),
    original.replace('i.pximg.net', 'user@i.pximg.net'),
    original.replace('img-original', 'img-master'),
    square.replace('img-master', 'img-original'),
    square.replace('250x250_80_a2', 'unknown'),
    original + '?token=secret',
    master + '?signed=1',
    square + '#private',
  ]) {
    doc.body.innerHTML = `<main><figure><img src="${src}"><a href="${src}">原寸</a></figure></main>`;
    const page = readPixivWork(url, doc);
    assert.equal(page?.previewUrl, undefined, src);
    assert.equal(pixivWorkFromPage(url, page)?.previewUrl, shared, src);
  }
});

test('コメント、関連作品、作者欄、非表示、別の作品と混在したリンクは作品の表紙にしない', async (t) => {
  const win = new Window({ url, settings: { enableImageFileLoading: false } });
  t.after(() => win.happyDOM.close());
  const doc = win.document as unknown as Document;
  const img = `<img src="${master}">`;
  for (const body of [
    `<div id="comments">${img}</div>`,
    `<div data-ga4-label="recommend_works">${img}</div>`,
    `<a href="/users/123">${img}</a>`,
    `<aside>${img}</aside>`,
    `<section hidden>${img}</section>`,
    `<div aria-hidden="true">${img}</div>`,
    `<figure style="display: none">${img}</figure>`,
    `<div style="opacity: 0">${img}</div>`,
    `<div data-illust-id="456"><figure data-artwork-id="123">${img}</figure></div>`,
    `<a href="${original.replace('123_p0', '456_p0')}">${img}</a>`,
    `<a href="${original}"><img src="${master.replace('_p0', '_p1')}"></a>`,
    `<a href="${original}"><img hidden src="${master}"></a>`,
    `<a href="${original}"><img src="${master.replace('2026/', '2025/')}"></a>`,
    `<picture><source srcset="${master}"><img src="about:blank"></picture>`,
  ]) {
    doc.body.innerHTML = `<main>${body}</main>`;
    assert.equal(readPixivWork(url, doc)?.previewUrl, undefined, body);
  }
  const novel = 'https://www.pixiv.net/novel/show.php?id=123';
  win.happyDOM.setURL(novel);
  doc.body.innerHTML = `<main>${img}</main>`;
  assert.equal(readPixivWork(novel, doc)?.previewUrl, undefined);
});

test('pixiv prefers the current work’s Open Graph image, even if Twitter metadata comes first', async () => {
  const win = new Window({ url });
  try {
    const doc = win.document as unknown as Document;
    const read = () => pixivWorkFromPage(url, readPixivWork(url, doc));
    doc.head.innerHTML = `<meta name="twitter:image" content="${small}">
      <meta property="og:image" content="${shared}4">
      <meta property="og:image" content="${decorated}">`;
    assert.deepEqual(read(), { previewUrl: decorated, coverSource: small });
    doc.head.innerHTML = `<meta property="twitter:image:src" content="${small}">`;
    assert.deepEqual(read(), { previewUrl: small });
    doc.head.innerHTML += `<link rel="canonical" href="${url}4">`;
    assert.equal(read(), undefined);
  } finally {
    await win.happyDOM.close();
  }
});

test('pixivの共有画像は当該作品のメタタグに限り10桁のmdateを除いて保存する', async () => {
  const win = new Window({ url });
  try {
    const doc = win.document as unknown as Document;
    const read = (src: string) => {
      doc.head.innerHTML = `<meta property="og:image" content="${src}">
        <meta name="twitter:image" content="${small}">`;
      return pixivWorkFromPage(url, readPixivWork(url, doc))?.previewUrl;
    };
    const date = '&mdate=1700000000';
    assert.equal(read(decorated + date), decorated);
    assert.deepEqual(pixivPreviewUrls('123', read(decorated + date)), [decorated, shared]);

    // 同期や復元から入るURL、別作品や署名付きの候補の許可範囲は変更しない。
    assert.equal(normalizePixivWork(url, { previewUrl: decorated + date }), undefined);
    for (const src of [
      decorated + '4' + date,
      shared + date,
      decorated + '&mdate=12345',
      decorated + '&mdate=170000000x',
      decorated + date + date,
      decorated + date + '&token=secret',
      decorated + '&sig=secret' + date,
      decorated + date + '#fragment',
      decorated.replace('.net/', '.net.invalid/') + date,
    ])
      assert.equal(read(src), small, src);
  } finally {
    await win.happyDOM.close();
  }
});

test('pixiv accepts only the matching preview, with one distinct fallback for old or unavailable URLs', () => {
  assert.deepEqual(pixivPreviewUrls('123'), [shared]);
  assert.deepEqual(pixivPreviewUrls('123', shared), [shared]);
  assert.deepEqual(pixivPreviewUrls('123', decorated), [decorated, shared]);
  assert.deepEqual(pixivPreviewUrls('123', small), [small, shared]);
  assert.deepEqual(pixivPreviewUrls('123&other=4'), []);
  for (const previewUrl of [
    shared + '4',
    shared + '&token=test',
    shared.replace('https:', 'http:'),
    shared.replace('.net/', '.net.invalid/'),
    small.replace('_p0_', '_p1_'),
    small.replace('img-master', 'img-original'),
    small + '?token=test',
    'data:image/png;base64,AA==',
  ]) {
    assert.deepEqual(normalizePixivWork(url, { author: '絵描き', previewUrl }), { author: '絵描き' });
    assert.deepEqual(pixivPreviewUrls('123', previewUrl), [shared]);
  }
  assert.equal(
    normalizePixivWork('https://www.pixiv.net/novel/show.php?id=123', { previewUrl: shared }),
    undefined,
  );
});

test('display-only pixiv URLs stay out of AI exports, including when sharing images', async () => {
  const pixiv = { author: '絵描き', previewUrl: decorated, coverSource: small };
  const card = await createBookmark({ url, title: '絵', text: '', pixiv });
  for (const images of [false, true]) {
    const copy = sharedCard(card, { images, memos: true });
    assert.ok(copy?.kind === 'bookmark');
    assert.deepEqual(copy.pixiv, { author: '絵描き' });
    assert.equal(card.pixiv?.previewUrl, decorated);
    assert.equal(card.pixiv?.coverSource, small);
  }
});
