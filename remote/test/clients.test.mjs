import assert from 'node:assert/strict';
import test from 'node:test';
import { digest, origin, random, setup } from './runtime.mjs';

// 認証先はMiniflare内。外部のサービスへは移動せず、302の戻り先を検査する。
const claude = 'https://claude.ai/api/mcp/auth_callback';
const chatgpt = 'https://chatgpt.com/connector_platform_oauth_redirect';
const clientRedirects = [chatgpt, claude].join(' ');
const resource = origin + '/mcp';
// PCの待受ポートは公式サーバーと同じ固定値。最後の1件だけ自前サーバーの例。
const optional = [
  { name: 'Claude Code', redirect: 'http://localhost:47821/callback' },
  { name: 'Codex', redirect: 'http://127.0.0.1:47822/callback' },
  { name: 'Devin', redirect: 'https://api.devin.ai/mcp/oauth/callback' },
];

async function publishNote({ connect, publish }) {
  const verifier = random();
  const code = await connect(digest(verifier));
  const { token } = await (await publish(null, 'pair', { code, verifier })).json();
  const date = '2026-12-18T00:00:00.000Z';
  const note = {
    kind: 'note',
    id: 'web-' + 'c'.repeat(64),
    title: '架空の記録',
    author: '',
    text: '',
    memo: '星空の観測会',
    tags: ['資料'],
    savedAt: date,
    updatedAt: date,
  };
  const data = {
    version: 1,
    scope: { tag: '資料', memos: true, files: false, allowed: ['note'] },
    items: [note],
  };
  assert.equal((await publish(token, 'publish', data)).status, 200);
  return token;
}

function register(post, redirects, name = 'Fixture') {
  return post('/register', {
    client_name: name,
    redirect_uris: redirects,
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
  });
}

async function connectClient({ post, send, publish }, token, { name, redirect, explicit, write }) {
  const reg = await register(post, [redirect], name);
  assert.equal(reg.status, 201);
  const { client_id } = await reg.json();
  const state = random();
  const verifier = random();
  const endpoint = { client_id, ...(explicit && { resource }) };
  const auth = new URLSearchParams({
    ...endpoint,
    redirect_uri: redirect,
    response_type: 'code',
    state,
    code_challenge: digest(verifier),
    code_challenge_method: 'S256',
    ...(explicit && { scope: 'mcp' }),
  });
  const page = await send('/authorize?' + auth);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.ok(html.includes(redirect));
  if (redirect.startsWith('http:')) assert.match(html, /自分で認証を始めた場合だけ/);
  const handle = html.match(/name="handle" value="([^"]+)"/)[1];
  const cookies = page.headers
    .getSetCookie()
    .map((h) => h.split(';')[0])
    .join('; ');
  const form = (path, data, headers = {}) =>
    send(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
      body: new URLSearchParams(data).toString(),
    });
  const { code: invite } = await (await publish(token, 'invite')).json();
  const grant = await form(
    '/authorize',
    { handle, decision: 'approve', invite, ...(write && { write: 'yes' }) },
    { Origin: origin, Cookie: cookies },
  );
  assert.equal(grant.status, 302);
  const back = new URL(grant.headers.get('Location'));
  assert.equal(back.origin + back.pathname, redirect);
  assert.equal(back.searchParams.get('state'), state);
  assert.deepEqual(back.searchParams.getAll('iss'), [origin]);
  const exchanged = await form('/token', {
    ...endpoint,
    redirect_uri: redirect,
    grant_type: 'authorization_code',
    code: back.searchParams.get('code'),
    code_verifier: verifier,
  });
  assert.equal(exchanged.status, 200);
  const { access_token, refresh_token } = await exchanged.json();
  assert.ok(access_token && refresh_token);
  const refresh = await form('/token', { ...endpoint, grant_type: 'refresh_token', refresh_token });
  assert.equal(refresh.status, 200);
  const updated = await refresh.json();
  assert.ok(updated.access_token);
  return updated.access_token;
}

