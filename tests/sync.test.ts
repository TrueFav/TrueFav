import 'fake-indexeddb/auto';
import { test, type TestContext } from 'node:test';
import RemoteStorage from 'remotestoragejs';
import { attached } from './image-fixture';
import assert from 'node:assert/strict';
import {
  parseStorageInfo,
  parseAuthorizationResult,
  requireHttps,
  startSync,
  connectStorage,
  disconnectStorage,
  syncNow,
  pendingMemoConflicts,
  choosePendingMemo,
  type SyncState,
} from '../src/lib/sync';
import {
  saveBookmark,
  savePost,
  getMeta,
  updateMemo,
  updateTags,
  listPending,
  listRecords,
  removePosts,
  listArticleIndexes,
  readArticleBodies,
  clearArticleIndex,
} from '../src/lib/repository';
import { gunzipSync, gzipSync } from 'node:zlib';
import { articleDigest, searchArticles } from '../src/lib/article-search';
import { registerSyncInput } from '../src/lib/sync-input';

const profile = {
  links: [
    {
      rel: 'remotestorage',
      href: 'https://storage.example/alice/',
      properties: {
        'http://remotestorage.io/spec/version': 'draft-dejong-remotestorage-12',
        'http://tools.ietf.org/html/rfc6749#section-4.2': 'https://auth.example/authorize',
      },
    },
  ],
};
test('storage discovery rejects insecure endpoints and missing protocol metadata', () => {
  assert.equal(parseStorageInfo('alice@example.com', profile).href, 'https://storage.example/alice');
  for (const url of [
    'http://storage.example/',
    'https://user:password@storage.example/',
    'javascript:alert(1)',
  ])
    assert.throws(() => requireHttps(url));
  assert.throws(() => parseStorageInfo('alice@example.com', { links: [] }));
  assert.throws(() =>
    parseStorageInfo('alice@example.com', {
      links: [{ ...profile.links[0], href: 'http://storage.example/' }],
    }),
  );
});
test('OAuth callback must match redirect origin, path and CSRF state', () => {
  const redirect = 'https://extensionid.chromiumapp.org/remotestorage';
  assert.equal(
    parseAuthorizationResult(`${redirect}#access_token=secret&state=nonce`, redirect, 'nonce').token,
    'secret',
  );
  assert.throws(() =>
    parseAuthorizationResult(`${redirect}#access_token=secret&state=wrong`, redirect, 'nonce'),
  );
  assert.throws(() =>
    parseAuthorizationResult(
      'https://evil.example/remotestorage#access_token=secret&state=nonce',
      redirect,
      'nonce',
    ),
  );
  assert.throws(() =>
    parseAuthorizationResult(
      'https://extensionid.chromiumapp.org/another#access_token=secret&state=nonce',
      redirect,
      'nonce',
    ),
  );
  assert.throws(() =>
    parseAuthorizationResult(`${redirect}#error=access_denied&state=nonce`, redirect, 'nonce'),
  );
});

