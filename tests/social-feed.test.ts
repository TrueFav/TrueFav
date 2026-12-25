import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FeedHttpError,
  feeds,
  validateSource,
  type FeedKind,
  type FeedSite,
  type FeedSource,
  type FeedTransport,
} from '../src/integrations/social-feed';
import { socialLink } from '../src/lib/social';
import { takeoutVideos } from '../src/integrations/youtube/feed-takeout';

const token = 'fake.access-token';

test('YouTube Takeout の動画 CSV は5言語の列名から ID だけを取り出し、重複をまとめる', () => {
  for (const header of [
    '"Video ID","Playlist Video Creation Timestamp"',
    '動画 ID,再生リストの動画の作成タイムスタンプ',
    '동영상 ID,재생목록 동영상 생성 타임스탬프',
    '视频 ID,播放列表视频创建时间戳',
    '影片 ID,播放清單影片的建立時間戳記',
  ]) {
    const row = '"a-bcd_fghij",2025-02-10T05:02:03+00:00';
    assert.deepEqual(takeoutVideos('\ufeff' + header + '\r\n' + row + '\r\n' + row), [
      { id: 'a-bcd_fghij', url: 'https://www.youtube.com/watch?v=a-bcd_fghij' },
    ]);
  }
});

test('YouTube Takeout の旧形式は改行を含む概要を読み飛ばす', () => {
  const text =
    'Playlist Id,Channel Id,Title\np,c,"name,\nmultiline"\n\nVideo Id,Time Added\nabcdefghijk,2024-01-02T12:34:56Z';
  assert.deepEqual(takeoutVideos(text), [
    { id: 'abcdefghijk', url: 'https://www.youtube.com/watch?v=abcdefghijk' },
  ]);
});

test('YouTube Takeout は列違い、不正な動画 ID・時刻・引用符、2,000行超を全体で拒否する', () => {
  const head = 'Video ID,Playlist Video Creation Timestamp\n';
  const row = 'abcdefghijk,2025-01-01T00:00:00Z\n';
  for (const csv of [
    '',
    head,
    'User ID,Password\n' + row,
    head + row + 'bad,"x',
    head + row.replace('abcdefghijk', '=abcdefghij'),
    head + row.replace('abcdefghijk', '1234567#xyz'),
    head + row + 'abcdefghijk,=1+1',
    head + row.trim() + ',extra',
    head + row.repeat(2001),
  ])
    assert.throws(() => takeoutVideos(csv), SyntaxError);
  assert.equal(takeoutVideos(head + row.repeat(2000)).length, 1);
});
const plugin = (site: FeedSite) => feeds.find((feed) => feed.site === site)!;
const source = (site: FeedSite, kind: FeedKind, playlist?: string): FeedSource => ({
  site,
  kind,
  origin: plugin(site).defaultOrigin,
  playlist,
});
const response = (data: unknown, link?: string) => ({ status: 200, body: JSON.stringify(data), link });

async function page(input: FeedSource, data: unknown[], cursor?: string, link?: string) {
  const requests: Parameters<FeedTransport>[0][] = [];
  const result = await plugin(input.site).read(input, token, cursor, async (request) => {
    assert.equal(new URL(request.url).origin, input.origin);
    assert.ok(!request.url.includes(token));
    if (input.site === 'misskey') {
      assert.equal(request.method, 'POST');
      assert.deepEqual(request.headers, { 'Content-Type': 'application/json' });
      assert.equal(JSON.parse(request.body!).i, token);
    } else {
      assert.equal(request.method, 'GET');
      assert.deepEqual(request.headers, { Authorization: 'Bearer ' + token });
      assert.equal(request.body, undefined);
    }
    requests.push(request);
    return response(data.shift(), link);
  });
  assert.equal(data.length, 0);
  for (const item of result.items) {
    assert.equal(socialLink(new URL(item.url).origin, item.url, input.site), item.url);
  }
  return { ...result, urls: requests.map((request) => new URL(request.url)), requests };
}

