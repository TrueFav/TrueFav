import assert from 'node:assert/strict';
import { test } from 'node:test';
import { phixivLink } from '../src/lib/phixiv';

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
