import { consumeInvite, requireValid, type Env } from './access';
import { AuthorizationError } from '@cloudflare/workers-oauth-provider';
import { isLanguage, languages, messages, names, requestLanguage, type Language } from './languages';

type Text = (key: keyof typeof messages.ja, service?: 'Google Drive' | 'Dropbox') => string;

// コールバックは再送できない。言語だけをCSSで切り替え、コード・同意フォーム・動的な接続先は一度だけ描画する。
const switchRules = languages
  .map(
    (lang) => `main:has(input[name="lang"][value="${lang}"]:checked) .copy[lang="${lang}"]{display:inline}`,
  )
  .join('\n');

// クラウドの接続成功画面だけで動かす。コードは表示している1か所から、押したときだけ取得する。
const copyScript = `(() => {
  const button = document.getElementById('copy-code');
  const copied = document.getElementById('copied');
  const manual = document.getElementById('manual');
  button.addEventListener('click', async () => {
    button.disabled = true;
    copied.hidden = manual.hidden = true;
    try {
      await navigator.clipboard.writeText(document.querySelector('code').textContent);
      copied.hidden = false;
    } catch {
      manual.hidden = false;
    } finally {
      button.disabled = false;
    }
  });
  manual.hidden = true;
  button.hidden = false;
})();`;

