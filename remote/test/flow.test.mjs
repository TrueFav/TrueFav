import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, digest, random, app, origin } from './runtime.mjs';

const day = 86_400_000;
test('D1移行時に既存の共有期間を延長せず、期限切れの内容やコードは使えない', async (t) => {
  const key = random(),
    invite = random();
  const { db, publish, authorize, close } = await setup({
    beforeUpgrade: (db) =>
      db
        .prepare(
          "INSERT INTO connections(id,provider,encrypted,publisher,invite,invite_until,digest,published,active_until) VALUES ('old','dropbox','mock',?,?,?,?,?,?)",
        )
        .bind(
          digest(key),
          digest(invite),
          Date.now() + 60_000,
          digest('mock'),
          Date.now() - 8 * day,
          Date.now() + day,
        )
        .run(),
  });
  t.after(close);
  assert.equal((await db.prepare('SELECT share_days FROM connections').first()).share_days, 7);
  assert.equal((await publish(key, 'invite')).status, 409);
  await assert.rejects(
    () => authorize(invite),
    (e) => e.actual === 400 && e.expected === 302,
  );
  await db
    .prepare('UPDATE connections SET published=?')
    .bind(Date.now() - 6 * day)
    .run();
  assert.equal((await publish(key, 'invite')).status, 200);
});

test('延長対応の確認と、正しい期間、コード、端末が揃った場合だけのペアリング', async (t) => {
  const { post, connect, publish, close } = await setup();
  t.after(close);
  assert.equal((await post('/publisher/capabilities', {})).status, 403);
  assert.equal(
    (await post('/publisher/pair-extended', {}, { Origin: 'https://invalid.example' })).status,
    403,
  );
  assert.deepEqual(await (await publish(null, 'capabilities')).json(), { shareDays: [7, 30, 90] });
  const verifier = random(),
    code = await connect(digest(verifier));
  const pair = (shareDays, proof = verifier) =>
    publish(null, 'pair-extended', { code, verifier: proof, shareDays });
  assert.equal((await publish(null, 'pair-extended', null)).status, 400);
  for (const invalid of [undefined, null, 7, 0, '30', 30.5, 91, [90]])
    assert.equal((await pair(invalid)).status, 400);
  assert.equal((await publish(null, 'pair', { code, verifier, shareDays: 90 })).status, 400);
  assert.equal((await pair(90, random())).status, 403);
  assert.equal((await pair(30)).status, 200);
  assert.equal((await pair(90)).status, 403);
});

test('更新中に90日の接続期限を過ぎた場合は、送信完了で再開しない', async (t) => {
  const { db, connect, publish, cloud, close } = await setup();
  t.after(close);
  const verifier = random(),
    code = await connect(digest(verifier));
  const { token } = await (await publish(null, 'pair-extended', { code, verifier, shareDays: 90 })).json();
  const data = { version: 1, scope: { tag: '資料', memos: false, files: false, allowed: [] }, items: [] };
  const original = cloud.handle;
  cloud.handle = async (request) => {
    if (request.url.endsWith('/files/upload'))
      await db.prepare('UPDATE connections SET active_until=1').run();
    return original(request);
  };
  assert.equal((await publish(token, 'publish', data)).status, 409);
  assert.equal((await db.prepare('SELECT digest FROM connections').first()).digest, null);
  assert.equal((await publish(token, 'invite')).status, 401);
  assert.equal((await publish(token, 'disconnect')).status, 200);
});

