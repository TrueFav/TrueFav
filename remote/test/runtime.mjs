import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { dropboxFixture } from './dropbox-fixture.ts';

export const app = 'https://truefav.example',
  origin = 'https://mcp.truefav.example';
const redirect = 'https://ai.example/oauth/return';
export const digest = (value) => createHash('sha256').update(value).digest('base64url');
export const random = () => randomBytes(32).toString('base64url');
function cookie(response) {
  return response.headers
    .getSetCookie()
    .map((h) => h.split(';')[0])
    .join('; ');
}
export async function setup({
  authLimit = 20,
  toolLimit = 60,
  beforeUpgrade,
  clientRedirects = redirect,
  publisherOrigins = app,
  googleToken,
} = {}) {
  const cloud = dropboxFixture();
  const limits = {
    AUTH_LIMIT: { namespace_id: '4201', simple: { limit: authLimit, period: 60 } },
    TOOL_LIMIT: { namespace_id: '4202', simple: { limit: toolLimit, period: 60 } },
  };
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      scriptPath: fileURLToPath(new URL('../dist/worker.js', import.meta.url)),
      modules: true,
      compatibilityDate: '2026-12-01',
      compatibilityFlags: ['global_fetch_strictly_public'],
      kvNamespaces: ['OAUTH_KV'],
      d1Databases: ['DB'],
      ratelimits: limits,
      bindings: {
        ORIGIN: origin,
        PUBLISHER_ORIGINS: publisherOrigins,
        CLIENT_REDIRECTS: clientRedirects,
        DROPBOX_ID: 'mock-app',
        ...(googleToken && { GOOGLE_ID: 'mock-google-id', GOOGLE_SECRET: 'mock-google-secret' }),
        WRAPPING_KEY: randomBytes(32).toString('hex'),
      },
      outboundService: (req) =>
        googleToken && req.url === 'https://oauth2.googleapis.com/token'
          ? googleToken(req)
          : cloud.handle(req),
    }),
  );
  try {
    const db = await mf.getD1Database('DB');
    async function migrate(name) {
      const sql = readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8');
      for (const s of sql.split(';')) if (s.trim()) await db.prepare(s).run();
    }
    await migrate('0001_connections.sql');
    if (beforeUpgrade) await beforeUpgrade(db);
    await migrate('0002_share_days.sql');
    await migrate('0003_split.sql');
    await migrate('0004_change_status.sql');
    const send = (path, init = {}) => mf.dispatchFetch(origin + path, { redirect: 'manual', ...init });
    const post = (path, value, headers = {}) =>
      send(path, {
        method: 'POST',
        body: JSON.stringify(value),
        headers: { 'Content-Type': 'application/json', ...headers },
      });
    const publish = (key, action, data = {}) =>
      post('/publisher/' + action, data, { Origin: app, ...(key && { Authorization: 'Bearer ' + key }) });
    async function connect(challenge) {
      const start = await send('/connect/dropbox?challenge=' + challenge);
      assert.equal(start.status, 302);
      const u = new URL(start.headers.get('Location'));
      assert.equal(u.origin, 'https://www.dropbox.com');
      const back = '/callback/dropbox?state=' + u.searchParams.get('state') + '&code=mock';
      assert.equal((await send(back)).status, 403);
      const end = await send(back, { headers: { Cookie: cookie(start) } });
      assert.equal(end.status, 200);
      const text = await end.text();
      assert.ok(text.includes('クラウド接続用のワンタイムコード') && text.includes('別の「AI接続コード」'));
      return text.match(/<code>([\w-]{43})<\/code>/)[1];
    }
    async function authorize(invite, write = false, viaBrowser) {
      const reg = await post('/register', {
        client_name: 'Example <AI>',
        redirect_uris: [redirect],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
      });
      assert.equal(reg.status, 201, await reg.clone().text());
      const { client_id } = await reg.json();
      const verifier = random(),
        state = random(),
        resource = origin + '/mcp';
      const params = new URLSearchParams({
        client_id,
        response_type: 'code',
        redirect_uri: redirect,
        scope: 'mcp',
        state,
        resource,
        code_challenge: digest(verifier),
        code_challenge_method: 'S256',
      });
      let url;
      if (viaBrowser) {
        url = await viaBrowser(origin + '/authorize?' + params, invite, write);
      } else {
        const page = await send('/authorize?' + params);
        assert.equal(page.status, 200);
        const text = await page.text();
        assert.ok(!text.includes('Example <AI>') && text.includes('ai.example'));
        assert.ok(text.includes('AI接続コードを発行') && text.includes('チャットには貼らないでください'));
        const handle = text.match(/name="handle" value="([^"]+)"/)[1];
        const granted = await send('/authorize', {
          method: 'POST',
          headers: {
            Origin: origin,
            Cookie: cookie(page),
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({
            handle,
            decision: 'approve',
            invite,
            ...(write && { write: 'yes' }),
          }).toString(),
        });
        assert.equal(granted.status, 302);
        url = new URL(granted.headers.get('Location'));
      }
      assert.equal(url.origin + url.pathname, redirect);
      assert.equal(url.searchParams.get('state'), state);
      // 固定の戻り先を使うChatGPTは、認可応答の発行元も照合する。
      assert.deepEqual(url.searchParams.getAll('iss'), [origin]);
      const code = url.searchParams.get('code');
      const result = await send('/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id,
          code,
          redirect_uri: redirect,
          resource,
          grant_type: 'authorization_code',
          code_verifier: verifier,
        }).toString(),
      });
      assert.equal(result.status, 200, await result.clone().text());
      const { access_token, refresh_token } = await result.json();
      assert.ok(access_token && refresh_token);
      return access_token;
    }
    const call = (key, method, params = {}) =>
      post('/mcp', { jsonrpc: '2.0', id: 1, method, params }, { Authorization: 'Bearer ' + key });
    return { cloud, db, send, post, publish, connect, authorize, call, close: () => mf.dispose() };
  } catch (e) {
    await mf.dispose();
    throw e;
  }
}
