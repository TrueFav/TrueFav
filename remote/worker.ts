import { OAuthProvider, getOAuthApi, type OAuthProviderOptions } from '@cloudflare/workers-oauth-provider';
import type { ExecutionContext, ScheduledController } from '@cloudflare/workers-types';
import { CloudStorageFull } from './cloud';
import {
  callback,
  cloud,
  connect,
  currentPart,
  currentPages,
  currentSnapshot,
  Fault,
  LinkFailure,
  lookup,
  publisher,
  receipts,
  requireValid,
  type Env,
} from './access';
import { authorizationFailure, consent, html, pairingPage, redirects } from './consent';
import { requestLanguage } from './languages';
import { handleMcp } from './protocol';
import { changeLog, expireResults } from './change-status';

const minute = 60;
function mcpOptions(env: Env): OAuthProviderOptions<Env> {
  return {
    apiRoute: '/mcp',
    resourceMetadata: {
      resource: env.ORIGIN + '/mcp',
      authorization_servers: [env.ORIGIN],
      resource_name: 'TrueFav',
    },
    authorizeEndpoint: '/authorize',
    tokenEndpoint: '/token',
    clientRegistrationEndpoint: '/register',
    accessTokenTTL: 30 * minute,
    refreshTokenTTL: 30 * 86400,
    clientRegistrationTTL: 90 * 86400,
    allowTokenExchangeGrant: false,
    clientIdMetadataDocumentEnabled: false,
    scopesSupported: ['mcp'],
    requiredScopes: ['mcp'],
    onError: () => {},
    // DCRは管理者が登録した完全一致の戻り先に限定。1つの登録で異なる接続先を混ぜない。
    clientRegistrationCallback: ({ clientMetadata }) => {
      const targets = clientMetadata.redirect_uris;
      if (
        !Array.isArray(targets) ||
        !targets.length ||
        !targets.every((target) => redirects(env).includes(target)) ||
        new Set(targets.map((target) => new URL(target).origin)).size !== 1
      )
        return { code: 'invalid_redirect_uri', description: 'Redirect URI not enabled on this server' };
    },
    apiHandler: {
      async fetch(request: Request, env: Env, ctx: ExecutionContext) {
        const grant = ctx.props as { id: string; write: boolean };
        requireValid(grant && typeof grant.id === 'string', 401);
        requireValid((await env.TOOL_LIMIT.limit({ key: grant.id })).success, 429);
        const row = await lookup(env, grant.id);
        // 接続確認やpingでクラウドにアクセスしない。1回の呼び出し内だけトークンを再利用。
        let client: ReturnType<typeof cloud> | undefined;
        const get = () => (client ??= cloud(env, row));
        return handleMcp(
          request,
          {
            verified: true,
            published: { updatedAt: row.published, shareDays: row.share_days },
            read: async () => currentSnapshot(env, row, await (await get()).read(row.snapshot_owner)),
            readPart: async (part, expected) => currentPart(env, row, await get(), part, expected),
            readPages: async (pages, expected) => currentPages(env, row, await get(), pages, expected),
            readVersions: receipts(env, row, 'memo-read'),
            changeLog: async () => {
              // 同じ共有先でも、別のAIや再認可後の接続に以前の結果は知らせない。
              // アクセストークンの更新をまたげるように認可の識別子を使う。
              const token = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1];
              requireValid(grant.write === true && token, 403);
              const auth = await env.OAUTH_PROVIDER?.unwrapToken(token);
              requireValid(auth?.userId === row.id && auth.grantId, 403);
              return changeLog(env.DB, row.id, auth.grantId, env.WRAPPING_KEY);
            },
            enqueue: async (change, originalMemo) => {
              requireValid(grant.write === true && (await lookup(env, row.id)).digest === row.digest, 403);
              await (await get()).enqueue(change, originalMemo);
            },
          },
          grant.write === true,
        );
      },
    },
    defaultHandler: {
      async fetch(request: Request, env: Env) {
        if (new URL(request.url).pathname === '/authorize') return consent(request, env);
        return new Response(null, { status: 404 });
      },
    },
  };
}

async function limitedBytes(request: Request, max: number) {
  if (!request.body) return null;
  requireValid(Number(request.headers.get('Content-Length') ?? 0) <= max, 413);
  const reader = request.body.getReader(),
    chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > max) {
      void reader.cancel();
      throw new Fault(413);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let pos = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, pos);
    pos += chunk.length;
  }
  return bytes;
}