for (const days of [7, 30, 90]) {
  test('最終送信から' + days + '日で共有を止め、AIの検索、書き込み依頼、追加認可を拒否する', async (t) => {
    const { db, connect, publish, authorize, call, close } = await setup();
    t.after(close);
    const verifier = random(),
      code = await connect(digest(verifier));
    const paired = await (days === 7
      ? publish(null, 'pair', { code, verifier })
      : publish(null, 'pair-extended', { code, verifier, shareDays: days }));
    const { token, shareDays } = await paired.json();
    assert.equal(shareDays, days === 7 ? undefined : days);
    const data = {
      version: 1,
      scope: { tag: '資料', memos: true, files: false, allowed: ['note'] },
      items: [],
    };
    const update = () => publish(token, 'publish', data);
    const invite = async () => (await (await publish(token, 'invite')).json()).code;
    const age = (n) => {
      const published = Date.now() - n * day;
      return db
        .prepare('UPDATE connections SET published=?, active_until=?')
        .bind(published, published + 90 * day)
        .run();
    };
    assert.equal((await update()).status, 200);
    const active = await db.prepare('SELECT published, active_until, share_days FROM connections').first();
    assert.equal(active.share_days, days);
    assert.equal(active.active_until - active.published, 90 * day);
    const writer = await authorize(await invite(), true);
    const search = () => call(writer, 'tools/call', { name: 'search_bookmarks', arguments: {} });
    await age(days - 1);
    assert.equal((await search()).status, 200);
    const beforeExpiry = await invite();
    await age(days);
    // 90日の場合は共有と同時に接続自体が失効し、更新でも復活できない。
    const expired = days === 90 ? 401 : 409;
    assert.equal((await search()).status, expired);
    assert.equal(
      (await call(writer, 'tools/call', { name: 'create_note', arguments: { memo: '期限後' } })).status,
      expired,
    );
    for (const action of ['pending', 'invite', 'remove'])
      assert.equal((await publish(token, action)).status, expired);
    await assert.rejects(
      () => authorize(beforeExpiry),
      (e) => e.actual === 400 && e.expected === 302,
    );
    if (days === 90) {
      assert.equal((await update()).status, 401);
    } else {
      assert.equal((await update()).status, 200);
      assert.equal((await search()).status, 200);
      assert.equal((await db.prepare('SELECT share_days FROM connections').first()).share_days, days);
    }
    assert.equal((await publish(token, 'disconnect')).status, 200);
  });
}

test('Cloudflare Worker, プロバイダー認証、MCP OAuth、検索、承認待ち、停止を通す', async (t) => {
  const { db, send, post, connect, publish, authorize, call, cloud, close } = await setup();
  t.after(close);
  const challenge = await send('/mcp');
  assert.equal(challenge.status, 401);
  assert.match(challenge.headers.get('WWW-Authenticate'), /oauth-protected-resource/);
  const metadata = await (await send('/.well-known/oauth-protected-resource/mcp')).json();
  assert.equal(metadata.resource, origin + '/mcp');
  const discovery = await send('/.well-known/oauth-authorization-server');
  assert.equal(discovery.status, 200);
  const authorizationServer = await discovery.json();
  assert.equal(authorizationServer.issuer, origin);
  assert.deepEqual(metadata.authorization_servers, [origin]);
  assert.equal(authorizationServer.authorization_response_iss_parameter_supported, true);
  assert.equal(authorizationServer.registration_endpoint, origin + '/register');
  assert.ok(authorizationServer.code_challenge_methods_supported.includes('S256'));
  assert.equal(
    (await post('/register', { client_name: 'bad', redirect_uris: ['https://invalid.example/cb'] })).status,
    400,
  );
  assert.equal((await post('/mcp', {}, { Origin: 'https://invalid.example' })).status, 403);
  assert.equal((await post('/publisher/pair', {}, { Origin: 'https://invalid.example' })).status, 403);
  const verifier = random(),
    code = await connect(digest(verifier));
  assert.equal((await publish(null, 'pair', { code, verifier: random() })).status, 403);
  const auth = await publish(null, 'pair', { code, verifier });
  assert.equal(auth.status, 200);
  assert.equal(auth.headers.get('Access-Control-Allow-Origin'), app);
  const { token } = await auth.json();
  assert.equal((await publish(null, 'pair', { code, verifier })).status, 403);
  assert.equal((await call(token, 'ping')).status, 401);
  const date = '2026-12-16T00:00:00.000Z';
  const data = {
    version: 1,
    scope: { tag: 'AI用', memos: true, files: false, allowed: ['note'] },
    items: [
      {
        kind: 'note',
        id: 'web-' + 'a'.repeat(64),
        title: '架空の本',
        author: '',
        text: '',
        memo: 'favorite-blue',
        tags: ['AI用'],
        savedAt: date,
        updatedAt: date,
      },
    ],
  };
  assert.equal((await publish(token, 'publish', data)).status, 200);
  const invite = async () => (await (await publish(token, 'invite')).json()).code;
  const first = await invite();
  const reader = await authorize(first);
  await assert.rejects(
    () => authorize(first, true),
    (error) => error.actual === 400 && error.expected === 302,
  );
  const read = await call(reader, 'tools/list');
  assert.equal(read.status, 200);
  assert.ok(!(await read.json()).result.tools.find((t) => t.name === 'create_note'));
  const denied = await call(reader, 'tools/call', {
    name: 'create_note',
    arguments: { memo: 'read-only' },
  });
  assert.ok((await denied.json()).error);
  assert.deepEqual((await (await publish(token, 'pending')).json()).rows, []);
  const writer = await authorize(await invite(), true);
  const query = async () =>
    call(writer, 'tools/call', { name: 'search_bookmarks', arguments: { query: 'favorite-blue' } });
  const found = await query();
  assert.equal(found.status, 200);
  assert.equal((await found.json()).result.structuredContent.total, 1);
  assert.equal((await publish(writer, 'pending')).status, 401);
  const result = await call(writer, 'tools/call', {
    name: 'create_note',
    arguments: { memo: 'cloud-inbox' },
  });
  assert.equal(result.status, 200);
  const { status, requestId } = (await result.json()).result.structuredContent;
  assert.equal(status, 'queued');
  const waiting = async () => (await (await publish(token, 'pending')).json()).rows;
  assert.equal((await waiting())[0].memo, 'cloud-inbox');
  assert.equal((await publish(token, 'remove', { id: requestId })).status, 200);
  assert.deepEqual(await waiting(), []);
  const state = JSON.stringify(await db.prepare('SELECT * FROM connections').all());
  for (const secret of ['favorite-blue', 'cloud-inbox', 'cloud-refresh', writer, first, token, code])
    assert.ok(!state.includes(secret));
  const file = [...cloud.files.values()].find((v) => v.metadata.name === 'snapshot.json');
  file.data = file.data.replace('favorite-blue', 'favorite-red');
  assert.equal((await query()).status, 503);
  assert.equal((await publish(token, 'publish', data)).status, 200);
  assert.equal((await query()).status, 200);
  assert.equal((await publish(token, 'publish', { ...data, extra: 'not-an-index' })).status, 400);
  assert.equal((await query()).status, 409);
  assert.equal((await publish(token, 'publish', data)).status, 200);
  await db.prepare('UPDATE connections SET published=1').run();
  assert.equal((await query()).status, 409);
  assert.equal((await publish(token, 'publish', data)).status, 200);
  // 送信が遅れてタイムアウト後の休止を追い越しても、再開しない。
  const original = cloud.handle;
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  cloud.handle = async (request) => {
    if (request.url.endsWith('/files/upload')) {
      started.resolve();
      await release.promise;
    }
    return original(request);
  };
  const delayed = publish(token, 'publish', data);
  await started.promise;
  try {
    assert.equal((await publish(token, 'suspend')).status, 200);
  } finally {
    release.resolve();
  }
  assert.equal((await delayed).status, 409);
  assert.equal((await query()).status, 409);
  const stop = await publish(token, 'disconnect');
  assert.deepEqual(await stop.json(), { ok: true, cleared: true });
  assert.equal((await query()).status, 401);
  assert.equal((await publish(token, 'publish', data)).status, 401);
  assert.equal((await db.prepare('SELECT * FROM connections').all()).results.length, 0);
  assert.equal([...cloud.files.values()].filter((f) => f.metadata['.tag'] === 'file').length, 0);
});

