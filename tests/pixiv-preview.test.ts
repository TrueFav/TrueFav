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

test('pixiv prefers the current work’s Open Graph image, even if Twitter metadata comes first', async () => {
  const win = new Window({ url });
  try {
    const doc = win.document as unknown as Document;
    const read = () => pixivWorkFromPage(url, readPixivWork(url, doc));
    doc.head.innerHTML = `<meta name="twitter:image" content="${small}">
      <meta property="og:image" content="${shared}4">
      <meta property="og:image" content="${decorated}">`;
    assert.deepEqual(read(), { previewUrl: decorated });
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
  const pixiv = { author: '絵描き', previewUrl: decorated };
  const card = await createBookmark({ url, title: '絵', text: '', pixiv });
  for (const images of [false, true]) {
    const copy = sharedCard(card, { images, memos: true });
    assert.ok(copy?.kind === 'bookmark');
    assert.deepEqual(copy.pixiv, { author: '絵描き' });
    assert.equal(card.pixiv?.previewUrl, decorated);
  }
});
