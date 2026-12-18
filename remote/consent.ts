import { consumeInvite, requireValid, type Env } from './access';
import { AuthorizationError } from '@cloudflare/workers-oauth-provider';

export function html(content: string, headers = new Headers(), status = 200, returnOrigin = '') {
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' " +
      returnOrigin +
      "; frame-ancestors 'none'; base-uri 'none'",
  );
  return new Response(
    `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>TrueFav | AIとの共有</title>
    <style>
      *{box-sizing:border-box}body{background:#f6f5f9;color:#292737;font:16px/1.65 system-ui;margin:0}
      main{max-width:34rem;margin:6vh auto;padding:1.8rem;background:white;border:1px solid #e8e4ed;border-radius:18px;overflow-wrap:anywhere}
      header{color:#a52757;font-weight:750;letter-spacing:.04em}h1{font-size:1.36rem;margin:1rem 0 .5rem}
      p{margin:.6rem 0 1rem} small{display:block;font-size:.87rem;color:#615c70}
      label{display:block;font-weight:600;margin:1.2rem 0}
      input:not([type=checkbox]){display:block;width:100%;border:1px solid #756f84;padding:.7rem;font:inherit;border-radius:.5rem;margin-top:.4rem}
      code{display:block;padding:.8rem;background:#f6f5f9;user-select:all;font-size:1.05rem}
      button{padding:.6rem 1rem;border:0;border-radius:.6rem;font:inherit;background:#96224d;color:white;cursor:pointer;margin:.4rem .4rem 0 0}
      button:last-child{background:#f1eef4;color:#292737}strong{color:#832048}
    </style><main><header>TrueFav</header>${content}</main></html>`,
    { headers, status },
  );
}
function escape(input: string) {
  return input.replace(/[&<>"'\u202a-\u202e\u2066-\u2069]/g, (c) => '&#' + c.charCodeAt(0) + ';');
}
export function redirects(env: Env) {
  return env.CLIENT_REDIRECTS.split(/\s+/).filter(
    (v) => /^https:\/\//.test(v) || /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//.test(v),
  );
}

export async function consent(request: Request, env: Env) {
  const oauth = env.OAUTH_PROVIDER!;
  if (request.method === 'GET') {
    const auth = await oauth.parseAuthRequest(request);
    requireValid(
      redirects(env).includes(auth.redirectUri) && auth.codeChallenge && auth.codeChallengeMethod === 'S256',
    );
    requireValid(!auth.resource || auth.resource === env.ORIGIN + '/mcp');
    const details = await oauth.describeConsent(auth);
    const { handle, headers } = await oauth.beginConsent(auth);
    return html(
      `<h1>AIに共有を許可しますか？</h1>
      <p>接続先のアプリ名は「<bdi>${escape(details.clientName)}</bdi>」です。名前はアプリ側の申告です。</p>
      <p>認証の戻り先<br><strong>${escape(details.redirectHost)}</strong><small>${escape(details.redirectUri)}</small></p>
      ${details.redirectIsLoopback ? '<p>このPC上のアプリに接続します。自分で認証を始めた場合だけ進んでください。</p>' : ''}
      <p>共有したカードをAIが検索・閲覧できます。TrueFavで許可したメモやファイル情報も対象です。長いメモや記事本文の共有を選んだ場合は、AIが個別のカードからその内容も取得できます。</p>
      <form method="post" action="/authorize" autocomplete="off">
      <input type="hidden" name="handle" value="${escape(handle)}">
      <label>TrueFavで発行したAI接続コード<input type="password" name="invite" required maxlength="43" minlength="43" autocomplete="off"></label>
      <small>TrueFavの「AI連携」（旧版では「データ管理」）で「AI接続コードを発行」を押し、10分以内にここに貼り付けてください。チャットには貼らないでください。</small>
      <label><input type="checkbox" name="write" value="yes"> 書き込みの依頼も許可する</label>
      <small>TrueFavで許可した操作に限ります。あなたが承認すると反映されます。接続はTrueFavでいつでも解除できます。</small>
      <button name="decision" value="approve">接続を許可</button>
      <button name="decision" value="deny" formnovalidate>キャンセル</button></form>`,
      headers,
      200,
      new URL(auth.redirectUri).origin,
    );
  }
  requireValid(request.method === 'POST' && request.headers.get('Origin') === env.ORIGIN, 403);
  requireValid(
    request.headers.get('Content-Type')?.split(';')[0] === 'application/x-www-form-urlencoded',
    415,
  );
  const form = await request.formData(),
    handle = String(form.get('handle'));
  if (form.get('decision') !== 'approve') {
    const denied = await oauth.denyConsent(request, handle);
    return new Response(null, { status: 302, headers: denied.headers });
  }
  const approved = await oauth.approveConsent(request, handle, { scope: ['mcp'] });
  requireValid(redirects(env).includes(approved.request.redirectUri), 403);
  const userId = await consumeInvite(env, String(form.get('invite')).trim());
  const { redirectTo } = await oauth.completeAuthorization({
    request: approved.request,
    userId,
    metadata: {},
    scope: approved.request.scope,
    props: { id: userId, write: form.get('write') === 'yes' },
  });
  approved.headers.set('Location', redirectTo);
  return new Response(null, { status: 302, headers: approved.headers });
}

export function authorizationFailure(error: unknown) {
  if (error instanceof AuthorizationError && error.redirectTo)
    return new Response(null, { status: 302, headers: { Location: error.redirectTo } });
  return html(
    '<h1>接続できませんでした</h1><p>接続先と有効期限を確認し、TrueFavで新しいコードを発行してから、もう一度お試しください。</p>',
    new Headers(),
    400,
  );
}