async function dispatch(input: Request, env: Env, ctx: ExecutionContext) {
  const url = new URL(input.url),
    path = url.pathname;
  requireValid(
    url.origin === env.ORIGIN && url.protocol === 'https:' && !url.hostname.endsWith('.invalid'),
    403,
  );
  const origin = input.headers.get('Origin');
  const isPublisher = path.startsWith('/publisher/');
  // AIクライアントのサーバー間通信はOriginなし。ブラウザからは許可した接続先のみ。
  if (isPublisher) requireValid(origin && env.PUBLISHER_ORIGINS.split(/\s+/).includes(origin), 403);
  if (path === '/mcp' && origin)
    requireValid(origin === env.ORIGIN || redirects(env).some((r) => new URL(r).origin === origin), 403);
  if (isPublisher && input.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-TrueFav-Upload, X-TrueFav-Reuse',
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Max-Age': '600',
      },
    });
  }
  if (path !== '/mcp' && !path.startsWith('/.well-known/') && input.method !== 'OPTIONS') {
    const ip = input.headers.get('CF-Connecting-IP') ?? 'local';
    // 更新失敗後の休止と利用者による解除は、認証や連続した承認で枠を使い切っても通す。
    if (
      path === '/publisher/suspend' ||
      path === '/publisher/disconnect' ||
      path === '/publisher/revoke-grant'
    ) {
      requireValid((await env.AUTH_LIMIT.limit({ key: path + ':' + ip })).success, 429);
    } else if (isPublisher && path !== '/publisher/pair' && path !== '/publisher/pair-extended') {
      requireValid((await env.TOOL_LIMIT.limit({ key: 'publisher:' + ip })).success, 429);
    } else {
      requireValid((await env.AUTH_LIMIT.limit({ key: 'auth:' + ip })).success, 429);
    }
  }
  const large = /^\/publisher\/(?:publish|split-start|split-part\/(?:[0-9]|1[0-5]))$/.test(path);
  const body = await limitedBytes(input, large ? 4 * 1024 * 1024 : 128 * 1024);
  // 共有データはバイト数を制限した後で一度だけ文字列にする。大きなRequestの複製は不要。
  if (isPublisher)
    return publisher(
      env,
      input,
      path.slice('/publisher/'.length),
      body ? new TextDecoder().decode(body) : '',
      () => getOAuthApi(mcpOptions(env), env),
    );
  const request = body
    ? new Request(input.url, { method: input.method, headers: input.headers, body })
    : input;
  const link = path.match(/^\/(connect|callback)\/(google|dropbox)$/);
  if (link) {
    requireValid(request.method === 'GET', 405);
    const provider = link[2] === 'google' ? 'google' : 'dropbox';
    if (link[1] === 'connect') return connect(env, url, provider, requestLanguage(request));
    const result = await callback(env, request, provider);
    return pairingPage(
      result.language ?? requestLanguage(request),
      provider === 'google' ? 'Google Drive' : 'Dropbox',
      result,
    );
  }
  if (path === '/') return html(requestLanguage(request), (t) => `<h1>TrueFav MCP</h1><p>${t('home')}</p>`);
  if (path.startsWith('/mcp') && path !== '/mcp') throw new Fault(404);
  return new OAuthProvider(mcpOptions(env)).fetch(request, env, ctx);
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    const res = await dispatch(request, env, ctx).catch((error: unknown) => {
      const status =
        error instanceof Fault
          ? error.status
          : error instanceof SyntaxError
            ? 400
            : error instanceof CloudStorageFull && url.pathname.startsWith('/publisher/')
              ? 507
              : 503;
      const cloudLink = /^\/(connect|callback)\//.test(url.pathname);
      if (status === 429 && (cloudLink || url.pathname === '/authorize'))
        return html(
          requestLanguage(request),
          (t) => `<h1>TrueFav MCP</h1><p>${t('slowDown')}</p>`,
          new Headers(),
          status,
        );
      if (url.pathname === '/authorize') return authorizationFailure(error, requestLanguage(request), status);
      if (cloudLink)
        return html(
          (error instanceof LinkFailure && error.language) || requestLanguage(request),
          (t) =>
            error instanceof LinkFailure && error.cancelled
              ? `<h1>${t('cancelled')}</h1><p>${t('restart')}</p>`
              : `<h1>${t('cloudError')}</h1><p>${t('cloudRetry')}</p>`,
          new Headers(),
          status,
        );
      return Response.json({ error: 'Request unavailable' }, { status });
    });
    const headers = new Headers(res.headers);
    headers.set('Cache-Control', 'no-store');
    // 同意フォームでは同一サイトのPOSTにOriginを残す。外のアプリには参照元を送らない。
    headers.set('Referrer-Policy', url.pathname === '/authorize' ? 'same-origin' : 'no-referrer');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('X-Frame-Options', 'DENY');
    if (url.pathname.startsWith('/publisher/')) {
      headers.set('Vary', 'Origin');
      const origin = request.headers.get('Origin');
      if (origin && env.PUBLISHER_ORIGINS?.split(/\s+/).includes(origin))
        headers.set('Access-Control-Allow-Origin', origin);
    }
    return new Response(res.body, { status: res.status, headers });
  },
  async scheduled(_event: ScheduledController, env: Env) {
    await env.DB.prepare('DELETE FROM connections WHERE active_until<=?').bind(Date.now()).run();
    await expireResults(env.DB);
  },
};
