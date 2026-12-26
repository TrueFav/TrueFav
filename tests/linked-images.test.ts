import assert from 'node:assert/strict';
import { test } from 'node:test';
import { xImageCount, xImageLinks } from '../src/integrations/x/images';
import { savedSocialThumbnail } from '../src/lib/card-thumbnails';
import { cardSizes } from '../src/lib/storage-size';
import { attachmentSummary, libraryRow } from '../src/lib/attachment-summary';
import { attachmentTotal, manualImageLabel, xImageLabel } from '../src/lib/attachment-labels';
import { currentLanguage, languages, setLanguage } from '../src/lib/i18n';
import { filterPosts } from '../src/lib/query';
import type { Post } from '../src/lib/types';
import { attached } from './image-fixture';

const url = 'https://pbs.twimg.com/media/demo.jpg';
const post: Post = {
  kind: 'post',
  id: '42',
  url: 'https://x.com/demo/status/42',
  author: { name: 'Demo', handle: 'demo', avatarUrl: 'https://pbs.twimg.com/profile_images/demo.jpg' },
  postedAt: null,
  source: 'bookmark',
  savedAt: '',
  updatedAt: '',
  text: '',
  tags: [],
  links: [],
  media: [
    { type: 'image', url },
    { type: 'image', url, previewUrl: 'https://pbs.twimg.com/media/preview.jpg' },
    {
      type: 'video',
      url: 'https://x.com/demo/status/42/video/1',
      previewUrl: 'https://pbs.twimg.com/media/video.jpg',
    },
  ],
};

test('Xの画像は重複、動画のサムネイル、投稿者アイコン、不正なURLを数えない', () => {
  assert.deepEqual(xImageLinks(post), [url]);
  assert.equal(xImageCount({ kind: 'bookmark' }), 0);
  assert.equal(xImageCount({ ...post, media: [{ type: 'image', url: 'javascript:alert(1)' }] }), 0);
  assert.equal(xImageCount({ ...post, media: [{ type: 'image', url: '', previewUrl: url }] }), 1);
  assert.equal(filterPosts([post], { kind: 'image' }).length, 1);
});

test('サムネイルは保存済みの正しい投稿だけで使い、添付・解除・画像なしを尊重する', () => {
  assert.equal(savedSocialThumbnail(post), 'https://pbs.twimg.com/media/video.jpg');
  assert.equal(savedSocialThumbnail({ ...post, media: post.media.slice(0, 2) }), undefined);
  assert.equal(savedSocialThumbnail({ ...post, id: '43' }), undefined);
  const base = {
    kind: 'bookmark' as const,
    title: 'test',
    tags: [],
    text: '',
    id: '1',
    savedAt: '',
    updatedAt: '',
  };
  for (const [url, pageImage] of [
    ['https://www.youtube.com/watch?v=Yt_Mock-123', 'https://i.ytimg.com/vi/Yt_Mock-123/hqdefault.jpg'],
    ['https://www.nicovideo.jp/watch/sm123', 'https://nicovideo.cdn.nimg.jp/thumbnails/123/123.1.L'],
    ['https://seiga.nicovideo.jp/seiga/im123', 'https://lohas.nicoseiga.jp/thumb/123i'],
  ]) {
    const video = { ...base, url, pageImage };
    assert.equal(savedSocialThumbnail(video), pageImage);
    assert.equal(savedSocialThumbnail({ ...video, pageImage: '' }), undefined);
    assert.equal(savedSocialThumbnail({ ...video, pageImage: pageImage + '?token=x' }), undefined);
    assert.equal(savedSocialThumbnail(libraryRow({ ...video, attachments: attached() })), undefined);
    assert.equal(savedSocialThumbnail({ ...video, url: 'https://example.org/' }), undefined);
  }
  const artwork = { ...base, url: 'https://www.pixiv.net/artworks/123' };
  const previewUrl = 'https://embed.pixiv.net/artwork.php?illust_id=123';
  assert.equal(savedSocialThumbnail(artwork), undefined);
  assert.equal(savedSocialThumbnail({ ...artwork, pixiv: { previewUrl } }), previewUrl);
  assert.equal(savedSocialThumbnail({ ...artwork, pixiv: { previewUrl, coverCleared: true } }), undefined);
  assert.equal(savedSocialThumbnail({ ...artwork, pixiv: { previewUrl: previewUrl + '4' } }), undefined);
});
test('表示上はリンクも合計し、容量・バックアップ用の添付数は画像データだけに限る', async () => {
  const row = libraryRow({ ...post, attachments: attached() });
  assert.equal(xImageCount(row), 1);
  assert.equal(attachmentSummary(post), undefined);
  assert.equal(attachmentSummary(row)?.count, 2);
  const sizes = await cardSizes([post, row], [], () => true);
  assert.equal(sizes?.images.count, 2);
  const before = currentLanguage();
  try {
    for (const lang of Object.keys(languages)) {
      setLanguage(lang);
      assert.match(attachmentTotal(xImageCount(row), attachmentSummary(row)!.count), /3/);
      assert.match(xImageLabel(1), /X.*1/);
      assert.match(manualImageLabel(2, 4), /2 \/ 4/);
    }
  } finally {
    setLanguage(before);
  }
});
