import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { authorizeUrl, exchangeCode, openCloud, type Provider } from '../remote/cloud';
import { dropboxFixture } from '../remote/test/dropbox-fixture';
import type { McpRequest } from '../src/lib/mcp-request';

const config = {
  clientId: 'test-id',
  clientSecret: 'never-print-me',
  redirectUri: 'https://worker.example/callback/test',
};
const scope = 'https://www.googleapis.com/auth/drive.file';
const row = (): McpRequest => ({
  requestId: crypto.randomUUID(),
  createdAt: new Date().toISOString(),
  op: 'note',
  memo: '新しいメモ',
});

// トークンを含む通信は全て差し替える。外部のサービスには接続しない。
function intercept(t: TestContext, handle: (req: Request) => Promise<Response>) {
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const req = new Request(input, init);
    calls.push(req.url);
    assert.equal(req.redirect, 'manual');
    assert.equal(req.cache, 'no-store');
    assert.doesNotMatch(req.url, /never-print-me|cloud-refresh|cloud-access|test-code/);
    return handle(req);
  });
  return calls;
}

function driveFixture() {
  const files = new Map<string, { metadata: Record<string, any>; data: string }>();
  function add(metadata: Record<string, any>, data: string) {
    const id = crypto.randomUUID();
    const item = { metadata: { ...metadata, id, trashed: false, ownedByMe: true, shared: false }, data };
    files.set(id, item);
    return Response.json(item.metadata);
  }
  async function handle(req: Request) {
    if (req.url === 'https://oauth2.googleapis.com/token') {
      const params = new URLSearchParams(await req.text());
      assert.equal(params.get('client_id'), config.clientId);
      assert.equal(params.get('client_secret'), config.clientSecret);
      const tokens = { token_type: 'Bearer', access_token: 'cloud-access', scope };
      if (params.get('grant_type') === 'authorization_code') {
        assert.equal(params.get('code_verifier'), 'verifier');
        assert.equal(params.get('redirect_uri'), config.redirectUri);
        assert.equal(params.get('code'), 'test-code');
        return Response.json({ ...tokens, refresh_token: 'cloud-refresh' });
      }
      assert.equal(params.get('grant_type'), 'refresh_token');
      assert.equal(params.get('refresh_token'), 'cloud-refresh');
      return Response.json(tokens);
    }
    const { origin, pathname, searchParams } = new URL(req.url);
    assert.equal(origin, 'https://www.googleapis.com');
    assert.equal(req.headers.get('authorization'), 'Bearer cloud-access');
    const id = pathname.split('/').at(-1)!;
    if (pathname === '/drive/v3/files') {
      if (req.method === 'POST') return add(await req.json(), '');
      const query = searchParams.get('q')!;
      const parent = query.match(/'([\w-]+)' in parents/)![1];
      const name = query.match(/name = '([^']+)'/)?.[1];
      const namespace = query.match(/key='truefavMcp' and value='([^']+)'/)![1];
      const list = [...files.values()]
        .map((f) => f.metadata)
        .filter(
          (f) =>
            f.parents[0] === parent &&
            !f.trashed &&
            f.appProperties.truefavMcp === namespace &&
            (name ? f.name === name : f.name.startsWith('request-')),
        );
      // Drive は次ページがあっても空のページを返し得る。
      if (!name && !searchParams.has('pageToken')) return Response.json({ files: [], nextPageToken: 'next' });
      return Response.json({ files: list });
    }
    if (pathname === '/upload/drive/v3/files') {
      assert.equal(searchParams.get('uploadType'), 'multipart');
      const boundary = req.headers.get('content-type')!.split('boundary=')[1];
      const [, first, second] = (await req.text()).split('--' + boundary);
      const value = (part: string) => part.slice(part.indexOf('\r\n\r\n') + 4, -2);
      return add(JSON.parse(value(first)), value(second));
    }
    const item = files.get(id)!;
    if (req.method === 'GET') {
      assert.equal(searchParams.get('alt'), 'media');
      return new Response(item.data);
    }
    assert.equal(req.method, 'PATCH');
    if (searchParams.get('uploadType') === 'media') item.data = await req.text();
    else {
      assert.deepEqual(await req.json(), { trashed: true });
      item.metadata.trashed = true;
    }
    return Response.json(item.metadata);
  }
  return { files, handle };
}

for (const provider of ['google', 'dropbox'] as const) {
  test(provider + ' は PKCE とオフライン許可を使い、接続ごとに検索データと受信箱を分離する', async (t) => {
    const fixture = provider === 'google' ? driveFixture() : dropboxFixture(1);
    intercept(t, fixture.handle);
    const url = new URL(authorizeUrl(provider, config, 'state', 'challenge'));
    assert.equal(
      url.origin,
      provider === 'google' ? 'https://accounts.google.com' : 'https://www.dropbox.com',
    );
    assert.equal(url.searchParams.get('code_challenge'), 'challenge');
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(url.searchParams.get('state'), 'state');
    assert.equal(
      url.searchParams.get('scope'),
      provider === 'google' ? scope : 'files.content.read files.content.write files.metadata.read',
    );
    assert.equal(
      url.searchParams.get(provider === 'google' ? 'access_type' : 'token_access_type'),
      'offline',
    );
    assert.ok(!url.href.includes(config.clientSecret));
    const refresh = await exchangeCode(provider, config, 'test-code', 'verifier');
    assert.equal(refresh, 'cloud-refresh');
    const ns = crypto.randomUUID();
    const first = await openCloud(provider, config, refresh, ns);
    const other = await openCloud(provider, config, refresh, crypto.randomUUID());
    assert.equal(await first.read(), null);
    assert.deepEqual(await first.pending(), []);
    await first.write('複数行\r\nのテスト\n');
    assert.equal(await first.read(), '複数行\r\nのテスト\n');
    await other.write('別の接続');
    await first.write('更新');
    const a = row(),
      b = row();
    await first.enqueue(a);
    await first.enqueue(b);
    await assert.rejects(first.enqueue(a));
    assert.deepEqual(new Set(await first.pending()), new Set([a, b]));
    assert.deepEqual(await first.pending(a.requestId), [a]);
    assert.equal(await first.read(), '更新');
    assert.deepEqual(await other.pending(), []);
    await first.remove(a.requestId);
    await first.remove(a.requestId);
    await first.clear();
    const again = await openCloud(provider, config, refresh, ns);
    assert.equal(await again.read(), null);
    assert.deepEqual(await again.pending(), [b]);
    assert.equal(await other.read(), '別の接続');
  });
}

