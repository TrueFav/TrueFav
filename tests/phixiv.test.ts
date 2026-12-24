import assert from 'node:assert/strict';
import { test } from 'node:test';
import { phixivImagePath, phixivLink, validPhixivImagePath } from '../src/lib/phixiv';
import type { Bookmark } from '../src/lib/types';
import { libraryRow } from '../src/lib/attachment-summary';
import { attached } from './image-fixture';

test('phixivは明示的に許可した場合だけ、pixivの作品番号だけで閲覧用リンクを作る', () => {
  const urls = [
    'https://www.pixiv.net/artworks/123?utm_source=example#top',
    'https://pixiv.net/zh-TW/artworks/123/',
    'https://m.pixiv.net/i/123?ref=private',
    'http://www.pixiv.net/member_illust.php?mode=medium&illust_id=123',
  ];
  for (const url of urls) {
    assert.deepEqual(phixivLink(url, undefined), {});
    assert.deepEqual(phixivLink(url, false), {});
    assert.deepEqual(phixivLink(url, true), { phixivUrl: 'https://www.phixiv.net/artworks/123' });
  }
});

test('作品以外や別ドメイン、曖昧なURLには閲覧用リンクを付けない', () => {
  for (const url of [
    undefined,
    'https://www.pixiv.net/users/123',
    'https://www.pixiv.net/novel/show.php?id=123',
    'https://www.pixiv.net/artworks/0',
    'https://www.pixiv.net/artworks/123/456',
    'https://www.pixiv.net/member_illust.php?illust_id=1&illust_id=2',
    'https://www.pixiv.net.example.org/artworks/123',
    'https://www.pixiv.net@example.org/artworks/123',
    'https://www.phixiv.net/artworks/123',
    'https://example.org/?url=https://www.pixiv.net/artworks/123',
  ]) {
    assert.deepEqual(phixivLink(url, true), {}, url);
  }
});

test('同じ作品の保存済み1枚目だけ、画像用の許可を得てphixivのURLにする', () => {
  const path = 'img-master/img/2025/09/01/12/34/56/123_p0_master1200.jpg';
  const url = 'https://www.pixiv.net/artworks/123?source=private#secret';
  const phixivUrl = 'https://www.phixiv.net/artworks/123';
  const previewUrl =
    'https://i.pximg.net/c/250x250_80_a2/' + path.replace('_master1200.jpg', '_square1200.jpg');
  const post: Bookmark = {
    id: 'web-' + '1'.repeat(64),
    kind: 'bookmark',
    url,
    title: 'テスト',
    text: '',
    tags: [],
    savedAt: '2025-09-01T12:34:57Z',
    updatedAt: '2025-09-01T12:34:57Z',
    pixiv: { previewUrl: 'https://embed.pixiv.net/artwork.php?illust_id=123', coverSource: previewUrl },
  };
  assert.equal(phixivImagePath(post), path);
  assert.equal(phixivImagePath({ ...post, pixiv: { previewUrl: 'https://i.pximg.net/' + path } }), path);
  assert.equal(phixivImagePath({ ...post, pixiv: undefined }), undefined);
  assert.equal(phixivImagePath({ ...post, pixiv: { ...post.pixiv, coverCleared: true } }), undefined);
  assert.equal(phixivImagePath({ ...post, attachments: attached() }), undefined);
  assert.equal(phixivImagePath(libraryRow({ ...post, attachments: attached() })), undefined);
  assert.equal(phixivImagePath({ ...post, url: 'https://www.pixiv.net/artworks/124' }), undefined);
  assert.equal(
    phixivImagePath({ ...post, pixiv: { previewUrl: previewUrl + '?signature=hidden' } }),
    undefined,
  );
  assert.deepEqual(phixivLink(url, false, true, path), {});
  assert.deepEqual(phixivLink(url, true, undefined, path), { phixivUrl });
  assert.deepEqual(phixivLink(url, true, true), { phixivUrl });
  assert.deepEqual(phixivLink(url, true, true, path), {
    phixivUrl,
    phixivImageUrl: 'https://www.phixiv.net/i/' + path,
  });
  for (const invalid of [
    path.replace('123_p0', '321_p0'),
    path.replace('p0', 'p1'),
    path.replace('09/01', '02/31'),
    'https://i.pximg.net/' + path,
    path + '?token=private',
    path + '#secret',
    '../' + path,
    path.replace('master1200', 'square1200'),
    path.replace('img-master', 'img-original'),
  ]) {
    assert.equal(validPhixivImagePath(url, invalid), false);
    assert.deepEqual(phixivLink(url, true, true, invalid), { phixivUrl });
  }
});
