import type { OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import type { D1Database, KVNamespace, RateLimit } from '@cloudflare/workers-types';
import { authorizeUrl, exchangeCode, openCloud, type Provider } from './cloud';
import { shareDaysOptions, sharingExpiresAt, type ShareDays } from '../src/lib/mcp-duration';
import { parseRemoteIndex } from '../src/lib/mcp-remote-index';

export type Env = {
  DB: D1Database;
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER?: OAuthHelpers;
  AUTH_LIMIT: RateLimit;
  TOOL_LIMIT: RateLimit;
  ORIGIN: string;
  CLIENT_REDIRECTS: string;
  PUBLISHER_ORIGINS: string;
  GOOGLE_ID?: string;
  GOOGLE_SECRET?: string;
  DROPBOX_ID?: string;
  WRAPPING_KEY: string;
};

export type Connection = {
  id: string;
  encrypted: string;
  provider: Provider;
  digest: string | null;
  published: number;
  share_days: ShareDays;
};

const minute = 60_000;
const day = 86_400_000;
const lifetime = 90 * day;
const cookie = '__Host-truefav-link';
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export class Fault extends Error {
  constructor(public status: number) {
    super('Request rejected');
  }
}

export function requireValid(value: unknown, status = 400): asserts value {
  if (!value) throw new Fault(status);
}

function base64(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}
function token() {
  return base64(crypto.getRandomValues(new Uint8Array(32)));
}
async function hash(input: string) {
  return base64(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(input))));
}
function secret(value: unknown) {
  requireValid(typeof value === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(value));
  return value;
}

// 用途と接続先ごとに暗号文を束縛。D1から別アカウントの認証情報を移しても復号できない。
async function key(env: Env) {
  requireValid(/^[0-9a-f]{64}$/i.test(env.WRAPPING_KEY), 503);
  const raw = Uint8Array.from(env.WRAPPING_KEY.match(/../g)!, (c) => parseInt(c, 16));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function seal(env: Env, label: string, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const payload = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(env.ORIGIN + ' ' + label) },
    await key(env),
    encoder.encode(text),
  );
  return base64(new Uint8Array([...iv, ...new Uint8Array(payload)]));
}
async function unseal(env: Env, label: string, box: string) {
  const bytes = Uint8Array.from(atob(box.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
  const payload = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: encoder.encode(env.ORIGIN + ' ' + label) },
    await key(env),
    bytes.slice(12),
  );
  return decoder.decode(payload);
}

function config(env: Env, provider: Provider) {
  const clientId = provider === 'google' ? env.GOOGLE_ID : env.DROPBOX_ID;
  const clientSecret = provider === 'google' ? env.GOOGLE_SECRET : '';
  requireValid(clientId && (provider === 'dropbox' || clientSecret), 503);
  return { clientId, clientSecret: clientSecret ?? '', redirectUri: env.ORIGIN + '/callback/' + provider };
}

function linkCookie(value: string) {
  return cookie + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + (value ? 600 : 0);
}

// クラウド認証を開始したブラウザと、共有を設定するTrueFavの端末を別々に確認する。
export async function connect(env: Env, url: URL, provider: Provider) {
  const state = token(),
    verifier = token(),
    challenge = secret(url.searchParams.get('challenge'));
  const to = authorizeUrl(provider, config(env, provider), state, await hash(verifier));
  const box = await seal(
    env,
    'link ' + provider,
    JSON.stringify({ state, verifier, challenge, until: Date.now() + 10 * minute }),
  );
  return new Response(null, { status: 302, headers: { Location: to, 'Set-Cookie': linkCookie(box) } });
}

export async function callback(env: Env, request: Request, provider: Provider) {
  const url = new URL(request.url);
  const box = request.headers
    .get('Cookie')
    ?.split(/;\s*/)
    .find((v) => v.startsWith(cookie + '='))
    ?.slice(cookie.length + 1);
  requireValid(box, 403);
  const flow = await unseal(env, 'link ' + provider, box)
    .then(JSON.parse)
    .catch(() => null);
  requireValid(flow && flow.until > Date.now() && flow.state === url.searchParams.get('state'), 403);
  const code = url.searchParams.get('code');
  requireValid(code && code.length <= 8192);
  const refresh = await exchangeCode(provider, config(env, provider), code, flow.verifier);
  const id = crypto.randomUUID(),
    pair = token(),
    expires = Date.now() + 10 * minute;
  const encrypted = await seal(env, provider + ' ' + id, refresh);
  await env.DB.prepare(
    'INSERT INTO connections(id,provider,encrypted,pair,challenge,pair_until,active_until) VALUES (?,?,?,?,?,?,?)',
  )
    .bind(id, provider, encrypted, await hash(pair), flow.challenge, expires, expires)
    .run();
  return { pair, cookie: linkCookie('') };
}

export function cloud(env: Env, row: Connection) {
  return unseal(env, row.provider + ' ' + row.id, row.encrypted).then((refresh) =>
    openCloud(row.provider, config(env, row.provider), refresh, row.id),
  );
}

export async function consumeInvite(env: Env, invite: string) {
  const fingerprint = await hash(secret(invite));
  const now = Date.now();
  const row = await env.DB.prepare(
    'UPDATE connections SET invite=NULL,invite_until=NULL WHERE invite=? AND invite_until>? AND active_until>? AND digest IS NOT NULL AND published + share_days * ? > ? RETURNING id',
  )
    .bind(fingerprint, now, now, day, now)
    .first<{ id: string }>();
  requireValid(row, 403);
  return row.id;
}

