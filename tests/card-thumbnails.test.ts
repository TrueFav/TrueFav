import assert from 'node:assert/strict';
import { test } from 'node:test';
import { libraryRow } from '../src/lib/attachment-summary';
import { phixivDisplayId, remoteCardThumbnails } from '../src/lib/card-thumbnails';
import { artworkGranted, phixivImagePath } from '../src/lib/phixiv';
import type { Bookmark } from '../src/lib/types';
import { attached } from './image-fixture';

const time = '2025-09-01T12:34:57.000Z';
const path = 'img-master/img/2025/09/01/12/34/56/123_p0_master1200.jpg';
const image = 'https://www.phixiv.net/i/' + path;
const previewUrl = 'https://embed.pixiv.net/artwork.php?illust_id=123';
const coverSource =
  'https://i.pximg.net/c/250x250_80_a2/' + path.replace('_master1200.jpg', '_square1200.jpg');
const card: Bookmark = {
  id: 'web-' + '1'.repeat(64),
  kind: 'bookmark',
  title: 'Test',
  url: 'https://www.pixiv.net/artworks/123?private=value#top',
  text: '',
  tags: [],
  savedAt: time,
  updatedAt: time,
  pixiv: { previewUrl, coverSource },
};
const onlyPlugin = { web: false, x: false, linked: false, phixiv: true };
const both = { ...onlyPlugin, linked: true };

test('phixivの表示と公式プレビューは独立し、両方を許可すると保存済みの1枚目を優先', () => {
  assert.deepEqual(remoteCardThumbnails(card, { ...onlyPlugin, phixiv: false }), []);
  assert.deepEqual(remoteCardThumbnails(card, { ...both, phixiv: false }), [previewUrl]);
  assert.deepEqual(remoteCardThumbnails(card, onlyPlugin), [image]);
  assert.deepEqual(remoteCardThumbnails(card, both), [image, previewUrl]);
  const original = 'https://i.pximg.net/' + path;
  assert.deepEqual(remoteCardThumbnails({ ...card, pixiv: { previewUrl: original } }, both), [
    image,
    original,
    previewUrl,
  ]);
  assert.equal(artworkGranted(card, onlyPlugin), false);
});

test('作品IDだけの保存・別作品・2枚目・署名・不正な日時からphixivへ照会しない', () => {
  for (const candidate of [
    undefined,
    previewUrl,
    coverSource.replace('123_p0', '124_p0'),
    coverSource.replace('_p0', '_p1'),
    coverSource + '?signature=private',
    coverSource.replace('/09/', '/13/'),
  ]) {
    const row = { ...card, pixiv: { previewUrl, coverSource: candidate } };
    assert.deepEqual(remoteCardThumbnails(row, onlyPlugin), []);
    assert.deepEqual(remoteCardThumbnails(row, both), [previewUrl]);
  }
  assert.deepEqual(remoteCardThumbnails({ ...card, pixiv: undefined }, onlyPlugin), []);
});

test('旧カードの表紙は同じ作品の1枚目だけを使い、AIには追加で共有しない', () => {
  const legacy = { ...card, pixiv: undefined, pageImage: coverSource };
  assert.equal(phixivDisplayId(legacy), '123');
  assert.deepEqual(remoteCardThumbnails(legacy, onlyPlugin), [image]);
  assert.equal(phixivImagePath(legacy), undefined);
  assert.deepEqual(
    remoteCardThumbnails({ ...legacy, pageImage: coverSource + '?private=1' }, onlyPlugin),
    [],
  );
  assert.deepEqual(
    remoteCardThumbnails({ ...legacy, pageImage: coverSource.replace('123_p0', '124_p0') }, onlyPlugin),
    [],
  );
  assert.equal(phixivDisplayId({ ...legacy, pageImage: '' }), undefined);
  assert.equal(phixivDisplayId({ ...legacy, attachments: attached() }), undefined);
  assert.equal(phixivDisplayId({ ...legacy, pixiv: { coverCleared: true } }), undefined);
});

test('添付や明示的な非表示を優先し、ゴミ箱や削除済みの画像も取得しない', () => {
  const local = { ...card, attachments: attached() };
  const cases: Bookmark[] = [
    local,
    { ...card, pageImage: '' },
    { ...card, pixiv: { ...card.pixiv, coverCleared: true } },
    { ...card, trashedAt: time },
    { ...card, deletedAt: time },
    { ...card, purged: true },
  ];
  for (const row of [...cases, libraryRow(local)])
    assert.deepEqual(remoteCardThumbnails(row, { ...both, web: true }), []);
});
