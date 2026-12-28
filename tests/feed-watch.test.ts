import assert from 'node:assert/strict';
import { after, beforeEach, describe, test } from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import type { FeedItem, FeedSource } from '../src/integrations/social-feed';
import { takeoutVideos } from '../src/integrations/youtube/feed-takeout';
import { saveFeedItems, saveTakeoutLinks } from '../src/lib/feed-cards';
import { feedChanges, feedMarkers } from '../src/lib/feed-changes';
import { saveFeedPreferences } from '../src/lib/feed-preferences';
import { browserFeeds, firstSession, readFeed, type FeedDevice } from '../src/lib/feed-session';
import { followFeed, pollFeeds, subscriptions, unfollowFeed } from '../src/lib/feed-watch';
import { request } from '../src/lib/indexed-db';
import { libraryDatabase } from '../src/lib/profile-context';
import {
  listPending,
  listRecords,
  removePosts,
  saveBookmark,
  setMeta,
  updateTrash,
} from '../src/lib/repository';

const source: FeedSource = { site: 'misskey', kind: 'bookmarks', origin: 'https://misskey.io' };
const session = { token: 'demo-private-token' };
const item = (id: string): FeedItem => ({ id, url: source.origin + '/notes/' + id, text: '本文 ' + id });
const bookmarks = (...ids: string[]) =>
  ids.map((id) => ({
    id: 'favorite-' + id,
    note: { id, visibility: 'public', user: { username: 'sample' }, text: '本文 ' + id },
  }));
const response = (data: unknown) => ({ status: 200, body: JSON.stringify(data) });
const reply = (...ids: string[]) => response(bookmarks(...ids));

test('更新の境界は投稿IDだけで判定し、最初の1件が消えても続きから重複せずに取り込む', async () => {
  const first = [item('lost'), item('known')];
  const markers = await feedMarkers(first);
  assert.deepEqual(markers, await feedMarkers(first.map((row) => ({ ...row, text: '編集済み' }))));
  assert.ok(markers.every((key) => /^[a-f0-9]{64}$/.test(key)));
  const requested: (string | undefined)[] = [];
  const changes = await feedChanges(markers, async (cursor) => {
    requested.push(cursor);
    if (!cursor) return { items: [item('new1'), item('new2')], cursor: 'older' };
    return { items: [item('new2'), item('known'), item('skipped')], cursor: 'ignored' };
  });
  assert.deepEqual(requested, [undefined, 'older']);
  assert.deepEqual(changes?.items, [item('new1'), item('new2')]);
  assert.deepEqual(changes?.markers.slice(0, 2), await feedMarkers(changes!.items));
  assert.ok(changes?.markers.includes(markers[1]));
});

test('初回が空なら新着だけを扱い、既知の投稿に到達できない場合や次ページの循環では保留する', async () => {
  const rows = Array.from({ length: 40 }, (_, i) => item('id' + i));
  const known = await feedMarkers([item('known')]);
  const first = await feedChanges([], async (cursor) =>
    cursor ? { items: [item('last')] } : { items: rows, cursor: 'older' },
  );
  assert.equal(first?.items.length, 41);
  assert.deepEqual(first?.markers, await feedMarkers(rows));
  assert.deepEqual(await feedChanges(known, async () => ({ items: [] })), { items: [], markers: known });
  assert.equal(await feedChanges(known, async () => ({ items: rows })), undefined);
  let count = 0;
  assert.equal(await feedChanges(known, async () => ({ items: [], cursor: String(++count) })), undefined);
  assert.equal(count, 5);
  count = 0;
  assert.equal(
    await feedChanges(known, async () => {
      count++;
      return { items: rows, cursor: 'same' };
    }),
    undefined,
  );
  assert.equal(count, 2);
});

async function fresh() {
  assert.equal(indexedDB, memory);
  await request(memory.deleteDatabase('truefav'));
  await request(memory.deleteDatabase('truefav-device-credentials'));
}