export function html(
  language: Language,
  render: (text: Text) => string,
  headers = new Headers(),
  status = 200,
  { returnOrigin = '', copyCode = false }: { returnOrigin?: string; copyCode?: boolean } = {},
) {
  const text: Text = (key, service) =>
    languages
      .map(
        (lang) =>
          `<span class="copy" lang="${lang}">${escape(messages[lang][key].replace('{service}', service ?? ''))}</span>`,
      )
      .join('');
  const picker = languages
    .map(
      (lang) =>
        `<label lang="${lang}"><input type="radio" name="lang" value="${lang}"${returnOrigin ? ' form="consent"' : ''}${language === lang ? ' checked' : ''}><span>${names[lang]}</span></label>`,
    )
    .join('');
  headers.set('Content-Language', language);
  headers.append('Vary', 'Accept-Language');
  headers.set('Content-Type', 'text/html; charset=utf-8');
  const nonce = copyCode ? btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18)))) : '';
  headers.set(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' " +
      returnOrigin +
      "; frame-ancestors 'none'; base-uri 'none'" +
      (nonce ? `; script-src 'nonce-${nonce}'` : ''),
  );
  return new Response(
    `<!doctype html><html lang="${language}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>TrueFav | ${messages[language].title}</title>
    <style>
      *{box-sizing:border-box}body{background:#f6f5f9;color:#292737;font:16px/1.65 system-ui;margin:0}
      main{max-width:34rem;margin:6vh auto;padding:1.8rem;background:white;border:1px solid #e8e4ed;border-radius:18px;overflow-wrap:anywhere}
      header{color:#a52757;font-weight:750;letter-spacing:.04em}h1{font-size:1.36rem;margin:1rem 0 .5rem;text-wrap:balance}
      .copy:lang(ko){word-break:keep-all}
      p{margin:.6rem 0 1rem} small{display:block;font-size:.87rem;color:#615c70}
      label{display:block;font-weight:600;margin:1.2rem 0}
      input[type=password]{display:block;width:100%;border:1px solid #756f84;padding:.7rem;font:inherit;border-radius:.5rem;margin-top:.4rem}
      .invite{margin-bottom:.4rem}input[type=checkbox]{width:1.15rem;height:1.15rem;vertical-align:middle;accent-color:#96224d}
      code{display:block;padding:.8rem;background:#f6f5f9;border-radius:.5rem;-webkit-user-select:all;user-select:all;font-size:1.05rem;word-break:break-all}
      .actions{display:flex;flex-wrap:wrap;gap:.6rem;margin:.8rem 0}
      .actions>*{flex:auto;text-align:center}
      button,.return{min-height:44px;padding:.6rem .85rem;border:0;border-radius:.6rem;font:inherit;font-weight:600;background:#96224d;color:white;cursor:pointer;text-decoration:none}
      button[value=deny],.return{background:#f1eef4;color:#292737}strong{color:#832048}
      button:hover,.return:hover{filter:brightness(.95)}:focus-visible{outline:3px solid #96224d;outline-offset:3px}
      #copied{color:#166246;font-weight:600}#manual{font-weight:600}
      .copy,fieldset{display:none}.copy[lang="${language}"]{display:inline}
      @supports selector(main:has(input:checked)){
        fieldset{display:flex;flex-wrap:wrap;gap:.25rem;border:none;margin:.65rem 0 .85rem;padding:0;min-width:0}
        fieldset label{margin:0;cursor:pointer;position:relative;font-size:.85rem}
        fieldset input,legend{position:absolute;width:1px;height:1px;clip-path:inset(50%)}
        fieldset label span{display:block;padding:.4rem .55rem;border-radius:.5rem;color:#5d5263}
        fieldset input:checked+span{color:#85234b;background:#fcebf1}
        fieldset input:focus-visible+span{outline:2px solid #96224d}
        fieldset label:hover span{text-decoration:underline}
        main .copy[lang]{display:none}
        ${switchRules}
      }
      @media(max-width:30rem){main{margin:0 auto;padding:1.2rem;border:none;border-radius:0}fieldset label span{padding:.4rem}}
      @media(max-width:23rem){fieldset{gap:.125rem}fieldset label span{font-size:.79rem;padding:.55rem .22rem}}
    </style><main><header>TrueFav</header><fieldset><legend>${text('language')}</legend>${picker}</fieldset>${render(text)}</main>
    ${nonce ? `<script nonce="${nonce}">${copyScript}</script>` : ''}</html>`,
    { headers, status },
  );
}
function escape(input: string) {
  return input.replace(/[&<>"'\u202a-\u202e\u2066-\u2069]/g, (c) => '&#' + c.charCodeAt(0) + ';');
}

// 復帰先は固定し、コード・認証情報・リクエスト由来の文字列をリンクに含めない。
export function pairingPage(
  language: Language,
  service: 'Google Drive' | 'Dropbox',
  { pair, cookie, androidReturn }: { pair: string; cookie: string; androidReturn: boolean },
) {
  const target = 'intent://mcp/return#Intent;scheme=truefav;package=io.github.truefav.mobile;end';
  return html(
    language,
    (t) => `<h1>${t('finish')}</h1>
      <p>${t(androidReturn ? 'pairAndroid' : 'pair', service)}</p>
      <code>${escape(pair)}</code>
      <div class="actions">
        <button type="button" id="copy-code" hidden>${t('copy')}</button>
        ${androidReturn ? `<a class="return" rel="noreferrer" href="${target}">${t('return')}</a>` : ''}
      </div>
      <small role="status"><span id="copied" hidden>${t('copied')}</span><span id="manual">${t('manual')}</span></small>
      ${androidReturn ? `<small>${t('recents')}</small>` : ''}
      <p><strong>${t('warning')}</strong></p>
      <small>${t('start')}</small>`,
    new Headers({ 'Set-Cookie': cookie }),
    200,
    { copyCode: true },
  );
}

export function redirects(env: Env) {
  return env.CLIENT_REDIRECTS.split(/\s+/).filter(
    (v) => /^https:\/\//.test(v) || /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//.test(v),
  );
}

export async function consent(request: Request, env: Env) {
  const oauth = env.OAUTH_PROVIDER!;
  let language = requestLanguage(request);
  try {
    if (request.method === 'GET') {
      const auth = await oauth.parseAuthRequest(request);
      requireValid(
        redirects(env).includes(auth.redirectUri) &&
          auth.codeChallenge &&
          auth.codeChallengeMethod === 'S256',
      );
      requireValid(!auth.resource || auth.resource === env.ORIGIN + '/mcp');
      const details = await oauth.describeConsent(auth);
      const { handle, headers } = await oauth.beginConsent(auth);
      return html(
        language,
        (t) => `<h1>${t('consent')}</h1>
      <p>${t('client')}<br><bdi>${escape(details.clientName)}</bdi></p>
      <p>${t('redirect')}<br><strong>${escape(details.redirectHost)}</strong><small>${escape(details.redirectUri)}</small></p>
      ${details.redirectIsLoopback ? '<p>' + t('loopback') + '</p>' : ''}
      <p>${t('scope')}</p>
      <form id="consent" method="post" action="/authorize" autocomplete="off">
      <input type="hidden" name="handle" value="${escape(handle)}">
      <label class="invite">${t('invite')}<input type="password" name="invite" required maxlength="43" minlength="43" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" dir="ltr" aria-describedby="instructions"></label>
      <small id="instructions">${t('instructions')}</small>
      <label><input type="checkbox" name="write" value="yes" aria-describedby="review"> ${t('write')}</label>
      <small id="review">${t('review')}</small>
      <div class="actions"><button name="decision" value="approve">${t('approve')}</button>
      <button name="decision" value="deny" formnovalidate>${t('deny')}</button></div></form>`,
        headers,
        200,
        { returnOrigin: new URL(auth.redirectUri).origin },
      );
    }
    requireValid(request.method === 'POST' && request.headers.get('Origin') === env.ORIGIN, 403);
    requireValid(
      request.headers.get('Content-Type')?.split(';')[0] === 'application/x-www-form-urlencoded',
      415,
    );
    const form = await request.formData(),
      handle = String(form.get('handle'));
    const chosen = form.get('lang');
    if (isLanguage(chosen)) language = chosen;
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
      // 一覧用。実際の権限判定はこれまでどおりトークンと共有設定の両方を使う。
      metadata: { write: form.get('write') === 'yes' },
      scope: approved.request.scope,
      props: { id: userId, write: form.get('write') === 'yes' },
    });
    approved.headers.set('Location', redirectTo);
    return new Response(null, { status: 302, headers: approved.headers });
  } catch (error) {
    return authorizationFailure(error, language);
  }
}

export function authorizationFailure(error: unknown, language: Language, status = 400) {
  if (error instanceof AuthorizationError && error.redirectTo)
    return new Response(null, { status: 302, headers: { Location: error.redirectTo } });
  return html(language, (t) => `<h1>${t('authError')}</h1><p>${t('authRetry')}</p>`, new Headers(), status);
}
