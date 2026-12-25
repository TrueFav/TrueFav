import assert from 'node:assert/strict';
import test from 'node:test';
import { missingNicoThumbnail, remoteCardThumbnails } from '../src/lib/card-thumbnails';
import { nicoTarget, nicoThumbnails, normalizeSeigaThumbnail } from '../src/integrations/niconico/thumbnail';
import { canEditPageThumbnail, savedPageThumbnail } from '../src/lib/page-thumbnail';
import { libraryRow } from '../src/lib/attachment-summary';
import { normalizeBookmark } from '../src/lib/validation';
import type { Bookmark } from '../src/lib/types';
import { attached } from './image-fixture';

const url = 'https://seiga.nicovideo.jp/seiga/im12345';
const thumb = 'https://lohas.nicoseiga.jp/thumb/12345i';
const card: Bookmark = {
  kind: 'bookmark',
  id: 'web-' + 'a'.repeat(64),
  url,
  title: '静画',
  text: '',
  tags: [],
  savedAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};
const access = { web: true, x: false, phixiv: false, linked: false };

test('静画の画像は同じ作品IDの公開用URLだけをカードに残す', () => {
  for (const page of [url, url + '?ref=tab', 'https://nico.ms/im12345']) {
    for (const pageImage of [thumb, thumb.slice(0, -1) + 'q', '']) {
      const saved = { ...card, ...normalizeBookmark({ ...card, url: page, pageImage }) };
      assert.equal(saved.pageImage, pageImage);
      assert.equal(canEditPageThumbnail(saved, false), !!pageImage);
      assert.deepEqual(remoteCardThumbnails(saved, access), pageImage ? [pageImage] : []);
      assert.deepEqual(remoteCardThumbnails(saved, { ...access, web: false }), []);
      assert.equal(missingNicoThumbnail(saved, true), undefined);
    }
  }
  for (const value of [
    thumb + '?key=x',
    thumb + '#x',
    thumb.replace('https:', 'http:'),
    thumb.replace('12345', '12346'),
    thumb.replace('.jp/', '.jp.example/'),
    thumb.replace('thumb/', 'thumb/a/../'),
    thumb + '\n',
  ]) {
    assert.equal(normalizeSeigaThumbnail(url, value), undefined);
    assert.equal(savedPageThumbnail({ ...card, pageImage: value }), undefined);
  }
});

test('URLだけのカードでは照会に別の許可が必要。添付・削除・プラグインなしの場合も照会しない', async () => {
  assert.equal(missingNicoThumbnail(card, false), undefined);
  assert.equal(missingNicoThumbnail(card, true, null), undefined);
  assert.deepEqual(remoteCardThumbnails(card, access), []);
  const row = { ...card, attachments: attached() };
  for (const item of [
    row,
    libraryRow(row),
    { ...card, trashedAt: card.savedAt },
    { ...card, deletedAt: card.savedAt },
    { ...card, pageImage: '' },
  ])
    assert.equal(missingNicoThumbnail(item, true), undefined);
  const target = missingNicoThumbnail({ ...card, url: url + '?ref=tab#top' }, true);
  assert.ok(target);
  assert.equal(target.url, url);
  assert.equal(await nicoThumbnails.resolve(target, async () => assert.fail()), thumb);
});

test('短縮URLの作品番号を確認し、クエリや別サイトを照会先に渡さない', () => {
  for (const id of ['sm9', 'so52', 'nm120', '1234']) {
    const page = 'https://www.nicovideo.jp/watch/' + id;
    for (const link of [page, 'https://nico.ms/' + id, 'https://sp.nicovideo.jp/watch/' + id]) {
      assert.deepEqual(nicoTarget(link + '?ref=example'), { id, network: 'niconico', url: page });
    }
  }
  for (const link of [
    'http://nico.ms/sm9',
    'https://nico.ms/sm0',
    'https://nico.ms/a/../sm9',
    'https://nico.ms/sm1/2',
    'https://nico.ms/sm1%2f2',
    'https://nico.ms.example/sm9',
    'https://example.org@nico.ms/sm9',
    url + '/secret',
    'https://nico.ms/im01',
  ])
    assert.equal(nicoTarget(link), undefined, link);
});