describe('SNS の履歴とこの端末の自動追加', () => {
  beforeEach(fresh);
  after(fresh);

  test('選んだ履歴だけを保存し、未選択分は自動追加の対象に戻さない。認証情報はカードや同期に含めない', async (t) => {
    let calls = 0;
    const device: FeedDevice = {
      ...browserFeeds,
      async send(r) {
        assert.equal(r.url, 'https://misskey.io/api/i/favorites');
        assert.equal(JSON.parse(r.body!).i, session.token);
        return ++calls === 1 ? reply('skipped', 'selected') : reply('new', 'skipped', 'selected');
      },
    };
    await saveFeedPreferences({ tags: { misskey: ['新着'] }, lookup: false });
    const auth = await firstSession(device, source, '', session.token);
    const history = await readFeed(device, source, auth);
    assert.equal(await saveFeedItems(source, [history.items[1]], ['手動']), 1);
    const watch = await followFeed(device, source, auth, history.items);
    assert.deepEqual((await subscriptions())[0].markers, await feedMarkers(history.items));
    assert.ok((await browserFeeds.load(watch.key)).includes(session.token));
    const db = await libraryDatabase();
    const raw = await request(
      db
        .transaction('meta')
        .objectStore('meta')
        .get('truefav:feed-secret:' + watch.key),
    );
    assert.ok(raw.sealedTokens?.bytes instanceof ArrayBuffer);
    assert.ok(!JSON.stringify([raw, await subscriptions()]).includes(session.token));
    assert.equal(await pollFeeds(device), 0);
    assert.equal(calls, 1);

    const now = t.mock.method(Date, 'now', () => watch.checkedAt + 60 * 60 * 1000);
    assert.equal(await pollFeeds({ ...device }), 1);
    now.mock.restore();
    assert.equal(await pollFeeds(device, watch.key), 0);
    assert.equal(calls, 3);
    const cards = await listRecords();
    assert.equal(cards.length, 2);
    const added = cards.find((card) => card.url === item('new').url);
    assert.ok(added?.kind === 'bookmark');
    assert.deepEqual(added.tags, ['新着']);
    assert.equal(added.text, '本文 new');
    assert.deepEqual(added.social?.actions, ['bookmark']);
    assert.equal(added.social?.author?.handle, 'sample@misskey.io');
    assert.deepEqual(cards.find((card) => card.url === item('selected').url)?.tags, ['手動']);
    assert.deepEqual(await listPending(), cards);
    assert.ok(!JSON.stringify(cards).includes(session.token));

    await unfollowFeed(device, watch.key);
    assert.deepEqual(await subscriptions(), []);
    assert.equal(await browserFeeds.load(watch.key), '');
    assert.deepEqual(await listRecords(), cards);
  });

  test('既存のタイトル・メモ・タグを上書きせず、ゴミ箱や完全削除のカードも追加し直さない', async () => {
    await saveBookmark(
      {
        url: item('kept').url + '?utm_source=demo',
        title: '手入力',
        text: '編集済み',
        memo: '個人メモ',
        tags: ['自分'],
      },
      'new',
    );
    await saveFeedItems(source, [item('trash'), item('deleted')], []);
    const rows = await listRecords();
    await updateTrash(
      rows.filter((row) => row.url === item('trash').url),
      'move',
    );
    await removePosts(rows.filter((row) => row.url === item('deleted').url).map((row) => row.id));
    const before = await listRecords();
    assert.ok(before.some((row) => row.deletedAt));
    assert.ok(before.some((row) => row.trashedAt));
    const candidates = ['kept', 'trash', 'deleted'];
    const device = { ...browserFeeds, send: async () => reply(...candidates, 'prior') };
    assert.equal(await saveFeedItems(source, candidates.map(item), ['再取得']), 0);
    const watch = await followFeed(device, source, session, [item('prior')]);
    assert.equal(await pollFeeds(device, watch.key), 0);
    assert.equal((await subscriptions())[0].problem, undefined);
    assert.deepEqual(await listRecords(), before);
  });

  test('取得済みの境界が見つからないときは過去分を保存せず定期実行を保留し、手動で再確認できる', async (t) => {
    let calls = 0;
    const device = {
      ...browserFeeds,
      send: async () => (++calls === 1 ? reply('unknown') : reply('new', 'known')),
    };
    const watch = await followFeed(device, source, session, [item('known')]);
    assert.equal(await pollFeeds(device, watch.key), 0);
    const [pending] = await subscriptions();
    assert.equal(pending.problem, 'gap');
    assert.deepEqual(pending.markers, watch.markers);
    t.mock.method(Date, 'now', () => pending.checkedAt + 2 * 60 * 60 * 1000);
    assert.equal(await pollFeeds(device), 0);
    assert.equal(calls, 1);
    assert.deepEqual(await listRecords(), []);
    assert.equal(await pollFeeds(device, watch.key), 1);
    assert.equal((await subscriptions())[0].problem, undefined);
    assert.deepEqual(
      (await listRecords()).map((row) => row.url),
      [item('new').url],
    );
  });

  test('取得処理を二重に開始せず、通信中に解除された応答を破棄する', async () => {
    let release!: () => void;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    let start!: () => void;
    const started = new Promise<void>((resolve) => {
      start = resolve;
    });
    let calls = 0;
    const device: FeedDevice = {
      ...browserFeeds,
      send: async () => {
        calls++;
        start();
        await wait;
        return reply('new', 'known');
      },
    };
    const watch = await followFeed(device, source, session, [item('known')]);
    const active = pollFeeds(device, watch.key);
    await started;
    try {
      assert.equal(await pollFeeds(device, watch.key), 0);
      await unfollowFeed(device, watch.key);
    } finally {
      release();
    }
    assert.equal(await active, 0);
    assert.equal(calls, 1);
    assert.equal(await browserFeeds.load(watch.key), '');
    assert.deepEqual(await subscriptions(), []);
    assert.deepEqual(await listRecords(), []);
    assert.deepEqual(await listPending(), []);
  });

  test('保存済みの資格情報と取得先の組み合わせが変わったら、別のサーバーへ送信しない', async () => {
    let calls = 0;
    const device = {
      ...browserFeeds,
      send: async () => {
        calls++;
        return reply('unexpected');
      },
    };
    const watch = await followFeed(device, source, session, [item('known')]);
    await setMeta('truefav:feed-watches-v1', [
      { ...watch, source: { ...source, origin: 'https://other.example.org' } },
    ]);
    assert.equal(await pollFeeds(device, watch.key), 0);
    assert.equal(calls, 0);
    assert.equal((await subscriptions())[0].problem, 'network');
    await unfollowFeed(device, watch.key);
    assert.equal(await browserFeeds.load(watch.key), '');
    assert.deepEqual(await subscriptions(), []);
  });

  test('端末の定期実行を開始できない場合は設定を残さず、最終解除時だけ定期実行を停止する', async () => {
    let allowed = false;
    const changes: (boolean | undefined)[] = [];
    const stored = new Map<string, string>();
    const device: FeedDevice = {
      async store(key, value) {
        stored.set(key, value);
      },
      async load(key) {
        return stored.get(key) ?? '';
      },
      async remove(key) {
        stored.delete(key);
      },
      async periodic(enabled) {
        changes.push(enabled);
        return allowed;
      },
      async send() {
        throw Error('Unexpected request');
      },
    };
    await assert.rejects(followFeed(device, source, session, [item('one')]));
    assert.equal(stored.size, 0);
    assert.deepEqual(await subscriptions(), []);
    allowed = true;
    const watch = await followFeed(device, source, session, [item('one')]);
    await assert.rejects(followFeed(device, { ...source, origin: 'MISSKEY.IO/' }, session, [item('one')]));
    const other = await followFeed(device, { ...source, kind: 'likes' }, session, [item('two')]);
    changes.length = 0;
    await unfollowFeed(device, watch.key);
    assert.deepEqual(changes, []);
    await unfollowFeed(device, other.key);
    assert.deepEqual(changes, [false]);
    assert.equal(stored.size, 0);
  });

  test('Chrome で許可がない場合は通信せず、取得中に取り消された場合も応答を保存しない', async (t) => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
    let allowed = false;
    const permissions = {
      async contains({ origins }: { origins: string[] }) {
        assert.deepEqual(origins, ['https://misskey.io/*']);
        return allowed;
      },
      async request() {
        return allowed;
      },
    };
    Object.defineProperty(globalThis, 'chrome', { configurable: true, value: { permissions } });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, 'chrome', previous);
      else Reflect.deleteProperty(globalThis, 'chrome');
    });
    const fetch = t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
      assert.equal(options.credentials, 'omit');
      assert.equal(options.redirect, 'error');
      assert.equal(options.referrerPolicy, 'no-referrer');
      assert.equal(options.cache, 'no-store');
      allowed = false;
      return Response.json(bookmarks('new', 'known'));
    });
    await assert.rejects(firstSession(browserFeeds, source, '', session.token));
    const watch = await followFeed(browserFeeds, source, session, [item('known')]);
    assert.equal(await pollFeeds(browserFeeds, watch.key), 0);
    assert.equal(fetch.mock.callCount(), 0);
    allowed = true;
    assert.equal(await pollFeeds(browserFeeds, watch.key), 0);
    assert.equal(fetch.mock.callCount(), 1);
    assert.equal(allowed, false);
    const [pending] = await subscriptions();
    assert.equal(pending.problem, 'network');
    assert.deepEqual(pending.markers, watch.markers);
    assert.deepEqual(await listRecords(), []);
  });

  test('Bluesky はセッションを一度だけ更新し、解除すると新しい更新トークンも破棄する', async () => {
    const bluesky: FeedSource = { site: 'bluesky', kind: 'bookmarks', origin: 'https://bsky.social' };
    const password = 'abcd-efgh-ijkl-mnop';
    const did = 'did:plc:abcdefghijklmnopqrstuvwx';
    const old = { did, accessJwt: 'fake.first.access', refreshJwt: 'fake.first.refresh' };
    const updated = { did, accessJwt: 'fake.second.access', refreshJwt: 'fake.second.refresh' };
    const requests: Parameters<FeedDevice['send']>[0][] = [];
    const device: FeedDevice = {
      ...browserFeeds,
      async send(request) {
        requests.push(request);
        switch (requests.length) {
          case 1:
            return response(old);
          case 2:
            return { status: 401, body: '' };
          case 3:
            return response(updated);
          case 4:
            return response({ bookmarks: [] });
          default:
            return { status: 200, body: '' };
        }
      },
    };
    await assert.rejects(firstSession(device, bluesky, 'sample.example.org', 'normal-password'));
    const auth = await firstSession(device, bluesky, '@sample.example.org', password);
    const first = {
      id: 'at://' + did + '/app.bsky.feed.post/post1',
      url: 'https://bsky.app/profile/sample.example.org/post/post1',
    };
    const watch = await followFeed(device, bluesky, auth, [first]);
    assert.equal(await pollFeeds(device, watch.key), 0);
    assert.equal((await subscriptions())[0].problem, undefined);
    const saved = await browserFeeds.load(watch.key);
    assert.ok(!saved.includes(password));
    assert.ok(!saved.includes(old.refreshJwt));
    assert.ok(saved.includes(updated.refreshJwt));
    await unfollowFeed(device, watch.key);
    assert.equal(await browserFeeds.load(watch.key), '');
    assert.deepEqual(
      requests.map((r) => [r.method, new URL(r.url).pathname.split('.').at(-1), r.headers.Authorization]),
      [
        ['POST', 'createSession', undefined],
        ['GET', 'getBookmarks', 'Bearer ' + old.accessJwt],
        ['POST', 'refreshSession', 'Bearer ' + old.refreshJwt],
        ['GET', 'getBookmarks', 'Bearer ' + updated.accessJwt],
        ['POST', 'deleteSession', 'Bearer ' + updated.refreshJwt],
      ],
    );
    assert.deepEqual(JSON.parse(requests[0].body!), { identifier: 'sample.example.org', password });
    assert.ok(requests.every((request) => new URL(request.url).origin === bluesky.origin));
    assert.ok(!JSON.stringify(requests.slice(1)).includes(password));
  });

  test('Bluesky で更新時に本人の ID が変わった場合、再試行や保存をしない', async () => {
    const bluesky: FeedSource = { site: 'bluesky', kind: 'bookmarks', origin: 'https://bsky.social' };
    const auth = {
      did: 'did:plc:abcdefghijklmnopqrstuvwx',
      token: 'invalid.jwt.access',
      refreshToken: 'fake.first.refresh',
    };
    let calls = 0;
    const device: FeedDevice = {
      ...browserFeeds,
      async send() {
        if (++calls === 1) return { status: 401, body: '' };
        return response({
          did: 'did:plc:abcdefghijklmnopqrstuvwy',
          accessJwt: 'fake.other.access',
          refreshJwt: 'fake.other.refresh',
        });
      },
    };
    let saved = false;
    await assert.rejects(
      readFeed(device, bluesky, auth, undefined, async () => {
        saved = true;
      }),
    );
    assert.equal(calls, 2);
    assert.equal(saved, false);
    assert.equal(auth.token, 'invalid.jwt.access');
  });

  test('YouTube の購読・取得経由の保存を拒否し、Takeout は選択した URL だけを保存する', async () => {
    const youtube = {
      site: 'youtube',
      kind: 'likes',
      origin: 'https://www.googleapis.com',
    } as unknown as FeedSource;
    const links = takeoutVideos(
      'Video ID,Playlist Video Creation Timestamp\nabcdefghijk,2025-01-01T00:00:00Z',
    );
    await assert.rejects(followFeed(browserFeeds, youtube, session, links), /Unsupported feed/);
    await assert.rejects(saveFeedItems(youtube, links, []), /Unsupported feed/);
    assert.deepEqual(await subscriptions(), []);
    assert.equal(await saveTakeoutLinks(links, [], () => false), 0);
    assert.deepEqual(await listRecords(), []);
    assert.equal(await saveTakeoutLinks(links, ['選択'], () => true), 1);
    assert.equal(await saveTakeoutLinks(links, [], () => true), 0);
    const [page] = await listRecords();
    assert.ok(page.kind === 'bookmark');
    assert.equal(page.url, links[0].url);
    assert.equal(page.social, undefined);
    assert.deepEqual(page.tags, ['選択']);
  });
});