test('取得元は登録された組合せと公開 HTTPS ホストだけに限定する', async () => {
  const sample = source('mastodon', 'likes');
  assert.deepEqual(validateSource({ ...sample, origin: ' Fedi.Example.org/ ', playlist: 'extra' }), {
    site: 'mastodon',
    kind: 'likes',
    origin: 'https://fedi.example.org',
  });
  let calls = 0;
  const send = async () => {
    calls++;
    return response([]);
  };
  for (const origin of [
    'http://server.org',
    'https://localhost',
    'https://127.0.0.1',
    'https://192.168.0.1',
    'https://[::1]',
    'https://foo.lan',
    'https://internal.corp',
    'https://a.internal',
    'https://test.localhost',
    'https://mastodon.social:444',
    'https://x@other.org',
    'https://other.org/?redirect=x',
    'https://other.org/path',
    'https://instagram.com',
    'https://www.youtube.com',
  ]) {
    await assert.rejects(plugin('mastodon').read({ ...sample, origin }, token, undefined, send));
  }
  for (const site of ['bluesky', 'youtube'] as const) {
    await assert.rejects(
      plugin(site).read({ ...source(site, 'likes'), origin: 'https://other.org' }, token, undefined, send),
    );
  }
  await assert.rejects(plugin('misskey').read(sample, token, undefined, send));
  await assert.rejects(plugin('mastodon').read(sample, 'bad\r\nX-Other: x', undefined, send));
  await assert.rejects(plugin('mastodon').read(sample, token, 'https://other.org', send));
  await assert.rejects(plugin('misskey').read(source('misskey', 'likes'), token, 'x'.repeat(1025), send));
  assert.equal(calls, 0);
  assert.throws(() => validateSource(source('youtube', 'bookmarks')));
  for (const id of ['WL', 'HL', 'abc#token=oops', 'A'.repeat(129)])
    assert.throws(() => validateSource(source('youtube', 'playlist', id)));
});

test('Mastodon は公開投稿だけをローカル ID で読み、次の履歴 ID だけを再利用する', async () => {
  const input = source('mastodon', 'likes');
  const status = {
    id: '100',
    visibility: 'public',
    content: '<p>one &amp; two</p><script>bad</script><p>三</p>',
    account: { acct: 'tester@remote.org' },
    url: 'https://evil.org/wrong',
  };
  const link =
    '<https://mastodon.social/api/v1/favourites?limit=9&max_id=412&other=yes>; rel="next", <https://mastodon.social/api/v1/favourites?min_id=2>; rel="prev"';
  const result = await page(
    input,
    [
      [
        status,
        ...['unlisted', 'private', 'direct'].map((visibility) => ({ ...status, visibility })),
        { ...status, reblog: {} },
        { ...status, sensitive: true },
        { ...status, filtered: [{}] },
        { ...status, account: { acct: 'test/../../x' } },
      ],
    ],
    undefined,
    link,
  );
  assert.deepEqual(result.items, [
    {
      id: '100',
      author: 'tester@remote.org',
      url: 'https://mastodon.social/@tester@remote.org/100',
      text: 'one & two\n三',
    },
  ]);
  assert.equal(result.cursor, '412');
  const next = await page(input, [[]], result.cursor);
  assert.equal(next.urls[0].href, 'https://mastodon.social/api/v1/favourites?limit=40&max_id=412');
});

test('Mastodon は別のサーバー、別の取得先、重複した次ページをたどらない', async () => {
  const input = source('mastodon', 'bookmarks');
  for (const target of [
    'https://other.org/api/v1/bookmarks?max_id=12',
    '/api/v1/favourites?max_id=12',
    '/api/v1/bookmarks?max_id=12&max_id=13',
    '/api/v1/bookmarks?max_id=abc',
  ]) {
    const result = await page(input, [[]], undefined, '<' + target + '>; rel="next"');
    assert.equal(result.cursor, undefined);
    assert.equal(result.urls[0].pathname, '/api/v1/bookmarks');
  }
  await assert.rejects(page(input, [[]], '12', '</api/v1/bookmarks?max_id=12>; rel="next"'));
});

const did = 'did:plc:abcdefghijklmnopqrstuvwx';
const uri = 'at://' + did + '/app.bsky.feed.post/abc';
const post = {
  uri,
  author: { did, handle: 'sky.example.org' },
  record: { $type: 'app.bsky.feed.post', text: 'public' },
};

test('Bluesky は本人の DID でいいねを取得し、非ログイン時非表示やミュートを除く', async () => {
  const result = await page(
    source('bluesky', 'likes'),
    [
      { did },
      {
        cursor: 'next::2',
        feed: [
          post,
          { ...post, labels: [{ val: '!no-unauthenticated' }] },
          { ...post, author: { ...post.author, viewer: { muted: true } } },
          { ...post, author: { ...post.author, labels: [{ val: '!hide' }] } },
          { ...post, uri: uri.replace('abc', 'xyz') },
          { ...post, record: { ...post.record, labels: { values: [{ val: 'porn' }] } } },
        ].map((post) => ({ post })),
      },
    ],
    'opaque+/==',
  );
  assert.deepEqual(
    result.urls.map((url) => url.pathname),
    ['/xrpc/com.atproto.server.getSession', '/xrpc/app.bsky.feed.getActorLikes'],
  );
  assert.equal(result.urls[1].searchParams.get('actor'), did);
  assert.equal(result.urls[1].searchParams.get('cursor'), 'opaque+/==');
  assert.equal(result.cursor, 'next::2');
  assert.deepEqual(result.items, [
    {
      id: uri,
      url: 'https://bsky.app/profile/sky.example.org/post/abc',
      author: 'sky.example.org',
      text: 'public',
    },
  ]);
});

