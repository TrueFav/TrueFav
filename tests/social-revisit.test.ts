import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import 'fake-indexeddb/auto';
import { readPageMetadata } from '../src/lib/bookmark';
import { readPixivWork } from '../src/lib/pixiv';
import { fillSavedDetails, listPosts, markSynced, pendingIds, saveBookmark } from '../src/lib/repository';
import { socialOrigins } from '../src/lib/social';
import { refreshSocialItem } from '../src/lib/social-revisit';
import { readVideoThumbnail } from '../src/lib/video-thumbnail';

// 登録済みのタブ1枚だけを再現する。描画待ちの回数を記録し、実際の秒数は待たない。
function tab(t: TestContext, url: string, result: (func: unknown) => unknown) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'chrome', original);
    else Reflect.deleteProperty(globalThis, 'chrome');
  });

  const { origin, hostname } = new URL(url);
  const controller = new AbortController();
  const calls: unknown[] = [];
  const delays: number[] = [];
  const timeout = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', (run: () => void, ms: number, ...args: unknown[]) => {
    if (ms !== 1200 && ms !== 1500) return timeout(run, ms, ...args);
    delays.push(ms);
    return timeout(run, 0);
  });
  const state = {
    allowed: true,
    calls,
    delays,
    controller,
    visit: () => refreshSocialItem(5, url, controller.signal),
  };
  const api = {
    permissions: { contains: async () => state.allowed },
    scripting: {
      getRegisteredContentScripts: async () => [
        { id: 'truefav-social-' + hostname, matches: [origin + '/*'] },
      ],
      async executeScript({ func }: { func: unknown }) {
        calls.push(func);
        return [{ result: result(func) }];
      },
    },
  };
  Object.defineProperty(globalThis, 'chrome', { configurable: true, value: api });
  return state;
}

async function stored(url: string) {
  const card = (await listPosts()).find((item) => item.url === url);
  assert.ok(card?.kind === 'bookmark');
  return card;
}

test('再訪補完は未保存なら待たず、ニコニコ動画は描画待ちを共有して画像と投稿者・日付を順に読む', async (t) => {
  const url = socialOrigins.niconico + '/watch/sm8942002';
  const image = 'https://nicovideo.cdn.nimg.jp/thumbnails/8942002/8942002.1234.L';
  const author = { name: '木の葉', id: '145' };
  const page = tab(t, url, (func) =>
    func === readVideoThumbnail ? image : { url, nicoAuthor: author, publicationDates: ['2026-04-02'] },
  );
  await page.visit();
  assert.deepEqual(page.delays, []);
  assert.deepEqual(page.calls, []);

  await saveBookmark({ url, title: '散歩', text: '', nicoTags: ['保存時'] });
  await page.visit();
  await page.visit();
  assert.deepEqual(page.delays, [1200]);
  assert.deepEqual(page.calls, [readVideoThumbnail, readPageMetadata]);
  const card = await stored(url);
  assert.equal(card.pageImage, image);
  assert.deepEqual(card.nicoAuthor, author);
  assert.deepEqual(card.nicoTags, ['保存時']);
  assert.equal(card.postedAt, '2026-04-02');
});

test('静画の再訪は画像だけが足りなくても補完し、連携解除時や補完後には書き込まない', async (t) => {
  const url = socialOrigins.seiga + '/seiga/im8942003';
  const image = 'https://lohas.nicoseiga.jp/thumb/8942003i';
  const page = tab(t, url + '?ref=home', () => {
    if (page.calls.length === 1) page.allowed = false;
    return { url, seigaThumbnails: [image], nicoTags: ['更新しない'] };
  });
  const card = await saveBookmark({
    url,
    title: '散歩',
    text: '',
    memo: '手動のメモ',
    nicoTags: ['保存時'],
    nicoAuthor: { name: '木の葉', id: '145' },
    postedAt: '2026-04-02',
  });
  await markSynced(card.id, card.updatedAt);
  await page.visit();
  assert.deepEqual(await stored(url), card);
  assert.equal((await pendingIds()).has(card.id), false);
  page.allowed = true;
  await page.visit();
  await page.visit();
  assert.deepEqual(page.calls, [readPageMetadata, readPageMetadata]);
  const next = await stored(url);
  assert.deepEqual(next, { ...card, pageImage: image, updatedAt: next.updatedAt });
  assert.ok((await pendingIds()).has(card.id));
});

