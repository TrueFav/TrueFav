import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pixivCoverUrls } from '../src/lib/pixiv-cover';

const path = 'img-master/img/2025/04/01/23/11/30/456_p0_master1200.jpg';
const direct = 'https://i.pximg.net/' + path;
const thumb = 'https://i.pximg.net/c/600x1200_90_webp/' + path;
const expected = 'https://www.phixiv.net/i/' + path;
const fallback = 'https://embed.pixiv.net/artwork.php?illust_id=456';

test('pixivは対応する作品の1枚目をphixivで全体表示し、失敗時は元の候補を順番に使う', () => {
  for (const url of [thumb, direct]) {
    assert.deepEqual(pixivCoverUrls('456', url, true), [expected, url, fallback]);
    assert.deepEqual(pixivCoverUrls('456', url, false), [url, fallback]);
  }
});

test('共有用ページのURLや署名、他作品、他ホスト、2枚目からphixivの画像URLを作らない', () => {
  for (const src of [
    undefined,
    fallback,
    thumb + '?private=1',
    direct + '#secret',
    direct.replace('456', '123'),
    thumb.replace('_p0', '_p1'),
    thumb.replace('2025/04/01', '2025/04/31'),
    direct.replace('.net/', '.net.example/'),
    expected,
  ]) {
    assert.deepEqual(pixivCoverUrls('456', src, true), [fallback]);
  }
  assert.deepEqual(pixivCoverUrls('456/1', direct, true), []);
});