test('ClaudeとChatGPTの戻り先でDCR、PKCE、トークン更新、同じクラウド共有の検索ができる', async (t) => {
  const runtime = await setup({ clientRedirects });
  t.after(runtime.close);
  const { call, publish } = runtime;
  const publisher = await publishNote(runtime);
  // scopeとresourceを省略した場合も、権限はクライアントごとの同意に従う。
  const reader = await connectClient(runtime, publisher, {
    name: 'ChatGPT',
    redirect: chatgpt,
    explicit: true,
  });
  const writer = await connectClient(runtime, publisher, { name: 'Claude', redirect: claude, write: true });
  for (const client of [reader, writer]) {
    const list = await call(client, 'tools/list');
    assert.equal(list.status, 200);
    const {
      result: { tools },
    } = await list.json();
    assert.ok(tools.some((tool) => tool.name === 'search_bookmarks'));
    assert.equal(
      tools.some((tool) => tool.name === 'create_note'),
      client === writer,
    );
    const found = await call(client, 'tools/call', {
      name: 'search_bookmarks',
      arguments: { query: '観測会' },
    });
    assert.equal(found.status, 200);
    assert.equal((await found.json()).result.structuredContent.total, 1);
  }
  const note = { name: 'create_note', arguments: { memo: '架空の持ち物' } };
  assert.ok((await (await call(reader, 'tools/call', note)).json()).error);
  assert.equal(
    (await (await call(writer, 'tools/call', note)).json()).result.structuredContent.status,
    'queued',
  );
  const { rows } = await (await publish(publisher, 'pending')).json();
  assert.deepEqual(
    rows.map((row) => row.memo),
    [note.arguments.memo],
  );
  assert.equal((await publish(publisher, 'disconnect')).status, 200);
  for (const client of [reader, writer]) assert.equal((await call(client, 'tools/list')).status, 401);
});

test('複数の接続を許可しても、未登録の戻り先や別アプリの戻り先を混在させた登録を拒否する', async (t) => {
  const { post, close } = await setup({ clientRedirects });
  t.after(close);
  for (const targets of [
    [claude + '/'],
    [chatgpt + '?client=other'],
    [claude, 'https://other.example/return'],
    [claude, chatgpt],
    ...optional.map(({ redirect }) => [redirect]),
  ]) {
    assert.equal((await register(post, targets)).status, 400, targets.join(', '));
  }
});

test('Claudeの登録後も別の許可済みアプリへの戻り先変更とPKCEの省略を認めない', async (t) => {
  const { post, send, close } = await setup({ clientRedirects });
  t.after(close);
  const { client_id } = await (await register(post, [claude])).json();
  const params = new URLSearchParams({
    client_id,
    redirect_uri: chatgpt,
    response_type: 'code',
    scope: 'mcp',
    state: random(),
    code_challenge: digest(random()),
    code_challenge_method: 'S256',
  });
  const swapped = await send('/authorize?' + params);
  assert.equal(swapped.status, 400);
  assert.equal(swapped.headers.get('Location'), null);
  params.set('redirect_uri', claude);
  params.delete('code_challenge');
  params.delete('code_challenge_method');
  const insecure = await send('/authorize?' + params);
  if (insecure.status === 302) {
    const denied = new URL(insecure.headers.get('Location'));
    assert.equal(denied.origin + denied.pathname, claude);
    assert.ok(denied.searchParams.has('error') && !denied.searchParams.has('code'));
  } else assert.equal(insecure.status, 400);
});

test('Claude Code、Codexと自前環境の追加アプリの戻り先を個別に許可し、隣のポートは拒否する', async (t) => {
  const runtime = await setup({
    clientRedirects: [clientRedirects, ...optional.map((client) => client.redirect)].join(' '),
    authLimit: 60,
  });
  t.after(runtime.close);
  const publisher = await publishNote(runtime);
  assert.equal(
    (
      await register(
        runtime.post,
        optional.slice(0, 2).map((client) => client.redirect),
      )
    ).status,
    400,
  );
  for (const client of optional) {
    const reader = await connectClient(runtime, publisher, { ...client, explicit: true });
    const result = await runtime.call(reader, 'tools/call', { name: 'get_statistics', arguments: {} });
    assert.equal(result.status, 200);
    assert.equal((await result.json()).result.structuredContent.cards, 1);
    const other = new URL(client.redirect);
    if (!other.port) continue;
    other.port = String(Number(other.port) + 1);
    assert.equal((await register(runtime.post, [other.href])).status, 400);
    // 認可の時点でも、登録したURLのポートを変更できないことを確認する。
    const { client_id } = await (await register(runtime.post, [client.redirect])).json();
    const params = new URLSearchParams({
      client_id,
      redirect_uri: other.href,
      response_type: 'code',
      scope: 'mcp',
      state: random(),
      code_challenge: digest(random()),
      code_challenge_method: 'S256',
    });
    const response = await runtime.send('/authorize?' + params);
    assert.equal(response.status, 400);
    assert.equal(response.headers.get('Location'), null);
  }
});