test('再訪中の連携解除やタブ移動では、取得済みの画像を破棄し日付の読み取りも止める', async (t) => {
  const url = socialOrigins.youtube + '/watch?v=revisit-123';
  const page = tab(t, url, () => {
    if (page.calls.length === 1) page.allowed = false;
    else page.controller.abort();
    return 'https://i.ytimg.com/vi/revisit-123/hqdefault.jpg';
  });
  const card = await saveBookmark({ url, title: '動画', text: '' });
  await markSynced(card.id, card.updatedAt);
  await page.visit();
  page.allowed = true;
  await page.visit();
  assert.deepEqual(page.calls, [readVideoThumbnail, readVideoThumbnail]);
  assert.deepEqual(await stored(url), card);
  assert.equal((await pendingIds()).has(card.id), false);
});

test('pixivは再試行で画像を補い、先に判明した作者と手動タイトルを保つ', async (t) => {
  const url = socialOrigins.pixiv + '/artworks/85940391';
  const previewUrl = 'https://i.pximg.net/img-master/img/2026/02/03/04/05/06/85940391_p0_master1200.jpg';
  const page = tab(t, url, () =>
    page.calls.length === 1 ? { author: '雪', authorId: '76' } : { previewUrl },
  );
  await saveBookmark({ url, title: 'お気に入り', text: '', postedAt: '2026-02-03' });
  await page.visit();
  const card = await stored(url);
  assert.deepEqual(page.delays, [1200, 1500]);
  assert.deepEqual(page.calls, [readPixivWork, readPixivWork]);
  assert.equal(card.title, 'お気に入り');
  assert.equal(card.pixiv?.authorId, '76');
  assert.equal(card.pixiv?.previewUrl, previewUrl);
});

test('Misskeyの公開投稿が日付を含むときはタブを読み取らない', async (t) => {
  const url = socialOrigins.misskey + '/notes/exampleRevisit';
  const page = tab(t, url, () => undefined);
  const api = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      id: 'exampleRevisit',
      visibility: 'public',
      text: '川辺のカフェ',
      user: { username: 'test' },
      createdAt: '2026-02-03',
    }),
  );
  await saveBookmark({ url, title: '喫茶店', text: '' }, 'capture', undefined, 'like');
  await page.visit();
  await page.visit();
  assert.equal(api.mock.callCount(), 1);
  assert.deepEqual(page.calls, []);
  assert.deepEqual(page.delays, []);
  const card = await stored(url);
  assert.equal(card.text, '川辺のカフェ');
  assert.equal(card.postedAt, '2026-02-03');
});

test('補完結果にカード全体が混ざっても識別子、メモ、マイタグ、保存日時は変更しない', async () => {
  const url = 'https://example.org/revisit/42';
  const card = await saveBookmark({ url, title: '試験', text: '', memo: '残す' });
  const extra = {
    id: 'other',
    url: 'https://example.org/other',
    memo: '',
    tags: ['誤り'],
    savedAt: '',
    postedAt: '2026-01-01',
  };
  await fillSavedDetails({
    urls: [url],
    needs(page) {
      for (const key of ['memo', 'tags', 'attachments', 'text', 'title']) assert.ok(!(key in page));
      return !page.postedAt;
    },
    read: async () => extra,
    apply: (_page, data) => data,
  });

  const updated = await stored(url);
  assert.equal(updated.postedAt, extra.postedAt);
  assert.equal(updated.savedAt, card.savedAt);
  assert.equal(updated.id, card.id);
  assert.equal(updated.memo, card.memo);
  assert.deepEqual(updated.tags, card.tags);
});

test('補完中に候補を編集しても空の差分なら元のカードと同期待ちは変わらない', async () => {
  const url = socialOrigins.misskey + '/notes/revisitEmpty';
  const card = await saveBookmark({ url, title: '試験', text: '' }, 'capture', undefined, 'like');
  await markSynced(card.id, card.updatedAt);
  await fillSavedDetails({
    urls: [url],
    needs: () => true,
    read: async () => '仮の値',
    apply(page) {
      assert.ok(page.social);
      page.social.actions.push('bookmark');
      return {};
    },
  });
  assert.deepEqual(await stored(url), card);
  assert.equal((await pendingIds()).has(card.id), false);
});