// Runs the installed rs.js implementation against a small HTTP protocol fixture.
// This verifies cache lifecycle, conditional PUTs and upload acknowledgement; it
// deliberately does not claim to test a real provider's authorization UI.
test(
  'real rs.js uploads, imports remote edits, retains tombstones and preserves posts on disconnect',
  { timeout: 25_000 },
  async (context) => {
    const originalFetch = globalThis.fetch;
    const originalChrome = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
    const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    // この試験では rs.js の localStorage キャッシュを使う。再接続時には一覧走査も行われる。
    const storage: Record<string, unknown> = {};
    Object.defineProperties(storage, {
      length: { get: () => Object.keys(storage).length },
      key: { value: (i: number) => Object.keys(storage)[i] ?? null },
      getItem: { value: (key: string) => storage[key] ?? null },
      setItem: {
        value: (key: string, value: string) => {
          storage[key] = String(value);
        },
      },
      removeItem: {
        value: (key: string) => {
          delete storage[key];
        },
      },
    });
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        locks: {
          request: async (_name: string, _options: unknown, callback: () => Promise<void>) => callback(),
        },
      },
    });
    Object.defineProperty(globalThis, 'chrome', {
      configurable: true,
      value: {
        runtime: { id: 'extensionid' },
        permissions: { request: async () => true },
        identity: {
          getRedirectURL: (path: string) => `https://extensionid.chromiumapp.org/${path}`,
          launchWebAuthFlow: async ({ url }: { url: string }) => {
            const auth = new URL(url);
            return `${auth.searchParams.get('redirect_uri')}#access_token=test-token&expires_in=3600&state=${auth.searchParams.get('state')}`;
          },
        },
      },
    });
    let revision = 1,
      requests = 0,
      articleTransfers = 0;
    let failVerificationFor: string | undefined;
    let slowVerificationFor: string | undefined;
    let duringVerification: ((path: string) => Promise<Response | undefined>) | undefined;
    const files = new Map<string, { value: unknown; revision: number }>();
    globalThis.fetch = async (input, options = {}) => {
      requests++;
      const url = new URL(String(input));
      if (url.pathname === '/.well-known/webfinger') return Response.json(profile);
      assert.equal(url.origin, 'https://storage.example');
      assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer test-token');
      const path = url.pathname.slice('/alice/'.length);
      if (path.startsWith('truefav/articles/') && !path.endsWith('/')) articleTransfers++;
      const headers = new Headers(options.headers);
      const file = files.get(path);
      if (options.method === 'PUT') {
        if (
          (headers.get('If-None-Match') === '*' && file) ||
          (headers.has('If-Match') && headers.get('If-Match') !== `"${file?.revision}"`)
        )
          return new Response(null, { status: 412 });
        files.set(path, { value: JSON.parse(String(options.body)), revision: ++revision });
        return new Response(null, { status: 201, headers: { ETag: `"${revision}"` } });
      }
      if (path.endsWith('/')) {
        if (headers.get('If-None-Match') === `"${revision}"`)
          return new Response(null, { status: 304, headers: { ETag: `"${revision}"` } });
        const items: Record<string, { ETag: string }> = {};
        for (const [name, entry] of files)
          if (name.startsWith(path)) {
            const rest = name.slice(path.length),
              slash = rest.indexOf('/');
            const key = slash < 0 ? rest : rest.slice(0, slash + 1);
            items[key] = { ETag: String(slash < 0 ? entry.revision : revision) };
          }
        return Response.json(
          { '@context': 'http://remotestorage.io/spec/folder-description', items },
          { headers: { ETag: `"${revision}"` } },
        );
      }
      if (!file) return new Response(null, { status: 404 });

      // キャッシュの更新確認は通し、送信結果を直接読み直すときだけ失敗させる。
      if (duringVerification && !headers.has('If-None-Match')) {
        const response = await duringVerification(path);
        if (response) return response;
      }
      if (path === failVerificationFor && !headers.has('If-None-Match'))
        return new Response(null, { status: 503 });
      if (path === slowVerificationFor && !headers.has('If-None-Match'))
        await new Promise((resolve) => setTimeout(resolve, 80));

      if (headers.get('If-None-Match') === `"${file.revision}"`)
        return new Response(null, { status: 304, headers: { ETag: `"${file.revision}"` } });
      return Response.json(file.value, { headers: { ETag: `"${file.revision}"` } });
    };
    const scope = context.mock.method(RemoteStorage.prototype, 'scope');
    let status: SyncState = { status: 'standby' };
    const stop = startSync((value) => {
      status = value;
    });
    try {
      const waitFor = async (predicate: () => boolean) => {
        for (let i = 0; i < 200 && !predicate(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
        assert.ok(predicate(), JSON.stringify(status));
      };
      await waitFor(() => status.status === 'local');
      assert.equal(requests, 0, 'local-only launch must not contact a provider');
      // Cross the rs.js thread limit even when this test runs in isolation.
      for (let i = 0; i < 12; i++)
        await savePost({
          kind: 'post',
          id: String(9600 + i),
          text: '初回同期',
          author: { name: 'Fixture', handle: 'fixture' },
          url: 'https://x.com/fixture/status/' + (9600 + i),
          postedAt: null,
          media: [],
          links: [],
          source: 'manual',
        });
      const textLinks = [{ start: 0, end: 5, url: 'https://example.org/article' }];
      await savePost({
        kind: 'post',
        id: '123',
        text: '保存テスト',
        author: { name: 'Alice', handle: 'alice' },
        url: 'https://x.com/alice/status/123',
        postedAt: null,
        media: [],
        links: [textLinks[0].url],
        textLinks,
        source: 'manual',
      });
      const bookmark = await saveBookmark(
        { title: '同期確認', url: 'https://test.example/note', text: '概要を同期', postedAt: '2025-12-10' },
        'capture',
        { text: '喫茶店にある振り子時計', truncated: false },
      );
      const work = { title: '夜明けの海', author: 'みなと', tags: ['風景', '海'] };
      const art = await saveBookmark(
        {
          url: 'https://www.pixiv.net/artworks/9651708',
          title: '',
          text: '',
          memo: '海の配色',
          pixiv: work,
          postedAt: '2026-01-12T19:20:00+09:00',
        },
        'capture',
        undefined,
        'like',
      );
      const clip = { url: 'https://www.youtube.com/watch?v=desc1234567', title: '本棚づくり', text: '' };
      const video = await saveBookmark({ ...clip, postedAt: '2025-02-04' }, 'capture', undefined, 'like');
      const reel = await saveBookmark(
        {
          url: 'https://www.instagram.com/reel/SyncTest1/',
          title: '',
          text: '夕暮れの湖',
          instagram: { author: '夕景ノート' },
          attachments: attached(),
        },
        'capture',
        undefined,
        'bookmark',
      );
      const socialPosts = await Promise.all(
        (['bluesky', 'misskey'] as const).map((network) =>
          saveBookmark(
            {
              url:
                network === 'bluesky'
                  ? 'https://bsky.app/profile/sky.example/post/3abc4567'
                  : 'https://sora.example/notes/ac9d2',
              title: '',
              text: '海岸線',
              postedAt: '2026-11-22T04:00:00Z',
            },
            'capture',
            undefined,
            'bookmark',
            {
              network,
              author: { name: '空', handle: network === 'bluesky' ? 'sky.example' : 'sky@sora.example' },
            },
          ),
        ),
      );
      await saveBookmark({ ...clip, text: '仕上げに蜜蝋ワックス' }, 'append-description');
      await connectStorage('alice@example.com');
      assert.equal(status.status, 'connected', JSON.stringify(status));
      assert.ok(files.has('truefav/posts/9611.json'));
      assert.equal((files.get('truefav/posts/123.json')?.value as { text: string }).text, '保存テスト');
      assert.deepEqual(
        (files.get('truefav/posts/' + art.id + '.json')?.value as { pixiv: unknown }).pixiv,
        work,
      );
      assert.equal(
        (files.get('truefav/posts/' + art.id + '.json')?.value as { memo: string }).memo,
        '海の配色',
      );
      assert.equal(files.has('truefav/articles/' + art.id + '.json'), false);
      assert.equal(
        (files.get('truefav/posts/' + art.id + '.json')?.value as typeof art).postedAt,
        '2026-01-12T10:20:00.000Z',
      );
      const videoRecord = files.get('truefav/posts/' + video.id + '.json')?.value as {
        text: string;
        postedAt: string;
        social: { actions: string[] };
      };
      assert.equal(videoRecord.postedAt, '2025-02-04');
      const reelRecord = files.get('truefav/posts/' + reel.id + '.json')?.value as typeof reel;
      assert.equal(reelRecord.instagram?.author, '夕景ノート');
      assert.deepEqual(reelRecord.attachments, attached());
      assert.equal(reelRecord.text, '夕暮れの湖');
      assert.doesNotMatch(JSON.stringify(reelRecord), /embed\/captioned|data:video/);
      assert.equal(videoRecord.text, '仕上げに蜜蝋ワックス');
      assert.deepEqual(videoRecord.social.actions, ['like']);
      assert.equal(files.has('truefav/articles/' + video.id + '.json'), false);
      for (const page of socialPosts) {
        const synced = files.get('truefav/posts/' + page.id + '.json')?.value as typeof page;
        assert.deepEqual(synced.social, page.social);
        assert.equal(synced.text, '海岸線');
        assert.equal(synced.postedAt, page.postedAt);
        assert.deepEqual(synced.tags, page.tags);
      }
      assert.equal(
        (files.get('truefav/posts/' + bookmark.id + '.json')?.value as { text: string }).text,
        '概要を同期',
      );
      assert.equal(
        (files.get('truefav/posts/' + bookmark.id + '.json')?.value as { postedAt: string }).postedAt,
        '2025-12-10',
      );
      const path = 'truefav/articles/' + bookmark.id + '.json';
      const uploaded = files.get(path)!.value as { gzip: string; digest: string; updatedAt: string };
      assert.equal(gunzipSync(Buffer.from(uploaded.gzip, 'base64')).toString(), '喫茶店にある振り子時計');
      assert.ok(!JSON.stringify(uploaded).includes('bits'));
      const transfers = articleTransfers;
      assert.deepEqual(await listPending(), []);

      await context.test('送信確認が503で失敗したら、復旧までの編集も含めて再同期する', async () => {
        const id = '9600';
        const file = `truefav/posts/${id}.json`;
        const remoteMemo = () => (files.get(file)!.value as { memo: string }).memo;
        const previousSync = status.lastSynced;
        assert.ok(previousSync);

        await updateMemo(id, '確認待ちのメモ');
        await updateMemo('9601', '確認に時間がかかるメモ');
        failVerificationFor = file;
        slowVerificationFor = 'truefav/posts/9601.json';
        try {
          await assert.rejects(syncNow(), /保存先で投稿を確認できませんでした/);
          assert.equal(remoteMemo(), '確認待ちのメモ');
          assert.equal(status.status, 'error');
          assert.equal(status.lastSynced, previousSync);
          assert.equal(await getMeta('truefav:last-sync'), previousSync);
          // 同時に確認した9601は、失敗を知らせる時点ですでに確定している。
          assert.deepEqual(
            (await listPending()).map((post) => post.id),
            [id],
          );

          await updateMemo(id, '通信が戻る前に追記');
        } finally {
          failVerificationFor = undefined;
          slowVerificationFor = undefined;
        }

        await syncNow();
        assert.equal(status.status, 'connected');
        assert.equal(remoteMemo(), '通信が戻る前に追記');
        assert.equal((await listRecords()).find((post) => post.id === id)?.memo, remoteMemo());
        assert.deepEqual(await listPending(), []);
      });

      await context.test('最終同期日時の保存で容量不足が起きても前回の成功日時を表示する', async (t) => {
        const previous = status.lastSynced;
        const put = IDBObjectStore.prototype.put;
        let fail = true;
        t.mock.method(
          IDBObjectStore.prototype,
          'put',
          function (this: IDBObjectStore, ...args: Parameters<typeof put>) {
            if (fail && this.name === 'meta' && args[1] === 'truefav:last-sync') {
              fail = false;
              throw new DOMException('空き容量がありません。', 'QuotaExceededError');
            }
            return put.apply(this, args);
          },
        );

        await assert.rejects(syncNow(), { name: 'QuotaExceededError' });
        assert.equal(status.status, 'error');
        assert.match(status.message ?? '', /空き容量/);
        assert.equal(status.lastSynced, previous);
        assert.equal(await getMeta('truefav:last-sync'), previous);

        await syncNow();
        assert.equal(status.status, 'connected');
        assert.notEqual(status.lastSynced, previous);
        assert.equal(await getMeta('truefav:last-sync'), status.lastSynced);
      });

      await context.test('本文照合中に編集が続く場合は再試行を打ち切り、最新の編集を保留する', async (t) => {
        const previous = status.lastSynced;
        const serve = globalThis.fetch;
        const id = '9602';
        let edits = 0;
        const intercepted = t.mock.method(globalThis, 'fetch', async (...args: Parameters<typeof fetch>) => {
          if (new URL(String(args[0])).pathname === '/alice/truefav/articles/') {
            assert.ok(edits < 4);
            await updateMemo(id, '追記' + ++edits);
          }
          return serve(...args);
        });
        await assert.rejects(syncNow(), /変更が続いています/);
        intercepted.mock.restore();
        assert.equal(edits, 3);
        assert.equal(status.lastSynced, previous);
        assert.equal(await getMeta('truefav:last-sync'), previous);
        assert.equal((await listPending()).find((row) => row.id === id)?.memo, '追記3');

        await syncNow();
        assert.equal((files.get('truefav/posts/9602.json')!.value as { memo: string }).memo, '追記3');
        assert.deepEqual(await listPending(), []);
      });

      await context.test('送信の確認中に再編集したカードは最新版の送信確認まで同期待ちに残す', async () => {
        const id = '9602';
        const file = `truefav/posts/${id}.json`;
        const seen: string[] = [];
        await updateMemo(id, '最初のメモ');
        duringVerification = async (path) => {
          if (path !== file) return;
          seen.push((files.get(file)!.value as { memo: string }).memo);
          if (seen.length === 1) await updateMemo(id, '確認中の追記');
          assert.ok((await listPending()).some((post) => post.id === id && post.memo === '確認中の追記'));
          return undefined;
        };
        try {
          await Promise.all([syncNow(), syncNow()]);
          assert.deepEqual(seen, ['最初のメモ', '確認中の追記']);
          assert.deepEqual(await listPending(), []);
          assert.equal(status.status, 'connected');
        } finally {
          duringVerification = undefined;
        }
      });

      await context.test(
        '照合後の取り込みは1回だけ。同じ同期内に送信し、受信先の停止時も通常の同期は継続する',
        async () => {
          const id = '9602';
          const file = 'truefav/posts/9602.json';
          let pulls = 0;
          const stop = registerSyncInput(async (active) => {
            if (!active()) return;
            pulls++;
            if (pulls > 1) throw new Error('AI offline');
            await updateMemo(id, '自動で反映した追記');
          });
          try {
            await Promise.all([syncNow(), syncNow()]);
            assert.equal(pulls, 1);
            assert.deepEqual(await listPending(), []);
            assert.equal((files.get(file)!.value as { memo: string }).memo, '自動で反映した追記');
            await updateMemo(id, '通常の編集');
            await syncNow();
            assert.equal(pulls, 2);
            assert.equal((files.get(file)!.value as { memo: string }).memo, '通常の編集');
            assert.equal(status.status, 'connected');
          } finally {
            stop();
          }
        },
      );
      await context.test('キャッシュと送信内容が一致しても直接確認で別のメモが届けば両方を残す', async () => {
        const id = '9606';
        const file = 'truefav/posts/' + id + '.json';
        const saved = () => files.get(file)!.value as { memo: string; updatedAt: string };
        await updateMemo(id, 'PC から送信');

        // 転送後のキャッシュを読み終えてから、保存先の確認が届くまでの間にスマホが更新。
        duringVerification = async (path) => {
          if (path !== file) return;
          duringVerification = undefined;
          assert.equal(saved().memo, 'PC から送信');
          const value = { ...saved(), memo: 'スマホから送信', updatedAt: '2099-03-01T00:00:00.000Z' };
          files.set(file, { value, revision: ++revision });
          return Response.json(value, { headers: { ETag: '"' + revision + '"' } });
        };
        try {
          await syncNow();
          assert.equal(status.pendingMemoCount, 1);
          assert.equal((await listPending()).find((post) => post.id === id)?.memo, 'PC から送信');
          assert.equal(saved().memo, 'スマホから送信');
          const [conflict] = pendingMemoConflicts();
          assert.equal(conflict.remoteMemo, 'スマホから送信');
          await syncNow();
          assert.deepEqual(pendingMemoConflicts(), [conflict]);
          await choosePendingMemo(conflict, 'remote');
          await syncNow();
          assert.deepEqual(await listPending(), []);
        } finally {
          duringVerification = undefined;
        }
      });

      await context.test(
        '未受信のメモとぶつかったカードだけを保留し、選択後も再変更を見落とさない',
        async () => {
          const id = '9604';
          const file = 'truefav/posts/' + id + '.json';
          const saved = () => files.get(file)!.value as { memo?: string; updatedAt: string };
          function phone(memo: string, second: number) {
            files.set(file, {
              value: {
                ...saved(),
                memo,
                updatedAt: new Date(Date.UTC(2099, 1, 1, 0, 0, second)).toISOString(),
              },
              revision: ++revision,
            });
          }
          const last = status.lastSynced;
          const local = async () => (await listRecords()).find((post) => post.id === id)!.memo;

          phone('スマホで変更', 1);
          await updateMemo(id, 'PC で変更', '');
          await updateMemo('9605', '別カードは通常どおり同期', '');
          await syncNow();
          assert.equal(status.status, 'connected');
          assert.equal(status.pendingMemoCount, 1);
          assert.equal(status.lastSynced, last);
          assert.equal(
            (files.get('truefav/posts/9605.json')!.value as { memo: string }).memo,
            '別カードは通常どおり同期',
          );
          assert.equal(saved().memo, 'スマホで変更');
          assert.equal(await local(), 'PC で変更');
          assert.deepEqual(
            (await listPending()).map((post) => post.id),
            [id],
          );

          const [initial] = pendingMemoConflicts();
          assert.equal(initial.localMemo, 'PC で変更');
          assert.equal(initial.remoteMemo, 'スマホで変更');
          await assert.rejects(
            choosePendingMemo({ ...initial, remoteDaily: { later: true } }, 'local'),
            /メモの状態が変わりました/,
          );
          assert.deepEqual(pendingMemoConflicts(), [initial]);
          await syncNow();
          assert.deepEqual(pendingMemoConflicts(), [initial]);
          await choosePendingMemo(initial, 'local');
          assert.equal(pendingMemoConflicts().length, 0);
          assert.equal(saved().memo, 'スマホで変更');

          // 確定から実際の送信までにスマホが再び保存した場合も、自動で上書きしない。
          phone('さらに変更', 2);
          await syncNow();
          const [second] = pendingMemoConflicts();
          assert.equal(second.remoteMemo, 'さらに変更');
          await assert.rejects(choosePendingMemo(initial, 'remote'));
          await choosePendingMemo(second, 'remote');
          await syncNow();
          assert.equal(saved().memo, 'さらに変更');
          assert.equal(await local(), 'さらに変更');
          assert.equal(status.pendingMemoCount, 0);
          assert.deepEqual(await listPending(), []);
        },
      );

      await updateTags(['123'], ['あとで読む']);
      await updateMemo('123', '自分のメモ');
      await updateTags([bookmark.id], ['喫茶店']);
      await syncNow();
      assert.equal(articleTransfers, transfers, 'a tag edit does not transfer article bodies');
      assert.deepEqual((files.get('truefav/posts/123.json')?.value as { tags: string[] }).tags, [
        'あとで読む',
      ]);
      const remote = files.get('truefav/posts/123.json')!.value as Record<string, unknown>;
      assert.deepEqual(remote.textLinks, textLinks);
      assert.equal(remote.memo, '自分のメモ');
      files.set('truefav/posts/123.json', {
        value: {
          ...remote,
          memo: '別端末のメモ',
          attachments: attached(),
          tags: ['別端末のタグ'],
          updatedAt: '2099-01-01T00:00:00.000Z',
        },
        revision: ++revision,
      });
      await new Promise((resolve) => setTimeout(resolve, 5));
      await syncNow();
      assert.deepEqual((await listRecords()).find((post) => post.id === '123')!.tags, ['別端末のタグ']);
      const restored = (await listRecords()).find((post) => post.id === '123');
      assert.ok(restored && restored.kind !== 'bookmark');
      assert.deepEqual(restored.textLinks, textLinks);
      assert.equal(restored.memo, '別端末のメモ');
      assert.deepEqual(restored.attachments, attached());
      const changed = '別の端末で取り込んだ天体観測の記事'.repeat(250);
      files.set(path, {
        value: {
          ...uploaded,
          updatedAt: '2099-02-01T00:00:00.000Z',
          truncated: true,
          digest: await articleDigest(changed, true),
          gzip: gzipSync(changed).toString('base64'),
        },
        revision: ++revision,
      });
      await syncNow();
      const indexes = await listArticleIndexes();
      assert.ok(indexes.get(bookmark.id)?.truncated);
      const hits = await searchArticles(
        [bookmark],
        indexes,
        '天体観測',
        readArticleBodies,
        new AbortController().signal,
      );
      assert.ok(hits.get(bookmark.id)?.excerpt?.includes('天体観測'));
      await clearArticleIndex();
      await syncNow();
      assert.equal((files.get(path)!.value as { digest: null }).digest, null);
      assert.equal('gzip' in (files.get(path)!.value as object), false);
      await syncNow();
      assert.equal((await listArticleIndexes()).has(bookmark.id), false);
      await removePosts(['123']);
      await syncNow();
      assert.ok((files.get('truefav/posts/123.json')?.value as { deletedAt: string }).deletedAt);
      assert.equal(
        (files.get('truefav/posts/123.json')?.value as { attachments?: unknown }).attachments,
        undefined,
      );

      for (const target of ['一覧', 'カード']) {
        await context.test(`${target}の通信失敗をすぐに通知し、再試行で未送信の編集を反映する`, async (t) => {
          const client = scope.mock.calls.at(-1)?.result;
          assert.ok(client);
          const rs = client.storage;
          const previousQueue = rs.sync;
          const handlers = rs._handlers.error.length;
          const previousSync = status.lastSynced;
          const timers = t.mock.method(globalThis, 'setTimeout');
          const cleared = t.mock.method(globalThis, 'clearTimeout');

          // rs.js は同じミリ秒の取得結果を maxAge=0 でも再利用する。
          // 通信失敗を試す間だけ、受信時刻を1ms前にして読み込みを省略させない。
          t.mock.method(previousQueue, 'now', () => Date.now() - 1);

          // rs.js 自身が error を通知し、読み込みの Promise を未完了のまま残す状況を再現する。
          const request = globalThis.fetch;
          let failed = false;
          let finishOldRead: (() => void) | undefined;
          t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, options?: RequestInit) => {
            const path = new URL(String(input)).pathname;
            const folder = '/alice/truefav/posts/';
            const match =
              target === '一覧' ? path === folder : path.startsWith(folder) && path.endsWith('.json');
            if (match && options?.method === 'GET' && rs.sync.stopped) {
              if (!failed) {
                failed = true;
                await new Promise((resolve) => setTimeout(resolve, 10));
                return new Response(null, { status: 503 });
              }
              if (target === 'カード' && !finishOldRead) {
                // 先頭の通信が失敗した後も、並行して読んでいる別のカードは応答待ち。
                await new Promise<void>((resolve) => {
                  finishOldRead = resolve;
                });
                const headers = new Headers(options.headers);
                headers.delete('If-None-Match');
                return request(input, { ...options, headers });
              }
            }
            return request(input, options);
          });

          const memo = target + 'の取得時に通信が切れた';
          await updateMemo('9604', memo);
          await new Promise((resolve) => setTimeout(resolve, 5));
          await assert.rejects(syncNow(), /ストレージと通信できませんでした/);
          assert.equal(failed, true);
          assert.equal(status.status, 'error');
          assert.equal(status.lastSynced, previousSync);
          assert.ok((await listPending()).some((post) => post.id === '9604' && post.memo === memo));
          assert.equal(rs._handlers.error.length, handlers);

          if (target === '一覧') {
            // 準備の段階で失敗すると、通常の同期後に予約するタイマーは作られない。
            t.mock.method(
              rs,
              'setRequestTimeout',
              () => {
                throw new Error('Internal error at https://example.invalid/?secret=private');
              },
              { times: 1 },
            );
            await assert.rejects(syncNow(), /同期できませんでした。接続状態を確認/);
            assert.equal(status.message, '同期できませんでした。接続状態を確認してください。');
            const scheduled = timers.mock.calls.filter((call) => call.arguments[1] === 30_000).at(-1);
            assert.ok(scheduled);
            assert.ok(!cleared.mock.calls.some((call) => call.arguments[0] === scheduled.result));
          }

          const initialClients = scope.mock.callCount();
          const disconnect = t.mock.method(rs, 'disconnect');
          const retry = Promise.all([syncNow(), syncNow()]);
          if (target === 'カード') {
            assert.ok(finishOldRead);
            try {
              await new Promise((resolve) => setTimeout(resolve, 50));
              assert.equal(disconnect.mock.callCount(), 0, '古い通信が残る間はキャッシュを交換しない');
            } finally {
              finishOldRead();
            }
          }
          await retry;
          assert.equal(disconnect.mock.callCount(), 1);
          assert.equal(
            scope.mock.callCount(),
            initialClients + 1,
            '同時に再試行しても一度だけ接続を作り直す',
          );
          assert.equal(status.status, 'connected');
          assert.notEqual(rs.sync, previousQueue, '失敗した読み込みのキューを再利用しない');
          assert.equal(rs._handlers.error.length, handlers);
          assert.equal((files.get('truefav/posts/9604.json')!.value as { memo: string }).memo, memo);
          assert.deepEqual(await listPending(), []);

          const deadlines = timers.mock.calls.filter((call) => call.arguments[1] === 90_000);
          assert.ok(deadlines.length > 0);
          for (const timer of deadlines) {
            assert.ok(
              cleared.mock.calls.some((call) => call.arguments[0] === timer.result),
              '待機タイマーを解除する',
            );
          }
        });
      }

      await context.test('期限前に認証を拒否されたら、再接続まで送信せず未確認の編集を守る', async () => {
        const id = '9603';
        const file = `truefav/posts/${id}.json`;
        const last = status.lastSynced;
        await updateMemo(id, '送信の直後');
        duringVerification = async (path) =>
          path === file ? new Response(null, { status: 401 }) : undefined;
        try {
          await assert.rejects(syncNow(), /認証/);
          assert.equal(status.status, 'error');
          assert.equal(status.lastSynced, last);
          assert.ok((await listPending()).some((post) => post.id === id));
          const before = requests;
          await updateMemo(id, '再接続前の追記');
          await assert.rejects(syncNow(), /認証/);
          assert.equal(requests, before);
        } finally {
          duringVerification = undefined;
        }
        await connectStorage('alice@example.com');
        assert.equal(status.status, 'connected');
        assert.equal((files.get(file)!.value as { memo: string }).memo, '再接続前の追記');
        assert.deepEqual(await listPending(), []);
      });

      await context.test('同じアドレスで再接続しても、保存先URLの変更は自動で受け入れない', async () => {
        const old = profile.links[0].href;
        const key = 'truefav:sync-credentials';
        const saved = await getMeta(key);
        const before = requests;
        try {
          profile.links[0].href = 'https://storage.example/another/';
          await assert.rejects(connectStorage('alice@example.com'), /接続を解除/);
          assert.equal(requests, before + 1, '保存先の検出だけを行い、カードは転送しない');
          assert.deepEqual(await getMeta(key), saved);
        } finally {
          profile.links[0].href = old;
        }
        await syncNow();
        assert.equal(status.status, 'connected');
      });

      // PUT の前後で通信を切る。送信の試みと保存先で実際に確定した変更は別々に数える。
      async function interruptUpload(t: TestContext, id: string, ...failures: ('before' | 'after')[]) {
        const file = 'truefav/posts/' + id + '.json';
        const remote = () => files.get(file)!.value as { memo?: string; updatedAt: string };
        const original = remote().memo;
        const last = status.lastSynced;
        const attempts: string[] = [];
        const saved: string[] = [];
        const request = globalThis.fetch;
        t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, options?: RequestInit) => {
          if (options?.method !== 'PUT' || new URL(String(input)).pathname !== '/alice/' + file) {
            return request(input, options);
          }

          const when = failures[attempts.length];
          const memo = JSON.parse(String(options.body)).memo;
          attempts.push(memo);
          if (when === 'before') throw new TypeError('offline');
          const response = await request(input, options);
          if (response.ok) saved.push(memo);
          if (when === 'after') throw new TypeError('offline');
          return response;
        });

        await updateMemo(id, '送信中のメモ');
        await assert.rejects(syncNow(), /ストレージと通信できませんでした/);
        assert.equal(status.status, 'error');
        assert.equal(status.lastSynced, last);
        assert.equal((await listPending()).find((item) => item.id === id)?.memo, '送信中のメモ');
        assert.deepEqual(attempts, ['送信中のメモ']);
        assert.equal(remote().memo, failures[0] === 'after' ? '送信中のメモ' : original);
        return { file, remote, attempts, saved };
      }

      await context.test('PUT が届く前に切断したら、復旧時は追記後のメモだけを送る', async (t) => {
        const id = '9607';
        const { attempts, saved, remote } = await interruptUpload(t, id, 'before');
        assert.ok(localStorage.getItem('remotestorage:cache:nodes:/truefav/posts/9607.json'));
        localStorage.setItem('truefav:preferences', '表示設定');
        await updateMemo(id, '切断中の追記');
        await Promise.all([syncNow(), syncNow()]);
        assert.equal(status.status, 'connected');
        assert.equal(localStorage.getItem('truefav:preferences'), '表示設定');
        assert.deepEqual(attempts, ['送信中のメモ', '切断中の追記']);
        assert.deepEqual(saved, ['切断中の追記']);
        assert.equal(remote().memo, '切断中の追記');
        assert.deepEqual(await listPending(), []);
      });

      await context.test('PUT の応答だけ失った場合は、保存済みのメモを再送しない', async (t) => {
        const { attempts, saved } = await interruptUpload(t, '9608', 'after');
        await syncNow();
        await syncNow();
        assert.equal(status.status, 'connected');
        assert.deepEqual(attempts, ['送信中のメモ']);
        assert.deepEqual(saved, ['送信中のメモ']);
        assert.deepEqual(await listPending(), []);
      });

      await context.test('PUT の応答を失ってから追記しても自分の送信分と競合しない', async (t) => {
        const id = '9609';
        const { attempts, saved, remote } = await interruptUpload(t, id, 'after');
        await updateMemo(id, '応答を待たずに追記');
        await syncNow();
        assert.equal(status.pendingMemoCount, 0);
        assert.deepEqual(attempts, ['送信中のメモ', '応答を待たずに追記']);
        assert.deepEqual(saved, attempts);
        assert.equal(remote().memo, '応答を待たずに追記');
        assert.deepEqual(await listPending(), []);
      });

      await context.test('PUT の応答を失っている間に別端末が編集したら再送せず両方を保留する', async (t) => {
        const id = '9610';
        const { file, attempts, remote } = await interruptUpload(t, id, 'after');
        await updateMemo(id, 'PC が切断中に追記');
        files.set(file, {
          value: { ...remote(), memo: 'スマホの変更', updatedAt: '2099-04-01T00:00:00.000Z' },
          revision: ++revision,
        });
        await syncNow();
        assert.deepEqual(attempts, ['送信中のメモ']);
        assert.equal(remote().memo, 'スマホの変更');
        const conflict = pendingMemoConflicts().find((item) => item.id === id);
        assert.ok(conflict);
        assert.equal(conflict.localMemo, 'PC が切断中に追記');
        assert.equal(conflict.remoteMemo, 'スマホの変更');
        await choosePendingMemo(conflict, 'remote');
        await syncNow();
        assert.deepEqual(await listPending(), []);
      });

      await context.test('前回の保存を確認した直後に再び切断しても、自分の保存分と競合しない', async (t) => {
        const id = '9611';
        const { attempts, saved, remote } = await interruptUpload(t, id, 'after', 'before');
        await updateMemo(id, '切断中の追記');
        await assert.rejects(syncNow(), /ストレージと通信できませんでした/);
        assert.equal(remote().memo, '送信中のメモ');
        assert.deepEqual(attempts, ['送信中のメモ', '切断中の追記']);
        assert.deepEqual(saved, ['送信中のメモ']);

        await syncNow();
        assert.equal(status.pendingMemoCount, 0);
        assert.deepEqual(saved, ['送信中のメモ', '切断中の追記']);
        assert.equal(remote().memo, '切断中の追記');
        assert.deepEqual(await listPending(), []);
      });

      const previousTime = Date.now,
        beforeExpiry = requests;
      try {
        Date.now = () => previousTime() + 3_700_000;
        await assert.rejects(syncNow(), /認証が切れました/);
        assert.equal(requests, beforeExpiry, 'an expired token must not be sent');
      } finally {
        Date.now = previousTime;
      }
      await connectStorage(status.address!);
      assert.equal(status.status, 'connected');
      await disconnectStorage();
      assert.equal(status.status, 'local');
      assert.equal(
        (await listRecords()).filter((post) => post.id === '123').length,
        1,
        'disconnect preserves the local record and tombstone',
      );
      assert.equal((await listPending()).filter((post) => post.id === '123').length, 1);
    } finally {
      stop();
      await new Promise((resolve) => setTimeout(resolve, 100));
      globalThis.fetch = originalFetch;
      for (const [key, descriptor] of [
        ['chrome', originalChrome],
        ['localStorage', originalStorage],
        ['navigator', originalNavigator],
      ] as const) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
    }
  },
);
