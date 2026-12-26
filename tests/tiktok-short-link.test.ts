import assert from 'node:assert/strict';
import { after, beforeEach, describe, test } from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { tiktokShortLinks } from '../src/integrations/tiktok/short-link';
import { bookmarkId } from '../src/lib/bookmark';
import { saveFeedPreferences } from '../src/lib/feed-preferences';
import { request } from '../src/lib/indexed-db';
import { sharedCard } from '../src/lib/mcp-scope';
import { importReceipt } from '../src/lib/mobile-inbox';
import { postAuthor } from '../src/lib/post-details';
import { listRecords, saveBookmark } from '../src/lib/repository';
import { findSavedLink } from '../src/lib/saved-link';
import { mediaPost } from '../src/lib/social';
import { normalizePost } from '../src/lib/validation';

const short = 'https://vt.tiktok.com/ZTest123/';
const original = short + '?_t=private#here';
const video = 'https://www.tiktok.com/@sample/video/123456';
const photo = 'https://www.tiktok.com/@sample/photo/987';
const receipt = (text: string) => ({
  text,
  receivedAt: '2026-01-02T03:04:05.000Z',
  receiptId: crypto.randomUUID(),
});
const allow = () => true;
const fresh = () => request(memory.deleteDatabase('truefav'));

test('転送の確認はTikTokの短縮パスだけ。動画または写真以外は採用しない', async () => {
  const calls: string[] = [];
  const links = tiktokShortLinks(async (url) => {
    calls.push(url);
    return 'https://m.tiktok.com/@sample/photo/987/?share=2';
  });
  for (const input of [
    short,
    'https://vm.tiktok.com/Zx-1',
    'https://www.tiktok.com/t/A_b/',
    'https://tiktok.com/t/B',
  ]) {
    assert.equal(await links.resolve(input + '?device=123#here', allow), photo);
    assert.equal(calls.pop(), input);
  }
  for (const input of [
    video,
    'http://vt.tiktok.com/abc',
    'https://vt.tiktok.com.example.org/a',
    'https://vt.tiktok.com@other.test/a',
    'https://vm.tiktok.com:444/a',
    'https://vt.tiktok.com/a/b',
    'https://vt.tiktok.com/',
    'https://vm.tiktok.com/' + 'a'.repeat(65),
    'https://vm.tiktok.com/a%2Fb',
  ]) {
    assert.equal(links.matches(input), false);
    assert.equal(await links.resolve(input, allow), undefined);
  }
  assert.equal(await links.resolve(short, () => false), undefined);
  assert.equal(calls.length, 0);
  for (const target of [
    'https://example.org/@sample/video/123',
    'https://www.tiktok.com/@sample',
    'https://www.tiktok.com/login',
    'https://www.instagram.com/p/abcdef/',
    video + '/other',
    'http://www.tiktok.com/@abc/video/123',
  ]) {
    const plugin = tiktokShortLinks(async (url) => {
      calls.push(url);
      return target;
    });
    assert.equal(await plugin.resolve(short, allow), undefined);
    assert.deepEqual(calls.splice(0), [short]);
  }
});

test('同じ短縮リンクへの循環、3回目の通信、画面の非表示で止める', async () => {
  const next = 'https://www.tiktok.com/t/B/';
  for (const [target, limit, expected, count] of [
    [short, 2, undefined, 1],
    [next, 1, undefined, 1],
    [next, 2, video, 2],
    ['https://vm.tiktok.com/C', 2, undefined, 2],
  ] as const) {
    let n = 0;
    const plugin = tiktokShortLinks(async (url) => {
      n++;
      return url === next ? video : url === short ? target : next;
    });
    assert.equal(await plugin.resolve(short, () => n < limit), expected);
    assert.equal(n, count);
  }
});