test('Drive は共有された親や重複ファイルを信用せず、変更も削除もしない', async (t) => {
  const { handle, files } = driveFixture();
  intercept(t, handle);
  const store = await openCloud('google', config, 'cloud-refresh', crypto.randomUUID());
  await store.write('original');
  const [folder, snapshot] = [...files.values()];
  folder.metadata.shared = true;
  await assert.rejects(store.write('unsafe'));
  await assert.rejects(store.read());
  await assert.rejects(store.clear());
  folder.metadata.shared = false;
  snapshot.metadata.ownedByMe = false;
  await assert.rejects(store.write('unsafe'));
  snapshot.metadata.ownedByMe = true;
  const id = crypto.randomUUID();
  files.set(id, { metadata: { ...snapshot.metadata, id }, data: 'other' });
  await assert.rejects(store.read());
  await assert.rejects(store.clear());
  assert.equal(snapshot.data, 'original');
  assert.equal(snapshot.metadata.trashed, false);
});

test('Dropbox は共有フォルダーへの書き込みと同名フォルダーの削除を拒否する', async (t) => {
  const { handle, files } = dropboxFixture();
  intercept(t, handle);
  const store = await openCloud('dropbox', config, 'cloud-refresh', crypto.randomUUID());
  await store.write('original');
  const [folder, snapshot] = [...files.values()];
  folder.metadata.sharing_info = {};
  await assert.rejects(store.write('unsafe'));
  await assert.rejects(store.read());
  delete folder.metadata.sharing_info;
  snapshot.metadata['.tag'] = 'folder';
  await assert.rejects(store.clear());
  assert.equal(files.size, 2);
});

test('検索データの上限をバイト単位で確認し、受信箱の宛先や依頼IDの差し替えを拒否する', async (t) => {
  const { handle, files } = dropboxFixture();
  const calls = intercept(t, handle);
  await assert.rejects(openCloud('dropbox', config, 'cloud-refresh', '../other'));
  assert.equal(calls.length, 0);
  const store = await openCloud('dropbox', config, 'cloud-refresh', crypto.randomUUID());
  const tooBig = 'あ'.repeat(1400000);
  await assert.rejects(store.write(tooBig));
  await assert.rejects(store.remove('../snapshot.json'));
  await assert.rejects(store.pending('../snapshot.json'));
  assert.equal(calls.length, 1);
  await store.write('test');
  await store.enqueue(row());
  const [, snapshot, request] = [...files.values()];
  request.data = JSON.stringify(row());
  await assert.rejects(store.pending());
  snapshot.data = tooBig;
  await assert.rejects(store.read());
});

test('20件の上限を守り、次の時間帯に残りの依頼が見える。承認時に1件だけ再取得できる', async (t) => {
  const { handle } = dropboxFixture();
  intercept(t, handle);
  const store = await openCloud('dropbox', config, 'cloud-refresh', crypto.randomUUID());
  for (let i = 0; i < 21; i++) await store.enqueue(row());
  const now = t.mock.method(Date, 'now', () => 0);
  const first = await store.pending();
  assert.equal(first.length, 20);
  now.mock.mockImplementation(() => 60_000);
  const next = await store.pending();
  assert.equal(new Set([...first, ...next].map((r) => r.requestId)).size, 21);
  assert.deepEqual(await store.pending(first[0].requestId), [first[0]]);
});

test('認証エラーに資格情報を含めず、許可不足と不完全な応答を拒否する', async (t) => {
  let response: () => Response = () => Response.json({ error: 'never-print-me' }, { status: 403 });
  intercept(t, async () => response());
  const attempt = (provider: Provider) => exchangeCode(provider, config, 'test-code', 'verifier');
  await assert.rejects(attempt('google'), /^Error: Cloud storage unavailable$/);
  response = () => Response.redirect('https://unexpected.example/', 307);
  await assert.rejects(attempt('google'), /^Error: Cloud network error$/);
  response = () => new Response('never-print-me');
  await assert.rejects(attempt('google'), /^Error: Invalid cloud data$/);
  response = () =>
    Response.json({ token_type: 'bearer', scope: 'files.content.read', refresh_token: 'never-print-me' });
  await assert.rejects(attempt('dropbox'), /^Error: Cloud storage unavailable$/);
  response = () => {
    throw new Error('never-print-me');
  };
  await assert.rejects(attempt('dropbox'), /^Error: Cloud network error$/);
});