function requireCurrent(row: Connection) {
  requireValid(
    row.digest && sharingExpiresAt({ updatedAt: row.published, shareDays: row.share_days }) > Date.now(),
    409,
  );
}
export async function lookup(env: Env, id: string) {
  const row = await env.DB.prepare('SELECT * FROM connections WHERE id=? AND active_until>?')
    .bind(id, Date.now())
    .first<Connection>();
  requireValid(row, 401);
  requireCurrent(row);
  return row;
}

// OAuthの許可が残っていても、停止・更新中・期限切れ・クラウドで直接編集されたデータを読ませない。
export async function currentSnapshot(env: Env, row: Connection, text: string | null) {
  requireValid(text && (await hash(text)) === row.digest, 409);
  requireValid((await lookup(env, row.id)).digest === row.digest, 409);
  return text;
}

export async function publisher(env: Env, request: Request, action: string) {
  requireValid(request.method === 'POST', 405);
  requireValid(request.headers.get('Content-Type')?.split(';')[0].trim() === 'application/json', 415);
  const body = await request.text();
  if (action === 'capabilities') return Response.json({ shareDays: shareDaysOptions });
  // 旧版はpairの未知のフィールドを無視するため、延長には別の経路を使う。
  // 期間は接続時にのみ決め、再送やAIへの認可では変更しない。
  if (action === 'pair' || action === 'pair-extended') {
    const input = JSON.parse(body);
    requireValid(input && typeof input === 'object' && !Array.isArray(input));
    const { code, verifier, shareDays } = input;
    const extended = action === 'pair-extended';
    requireValid(
      extended ? shareDays !== 7 && shareDaysOptions.includes(shareDays) : shareDays === undefined,
    );
    const bearer = token();
    const paired = await env.DB.prepare(
      'UPDATE connections SET publisher=?,pair=NULL,challenge=NULL,pair_until=NULL,active_until=?,share_days=? WHERE pair=? AND challenge=? AND pair_until>? RETURNING id',
    )
      .bind(
        await hash(bearer),
        Date.now() + lifetime,
        extended ? shareDays : 7,
        await hash(secret(code)),
        await hash(secret(verifier)),
        Date.now(),
      )
      .first();
    requireValid(paired, 403);
    return Response.json({ token: bearer, ...(extended && { shareDays }) });
  }
  const bearer = request.headers.get('Authorization')?.match(/^Bearer ([\w-]{43})$/)?.[1];
  requireValid(bearer, 401);
  const fingerprint = await hash(bearer);
  // 解除は外部通信より先に確定。通信障害で再度押しても解除済みなら成功にする。
  if (action === 'disconnect') {
    const row = await env.DB.prepare('DELETE FROM connections WHERE publisher=? RETURNING *')
      .bind(fingerprint)
      .first<Connection>();
    const cleared = row
      ? await cloud(env, row)
          .then((store) => store.clear())
          .then(() => true)
          .catch(() => false)
      : false;
    return Response.json({ ok: true, cleared });
  }
  const row = await env.DB.prepare('SELECT * FROM connections WHERE publisher=? AND active_until>?')
    .bind(fingerprint, Date.now())
    .first<Connection>();
  requireValid(row, 401);
  if (action === 'suspend') {
    await env.DB.prepare(
      'UPDATE connections SET digest=NULL,upload=NULL,invite=NULL,invite_until=NULL WHERE id=?',
    )
      .bind(row.id)
      .run();
    return Response.json({ ok: true });
  }
  if (action === 'publish') {
    // 古い内容を失効させ、転送に失敗しても前の共有範囲に戻さない。
    // 後から休止や別の更新が届いたら、遅れて完了した送信で共有を再開しない。
    const upload = token();
    requireValid(
      await env.DB.prepare('UPDATE connections SET digest=NULL,upload=? WHERE id=? RETURNING id')
        .bind(upload, row.id)
        .first(),
      409,
    );
    try {
      parseRemoteIndex(body);
    } catch {
      throw new Fault(400);
    }
    const target = await cloud(env, row);
    await target.write(body);
    const digest = await hash(body);
    const published = Date.now();
    requireValid(
      await env.DB.prepare(
        'UPDATE connections SET digest=?,published=?,active_until=?,upload=NULL WHERE id=? AND upload=? AND active_until>? RETURNING id',
      )
        .bind(digest, published, published + lifetime, row.id, upload, published)
        .first(),
      409,
    );
    return Response.json({ ok: true });
  }
  requireCurrent(row);
  if (action === 'invite') {
    const code = token();
    await env.DB.prepare('UPDATE connections SET invite=?,invite_until=? WHERE id=?')
      .bind(await hash(code), Date.now() + 10 * minute, row.id)
      .run();
    return Response.json({ code });
  }
  if (action === 'pending') {
    const { id } = JSON.parse(body);
    requireValid(
      id === undefined ||
        (typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)),
    );
    return Response.json({ rows: await (await cloud(env, row)).pending(id) });
  }
  if (action === 'remove') {
    const { id } = JSON.parse(body);
    requireValid(typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id));
    await (await cloud(env, row)).remove(id);
    return Response.json({ ok: true });
  }
  throw new Fault(404);
}