test('共有範囲を全件に切り替え、別タグや新しいタグなしカードの検索、再絞り込みを確認する', async (t) => {
  const { connect, publish, authorize, call, close } = await setup();
  t.after(close);
  const verifier = random();
  const code = await connect(digest(verifier));
  const { token } = await (await publish(null, 'pair', { code, verifier })).json();
  const tagged = { tag: '資料', memos: false, files: false, allowed: [] };
  const all = { ...tagged, all: true, tag: '' };
  const date = '2026-12-16T00:00:00.000Z';
  const card = (key, tags) => ({
    kind: 'bookmark',
    id: 'web-' + key.repeat(64),
    url: 'https://books.example/' + key,
    site: 'books.example',
    title: '架空の本 ' + key,
    author: '',
    text: '',
    tags,
    savedAt: date,
    updatedAt: date,
  });
  const first = card('a', ['資料', '読書']);
  const other = card('b', ['趣味']);
  const next = card('c', []);
  const send = (scope, items) => publish(token, 'publish', { version: 1, scope, items });

  // 以前の形式のまま接続し、同じAIの権限で更新後の範囲だけを読めることを確認する。
  assert.equal((await send(tagged, [first])).status, 200);
  const invite = await (await publish(token, 'invite')).json();
  const reader = await authorize(invite.code);
  const search = (args = {}) => call(reader, 'tools/call', { name: 'search_bookmarks', arguments: args });
  const found = async (args) => (await (await search(args)).json()).result.structuredContent;
  const get = async (id) =>
    (await (await call(reader, 'tools/call', { name: 'get_bookmark', arguments: { id } })).json()).result;
  assert.deepEqual(
    (await found()).items.map((item) => item.tags),
    [first.tags],
  );
  assert.equal((await send(all, [first, other])).status, 200);
  assert.equal((await found()).total, 2);
  assert.deepEqual((await get(other.id)).structuredContent, other);
  assert.equal((await send(all, [next, first, other])).status, 200);
  assert.equal((await found()).total, 3);
  assert.deepEqual((await get(next.id)).structuredContent, next);
  assert.deepEqual(
    (await found({ tag: '趣味' })).items.map((item) => item.id),
    [other.id],
  );

  // 空のタグは明示的な全件指定のときだけ許可。失敗した更新で以前の全件共有を残さない。
  for (const scope of [
    { ...tagged, tag: '' },
    { ...tagged, all: true },
    { ...all, all: 'true' },
    { ...all, all: false },
  ]) {
    assert.equal((await send(scope, [])).status, 400);
    assert.equal((await search()).status, 409);
  }
  for (const row of [other, next]) assert.equal((await send(tagged, [row])).status, 400);
  // 全件指定はメモ、ファイル、記事本文、添付画像を送る権限を増やさない。
  for (const row of [
    { ...next, memo: '非共有' },
    { ...next, kind: 'note', memo: '非共有', url: undefined, site: undefined },
    { ...next, kind: 'file', fileName: '資料.pdf', url: undefined, site: undefined },
    { ...next, article: '非共有' },
    { ...next, images: [] },
  ])
    assert.equal((await send(all, [row])).status, 400);

  assert.equal((await send(tagged, [first])).status, 200);
  assert.equal((await found()).total, 1);
  assert.equal((await get(next.id)).isError, true);
  assert.equal((await get(other.id)).isError, true);
});