describe('メインへの新規共有', () => {
  beforeEach(fresh);
  after(fresh);

  test('初回の新規共有で設定なしで変換する。公開APIによる補完は有効にしない', async (t) => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => {
      throw Error('unexpected request');
    });
    const plugin = tiktokShortLinks(async () => photo);
    await importReceipt(receipt(original), undefined, undefined, undefined, allow, plugin);
    await importReceipt(
      receipt('https://misskey.io/notes/example'),
      undefined,
      undefined,
      undefined,
      allow,
      plugin,
    );
    const rows = await listRecords();
    assert.equal(findSavedLink(rows, original)?.url, photo);
    assert.equal(fetch.mock.callCount(), 0);
  });

  test('非表示、非対応端末、手動編集では公開APIの設定にかかわらず変換しない', async () => {
    let calls = 0;
    const plugin = tiktokShortLinks(async () => {
      calls++;
      return video;
    });
    await saveFeedPreferences({ tags: {}, lookup: true });
    await importReceipt(receipt(original));
    await importReceipt(receipt(short + '?n=2'), undefined, undefined, undefined, () => false, plugin);
    await importReceipt(receipt('https://vm.tiktok.com/Test3'));
    await importReceipt(receipt('https://vm.tiktok.com/Test4'), {}, undefined, undefined, () => true, plugin);
    assert.equal(calls, 0);
    assert.ok((await listRecords()).every((card) => card.url !== video));
  });

  test('原本の短縮URLは同期・復元・再編集で保持し、MCPには投稿URLだけを出す', async () => {
    await saveFeedPreferences({ tags: { tiktok: ['動画'] }, lookup: false });
    const calls: string[] = [];
    const plugin = tiktokShortLinks(async (url) => {
      calls.push(url);
      return video + '?tracking=123';
    });
    const result = await importReceipt(
      { ...receipt(original), memo: '手元のメモ', tags: ['自分'] },
      undefined,
      undefined,
      undefined,
      () => true,
      plugin,
    );
    assert.equal(result.status, 'added');
    assert.equal(result.id, await bookmarkId(video));
    const [row] = await listRecords();
    assert.equal(row.url, video);
    assert.equal(postAuthor(row), '@sample');
    assert.equal(row.memo, '手元のメモ');
    assert.deepEqual(row.tags.slice(0, 2), ['自分', '動画']);
    assert.equal(mediaPost(row.url)?.mediaType, 'video');
    const restored = normalizePost(JSON.parse(JSON.stringify(row)));
    assert.ok(restored.kind === 'bookmark');
    assert.equal(restored.originalShortUrl, original);
    const shared = sharedCard(restored, { memos: true, images: true });
    assert.equal(shared?.url, video);
    assert.ok(!JSON.stringify(shared).includes('private'));
    assert.ok(
      !('originalShortUrl' in normalizePost({ ...restored, originalShortUrl: 'https://example.org/a' })),
    );
    await saveBookmark({ url: video, title: '別の名前', text: '', memo: row.memo }, 'edit');
    const edited = findSavedLink(await listRecords(), original);
    assert.ok(edited?.kind === 'bookmark');
    assert.equal(edited.originalShortUrl, original);
    assert.equal(edited.title, '別の名前');
    for (const url of [original, video, video + '?t=1']) {
      const again = await importReceipt(receipt(url), undefined, undefined, undefined, () => true, plugin);
      assert.equal(again.status, 'duplicate');
      assert.equal(again.id, result.id);
    }
    assert.equal((await listRecords()).length, 1);
    assert.deepEqual(calls, [short]);
  });

  test('失敗や待機中の画面切り替えでも、入力内容を残す', async () => {
    let active = true;
    for (const [i, resolve] of [
      async () => {
        throw Error('offline');
      },
      async () => {
        active = false;
        return video;
      },
      async () => 'https://example.org/',
    ].entries()) {
      active = true;
      const text = 'https://vt.tiktok.com/Case' + i + '/';
      const result = await importReceipt(
        { ...receipt(text), title: '手入力', memo: '説明' },
        undefined,
        undefined,
        undefined,
        () => active,
        tiktokShortLinks(resolve),
      );
      const card = (await listRecords()).find((p) => p.id === result.id);
      assert.ok(card?.kind === 'bookmark');
      assert.equal(card.url, text);
      assert.equal(card.title, '手入力');
      assert.equal(card.memo, '説明');
      assert.equal(card.originalShortUrl, undefined);
    }
  });

  test('投稿URLが先にある場合と照会中に元のURLを保存した場合も二重登録しない', async () => {
    const first = await importReceipt(receipt(video));
    const second = await importReceipt(
      receipt(original),
      undefined,
      undefined,
      undefined,
      () => true,
      tiktokShortLinks(async () => video),
    );
    assert.deepEqual(second, { status: 'duplicate', id: first.id });
    const other = 'https://vm.tiktok.com/Other/';
    const concurrent = tiktokShortLinks(async () => {
      await importReceipt(receipt(other));
      return photo;
    });
    const result = await importReceipt(
      receipt(other),
      undefined,
      undefined,
      undefined,
      () => true,
      concurrent,
    );
    assert.equal(result.status, 'duplicate');
    assert.equal(result.id, await bookmarkId(other));
    assert.equal((await listRecords()).length, 2);
  });
});
