import { test } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { instagramEmbed, normalizeInstagram } from '../src/lib/instagram';
import { clipTabTitle } from '../src/lib/social';
import { createBookmark } from '../src/lib/bookmark';
import { filterPosts } from '../src/lib/query';
import {
  saveBookmark,
  listPosts,
  listPending,
  markSynced,
  updateAnnotations,
  removePosts,
} from '../src/lib/repository';
import { exportCSV, exportJSON, parseImport } from '../src/lib/transfer';
import { demoPosts } from '../src/ui/demo';

const site = 'https://www.instagram.com';
const reel = site + '/reel/Lake_414b/';
const named = site + '/lake.book/reels/Lake_414b/?igsh=123';
const tab = { url: named, title: '(12) Instagramの旅のスケッチさん: 「湖の朝を歩く #朝日」' };

test('Instagram player URLs are fixed to the captioned frame for a single post, ignoring tracking parameters', () => {
  assert.deepEqual(instagramEmbed(named), { url: reel, video: true, src: reel + 'embed/captioned/' });
  assert.equal(instagramEmbed(site + '/tv/Lake_414b/')?.src, reel + 'embed/captioned/');
  const still = site + '/p/Art_3/';
  assert.deepEqual(instagramEmbed(still + '?img_index=1'), {
    url: still,
    video: false,
    src: still + 'embed/captioned/',
  });
  for (const bad of [
    site + '/',
    site + '/stories/a/1',
    site + '/direct/inbox/',
    site + '/reels/',
    site + '/a/',
    site + '/reel/x%2Fy/',
    site + '/reel/abc/embed/',
    site + '.example/p/a/',
    'https://www.instagram.com@example.org/reel/foo/',
    'https://www.tiktok.com/@example/video/123',
    'data:text/html,test',
    'javascript:alert(1)',
  ])
    assert.equal(instagramEmbed(bad), undefined);
});

test('Instagram ignores the tab title and takes usernames only from matching permalinks', () => {
  assert.equal(clipTabTitle(reel, tab), '');
  assert.equal(clipTabTitle(reel, { url: reel, title: 'Luna on Instagram: "morning 🌅"' }), '');
  assert.deepEqual(normalizeInstagram(named, undefined), { author: '@lake.book' });
  assert.equal(normalizeInstagram(reel, undefined), undefined);
  assert.equal(normalizeInstagram(site + '/', undefined), undefined);
});

test('a pasted Instagram handle, edits and captions stay searchable and round-trip without video data', async () => {
  const raw = { url: named, title: '', text: '手元の風景', memo: '個人メモ' };
  const first = await saveBookmark(raw, 'new');
  assert.equal(first.url, reel);
  assert.equal(first.instagram?.author, '@lake.book');
  const manual = await saveBookmark(
    { ...first, instagram: { author: '湖の散歩道' }, text: '空の変化' },
    'edit',
  );
  const result = await saveBookmark({ url: named, title: '', text: '' }, 'capture');
  assert.equal(result.savedAt, first.savedAt);
  assert.equal(result.text, manual.text);
  assert.equal(result.memo, first.memo);
  assert.deepEqual(filterPosts([result], { kind: 'video', text: '湖の散歩道 空の変化 個人メモ' }), [result]);
  assert.equal(result.social, undefined);
  assert.equal(
    (await createBookmark({ ...raw, url: 'https://example.com/', instagram: { author: 'ignored' } }))
      .instagram,
    undefined,
  );
  for (const [format, encode] of [
    ['json', exportJSON],
    ['csv', exportCSV],
  ] as const) {
    const file = encode([result]);
    assert.doesNotMatch(file, /embed\/captioned|data:video|<iframe/);
    assert.deepEqual(parseImport(file, format).posts, [result]);
  }
  await removePosts([result.id]);
});

test('Instagram caption and memo are independent and repeated manual saves preserve edits', async () => {
  const url = site + '/reel/Visit_991/';
  const draft = { url, title: '', text: '', instagram: { author: '@lake.book' } };
  const first = await saveBookmark(draft, 'capture');
  assert.equal(first.text, '');
  const get = async () => (await listPosts()).find((p) => p.id === first.id);
  await markSynced(first.id, first.updatedAt);
  await assert.rejects(
    updateAnnotations(first.id, { memo: '他のサイト' }, () => false),
    /見つかりません/,
  );
  await assert.rejects(updateAnnotations(first.id, { tags: ['不正'], memo: 'x'.repeat(100001) }));
  assert.deepEqual(await get(), first);
  await updateAnnotations(first.id, { memo: ' 構図の参考 ', tags: ['風景'] });
  const updated = await get();
  assert.ok(updated?.kind === 'bookmark');
  assert.equal(updated.memo, ' 構図の参考 ');
  assert.equal(updated.text, '');
  assert.equal(updated.savedAt, first.savedAt);
  assert.deepEqual(updated.tags, ['風景']);
  assert.ok((await listPending()).some((p) => p.id === first.id && p.updatedAt === updated.updatedAt));
  const selected = await saveBookmark({ url, title: '', text: '自分で選んだ部分' }, 'append-description');
  assert.equal(selected.text, '自分で選んだ部分');
  assert.equal(selected.memo, updated.memo);
  await saveBookmark({ ...selected, instagram: { author: '' }, text: '' }, 'edit');
  const again = await saveBookmark(draft, 'capture');
  assert.equal(again.instagram?.author, undefined);
  assert.equal(again.text, '');
  assert.equal(again.memo, updated.memo);
  await removePosts([first.id]);
});

test('Instagram sample combines an author, a searchable caption and a Reel', () => {
  const [sample] = filterPosts(demoPosts(), {
    text: '夕景ノート 金色',
    sourceSite: 'instagram.com',
    kind: 'video',
  });
  assert.ok(sample?.kind === 'bookmark');
  assert.ok(instagramEmbed(sample.url)?.video);
});