test('Bluesky の保存一覧から対象が一致する投稿だけを選ぶ', async () => {
  const result = await page(source('bluesky', 'bookmarks'), [
    {
      bookmarks: [
        { item: post, subject: { uri } },
        { item: post, subject: { uri: 'x' } },
        { item: { uri, blocked: true }, subject: { uri } },
        { item: { uri, notFound: true }, subject: { uri } },
      ],
    },
  ]);
  assert.equal(result.urls[0].pathname, '/xrpc/app.bsky.bookmark.getBookmarks');
  assert.equal(result.items.length, 1);
  await assert.rejects(page(source('bluesky', 'likes'), [{ did: 'not-a-did' }]));
});

const note = { id: 'abc', visibility: 'public', text: 'note', user: { username: 'alice' } };
test('Misskey のお気に入りはアカウント情報を要求せず、非公開を含む最後の履歴 ID から続ける', async () => {
  const history = Array.from({ length: 40 }, (_, index) => ({
    id: 'favorite' + index,
    note: index ? { ...note, visibility: ['home', 'specified', 'followers'][index % 3] } : note,
  }));
  const result = await page(source('misskey', 'bookmarks'), [history], 'prev');
  assert.equal(result.urls[0].pathname, '/api/i/favorites');
  assert.deepEqual(JSON.parse(result.requests[0].body!), { i: token, limit: 40, untilId: 'prev' });
  assert.equal(result.cursor, 'favorite39');
  assert.deepEqual(result.items, [
    { id: 'abc', author: 'alice@misskey.io', text: 'note', url: 'https://misskey.io/notes/abc' },
  ]);
});

test('Misskey のリアクションは自分の ID に限定し、隠されたノートを除外する', async () => {
  const reaction = { id: 'r1', user: { id: 'me' }, note };
  const result = await page(source('misskey', 'likes'), [
    { id: 'me' },
    [
      reaction,
      { ...reaction, user: { id: 'other' } },
      { ...reaction, note: { ...note, localOnly: true } },
      { ...reaction, note: { ...note, isHidden: true } },
      { ...reaction, note: { ...note, files: [{ isSensitive: true }] } },
    ],
  ]);
  assert.deepEqual(
    result.urls.map((url) => url.pathname),
    ['/api/i', '/api/users/reactions'],
  );
  assert.deepEqual(JSON.parse(result.requests[1].body!), { i: token, userId: 'me', limit: 40 });
  assert.equal(result.items.length, 1);
});

const videos = ['abcdefghijk', 'abcdefghij2', 'abcdefghij3', 'abcdefghij4'].map((id, index) => ({
  id,
  status: { privacyStatus: ['public', 'private', 'unlisted', 'public'][index] },
  snippet: { title: '一時表示の動画' },
}));
test('YouTube の高評価は公開動画の ID・URL・プレビュー用のタイトルだけを返す', async () => {
  const result = await page(
    source('youtube', 'likes'),
    [{ items: videos.slice(0, 3), nextPageToken: 'next' }],
    'prev',
  );
  assert.equal(result.urls[0].searchParams.get('myRating'), 'like');
  assert.equal(result.urls[0].searchParams.get('pageToken'), 'prev');
  assert.equal(result.cursor, 'next');
  assert.deepEqual(result.items, [
    { id: 'abcdefghijk', url: 'https://www.youtube.com/watch?v=abcdefghijk', title: '一時表示の動画' },
  ]);
});

test('YouTube の再生リストは動画ごとに公開範囲を照合し、指定外の ID を除く', async () => {
  const playlist = 'PL_Test_123456';
  const result = await page(source('youtube', 'playlist', playlist), [
    { items: ['abcdefghij3', 'abcdefghijk', 'abc&x=5'].map((videoId) => ({ contentDetails: { videoId } })) },
    { items: videos },
  ]);
  assert.equal(result.urls[0].searchParams.get('playlistId'), playlist);
  assert.equal(result.urls[1].searchParams.get('id'), 'abcdefghij3,abcdefghijk');
  assert.equal(result.urls[1].searchParams.has('pageToken'), false);
  assert.deepEqual(
    result.items.map((item) => item.id),
    ['abcdefghijk'],
  );
});

test('HTTP エラーでは状態だけを返し、不正な形式や過大な応答を拒否する', async () => {
  const input = source('mastodon', 'likes');
  const read = (status: number, body: string) =>
    plugin(input.site).read(input, token, undefined, async () => ({ status, body }));
  for (const status of [302, 401, 403, 429, 503]) {
    await assert.rejects(
      read(status, token),
      (e) => e instanceof FeedHttpError && e.status === status && !e.message.includes(token),
    );
  }
  await assert.rejects(read(200, token), /Invalid feed response/);
  await assert.rejects(read(200, ' '.repeat(4_000_001)), /too large/);
  await assert.rejects(read(200, '{}'), /Invalid feed page/);
  await assert.rejects(read(200, JSON.stringify(Array(41).fill({}))), /Invalid feed page/);
});