test('同じクラウドアカウントに複数の接続を作っても、依頼先、検索、解除は各接続に限定する', async (t) => {
  const { db, publish, authorize, connect, call, close } = await setup();
  t.after(close);
  async function pair(shareDays) {
    const verifier = random(),
      code = await connect(digest(verifier));
    const { token } = await (
      await publish(null, shareDays ? 'pair-extended' : 'pair', { code, verifier, shareDays })
    ).json();
    const data = {
      version: 1,
      scope: { tag: '資料', memos: false, files: false, allowed: ['note'] },
      items: [],
    };
    assert.equal((await publish(token, 'publish', data)).status, 200);
    const invite = await (await publish(token, 'invite')).json();
    const ai = await authorize(invite.code, true);
    return { token, ai };
  }
  const a = await pair(),
    b = await pair(30);
  const w = await call(a.ai, 'tools/call', { name: 'create_note', arguments: { memo: '1台目だけ' } });
  assert.equal(w.status, 200);
  const { requestId } = (await w.json()).result.structuredContent;
  const pending = async (key) => (await (await publish(key, 'pending', { id: requestId })).json()).rows;
  assert.deepEqual(await pending(b.token), []);
  assert.equal((await publish(b.token, 'remove', { id: requestId })).status, 200);
  assert.equal((await pending(a.token))[0].memo, '1台目だけ');
  await db
    .prepare('UPDATE connections SET published=?')
    .bind(Date.now() - 9 * day)
    .run();
  assert.equal((await call(a.ai, 'tools/list')).status, 409);
  assert.equal((await call(b.ai, 'tools/list')).status, 200);
  assert.equal((await publish(a.token, 'disconnect')).status, 200);
  assert.equal((await call(a.ai, 'tools/list')).status, 401);
  assert.equal((await call(b.ai, 'tools/list')).status, 200);
});

test('認証と管理の上限に達しても、共有の休止と接続解除はそれぞれ実行できる', async (t) => {
  const { db, publish, connect, close } = await setup({ authLimit: 5, toolLimit: 2 });
  t.after(close);
  const verifier = random();
  const code = await connect(digest(verifier));
  const { token } = await (await publish(null, 'pair', { code, verifier })).json();
  assert.ok(token);

  // 検査中に時間枠が切り替わっても、429を確認してから次の操作に進む。
  async function exhaust(send, status) {
    for (let i = 0; i < 12; i++) {
      const response = await send();
      if (response.status === 429) return;
      assert.equal(response.status, status);
    }
    assert.fail('通信制限が適用されませんでした');
  }
  await exhaust(() => publish(null, 'pair', { code, verifier }), 403);
  const data = { version: 1, scope: { tag: '資料', memos: false, files: false, allowed: [] }, items: [] };
  assert.equal((await publish(token, 'publish', data)).status, 200);
  await exhaust(() => publish(token, 'pending'), 200);
  assert.equal((await publish(token, 'suspend')).status, 200);
  assert.equal((await db.prepare('SELECT digest FROM connections').first()).digest, null);
  await exhaust(() => publish(token, 'suspend'), 200);
  assert.deepEqual(await (await publish(token, 'disconnect')).json(), { ok: true, cleared: true });
  assert.equal(await db.prepare('SELECT id FROM connections').first(), null);
});
