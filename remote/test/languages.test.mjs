import assert from 'node:assert/strict';
import test from 'node:test';
import { digest, origin, random, setup } from './runtime.mjs';

const locales = ['ja', 'en', 'ko', 'zh-CN', 'zh-TW'];
const cloudLabels = [
  'クラウド接続用のワンタイムコード',
  'One-time cloud pairing code',
  '클라우드 연결용 일회용 코드',
  '云端一次性配对码',
  '雲端一次性配對碼',
];
const inviteLabels = [
  'TrueFavで発行したAI接続コード',
  'AI connection code from TrueFav',
  'TrueFav에서 발급한 AI 연결 코드',
  'TrueFav 生成的 AI 连接码',
  'TrueFav 產生的 AI 連線碼',
];
const redirects = ['https://ai.example/oauth/return', 'http://127.0.0.1:47822/callback'];
const returnLink = 'intent://mcp/return#Intent;scheme=truefav;package=io.github.truefav.mobile;end';
const copyLabels = ['コードをコピー', 'Copy code', '코드 복사', '复制代码', '複製代碼'];
const returnLabels = [
  'TrueFavに戻る',
  'Return to TrueFav',
  'TrueFav로 돌아가기',
  '返回 TrueFav',
  '返回 TrueFav',
];

async function page(response, expected, status = 200, pairing = false) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('Content-Language'), expected);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.match(
    response.headers.get('Content-Security-Policy'),
    /default-src 'none';.*frame-ancestors 'none'; base-uri 'none'/,
  );
  const html = await response.text();
  assert.ok(html.includes('<html lang="' + expected + '">'));
  assert.doesNotMatch(html, /<iframe|<img|\son\w+=/i);
  const csp = response.headers.get('Content-Security-Policy');
  if (pairing) {
    const nonce = csp.match(/; script-src 'nonce-([A-Za-z0-9+/]{24})'$/)?.[1];
    assert.ok(nonce);
    assert.equal(html.match(/<script\b/gi)?.length, 1);
    assert.ok(html.includes('<script nonce="' + nonce + '">'));
    assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
    assert.match(html, /navigator\.clipboard\.writeText\(/);
    assert.doesNotMatch(html, /clipboard\.read|\bfetch\(|sendBeacon|XMLHttpRequest|\bsrc=/i);
    const code = html.match(/<code>([\w-]{43})<\/code>/)?.[1];
    assert.ok(code && html.split(code).length === 2);
  } else {
    assert.doesNotMatch(csp, /script-src/);
    assert.doesNotMatch(html, /<script|<code>|intent:\/\/|id="copy-code"/i);
  }
  assert.equal(html.match(/<input type="radio" name="lang"/g)?.length, 5);
  assert.equal(html.match(/<input type="radio" name="lang" value="([^"]+)"[^>]* checked>/)?.[1], expected);
  return html;
}

test('Workerの画面はアプリとブラウザの使用言語を選び、未対応言語・無指定・不正な指定を区別する', async (t) => {
  const { send, close } = await setup();
  t.after(close);
  for (const [query, header, expected] of [
    ['', '', 'ja'],
    ['', '*', 'ja'],
    ['', 'fr-FR', 'en'],
    ['', 'en-US,ja;q=0.8', 'en'],
    ['', 'ja;q=0,ko-KR;q=0.9,en;q=0.8', 'ko'],
    ['', 'fr-FR,zh-Hant-HK;q=0.8', 'zh-TW'],
    ['', 'zh-Hans-HK', 'zh-CN'],
    ['', 'zh-MO', 'zh-TW'],
    ['', 'zh-SG', 'zh-CN'],
    ['?ui_locales=es+ko+zh-CN', 'en', 'ko'],
    ['?lang=zh-TW&ui_locales=en', 'ko', 'zh-TW'],
    ['?lang=%3Cscript%3E', 'zh-HK', 'zh-TW'],
    ['?lang=constructor', 'ja-JP', 'ja'],
  ]) {
    const html = await page(await send('/' + query, { headers: { 'Accept-Language': header } }), expected);
    assert.ok(html.includes('/mcp'));
  }
  const error = await page(await send('/connect/google?lang=ko&challenge=' + random()), 'ko', 503);
  assert.ok(error.includes('클라우드에 연결할 수 없습니다'));
  await page(
    await send('/callback/google?code=unused', { headers: { 'Accept-Language': 'zh-TW' } }),
    'zh-TW',
    403,
  );
});

test('認証試行の上限を超えたら新しいコードを求めず、選択言語で待機を案内する', async (t) => {
  const { send, close } = await setup({ authLimit: 1 });
  t.after(close);
  for (let i = 0; i < 4; i++) {
    const result = await send('/connect/dropbox?challenge=' + digest(random()) + '&lang=zh-CN');
    if (result.status === 429) {
      const html = await page(result, 'zh-CN', 429);
      assert.ok(html.includes('尝试连接的次数过多'));
      assert.equal(result.headers.get('Location'), null);
      return;
    }
    assert.equal(result.status, 302);
  }
  assert.fail('No throttling response');
});

test('Google DriveとDropboxの往復で表示言語を引き継ぎ、コードの受け渡し・拒否・エラーに適用する', async (t) => {
  let googleExchanges = 0;
  const nonces = new Set();
  const { send, close, db } = await setup({
    authLimit: 80,
    googleToken: async (req) => {
      const args = new URLSearchParams(await req.text());
      assert.equal(args.get('client_id'), 'mock-google-id');
      assert.equal(args.get('client_secret'), 'mock-google-secret');
      assert.equal(args.get('redirect_uri'), origin + '/callback/google');
      assert.ok(args.get('code_verifier'));
      assert.ok(!args.has('lang'));
      googleExchanges++;
      return Response.json({
        token_type: 'Bearer',
        refresh_token: 'mock-refresh',
        scope: 'https://www.googleapis.com/auth/drive.file',
      });
    },
  });
  t.after(close);
  for (const provider of ['google', 'dropbox']) {
    for (const [index, lang] of locales.entries()) {
      const android = (index % 2 === 0) === (provider === 'google');
      const params = new URLSearchParams({ challenge: digest(random()), lang });
      if (android) params.set('returnTo', 'android');
      const start = await send('/connect/' + provider + '?' + params);
      assert.equal(start.status, 302);
      const oauth = new URL(start.headers.get('Location'));
      assert.equal(
        oauth.origin,
        provider === 'google' ? 'https://accounts.google.com' : 'https://www.dropbox.com',
      );
      assert.equal(oauth.searchParams.get('redirect_uri'), origin + '/callback/' + provider);
      assert.equal(oauth.searchParams.get('code_challenge_method'), 'S256');
      assert.ok(!oauth.searchParams.has('lang'));
      assert.ok(!oauth.searchParams.has('returnTo'));
      const cookie = start.headers.get('Set-Cookie');
      assert.match(cookie, /HttpOnly; Secure; SameSite=Lax; Max-Age=600/);
      const headers = { Cookie: cookie.split(';')[0], 'Accept-Language': lang === 'en' ? 'ko-KR' : 'en-US' };
      // コールバックに後付けした指定では、開始時に決めた戻り方を変更できない。
      const path =
        '/callback/' +
        provider +
        '?state=' +
        oauth.searchParams.get('state') +
        '&returnTo=' +
        (android ? 'https://untrusted.example' : 'android');
      const denied = await page(await send(path + '&error=access_denied', { headers }), lang, 400);
      assert.doesNotMatch(denied, /<code>/);
      assert.ok(denied.includes('Cloud connection cancelled'));
      const failure = await page(
        await send(path + '&error=unavailable&error_description=do-not-echo', { headers }),
        lang,
        400,
      );
      assert.doesNotMatch(failure, /<code>|do-not-echo|Cloud connection cancelled/);
      assert.ok(failure.includes('Could not connect to cloud storage'));
      const result = await send(path + '&code=mock-authorization-code', { headers });
      const html = await page(result, lang, 200, true);
      nonces.add(html.match(/<script nonce="([^"]+)"/)[1]);
      assert.match(result.headers.get('Set-Cookie'), /Max-Age=0/);
      assert.equal(html.match(/<code>[\w-]{43}<\/code>/g)?.length, 1);
      assert.equal(html.match(/id="copy-code"/g)?.length, 1);
      assert.ok(html.includes(copyLabels[index]));
      assert.equal(html.includes('>' + returnLabels[index] + '</span>'), android);
      assert.deepEqual(
        [...html.matchAll(/\shref="([^"]+)"/g)].map((m) => m[1]),
        android ? [returnLink] : [],
      );
      assert.doesNotMatch(html, /untrusted\.example/);
      assert.ok(html.includes(provider === 'google' ? 'Google Drive' : 'Dropbox'));
      assert.ok(html.includes(cloudLabels[index]));
      assert.doesNotMatch(html, /mock-authorization-code|mock-refresh|mock-google-secret/);
    }
  }
  assert.equal(googleExchanges, 5);
  assert.equal(nonces.size, 10);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM connections').first()).n, 10);
});

test('開始時の任意のURLや重複した指定を戻り先として使わない', async (t) => {
  const { send, close } = await setup();
  t.after(close);
  for (const invalid of ['https://untrusted.example', 'android&returnTo=android', 'Android']) {
    const start = await send('/connect/dropbox?challenge=' + digest(random()) + '&returnTo=' + invalid);
    assert.equal(start.status, 302);
    const state = new URL(start.headers.get('Location')).searchParams.get('state');
    const headers = { Cookie: start.headers.get('Set-Cookie').split(';')[0] };
    const result = await send('/callback/dropbox?state=' + state + '&code=mock', { headers });
    const html = await page(result, 'ja', 200, true);
    assert.doesNotMatch(html, /intent:\/\/|untrusted\.example|\shref=/i);
  }
});

test('AI同意画面では言語を変更しても承認操作・コード入力・拒否の戻り先は一つだけ', async (t) => {
  const { post, send, close } = await setup({ clientRedirects: redirects.join(' '), authLimit: 60 });
  t.after(close);
  for (const redirect of redirects) {
    const reg = await post('/register', {
      client_name: 'Sample <AI>',
      redirect_uris: [redirect],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    });
    const { client_id } = await reg.json();
    for (const [index, lang] of locales.entries()) {
      const state = random();
      const auth = new URLSearchParams({
        client_id,
        redirect_uri: redirect,
        response_type: 'code',
        state,
        scope: 'mcp',
        code_challenge: digest(random()),
        code_challenge_method: 'S256',
        ui_locales: lang,
      });
      const res = await send('/authorize?' + auth);
      const html = await page(res, lang);
      assert.equal(res.headers.get('Referrer-Policy'), 'same-origin');
      assert.ok(
        res.headers
          .get('Content-Security-Policy')
          .includes("form-action 'self' " + new URL(redirect).origin + ';'),
      );
      assert.ok(html.includes(inviteLabels[index]));
      assert.match(html, /100.{0,22}7/);
      assert.match(html, /name="invite"[^>]*autocapitalize="none"[^>]*spellcheck="false"/);
      assert.ok(html.includes('Only actions you allow in TrueFav can be applied.'));
      assert.ok(
        html.includes(
          'Text replacements are automatic only when the note still matches the version the AI read.',
        ),
      );
      assert.ok(html.includes('Sample &#60;AI&#62;'));
      assert.equal(html.includes('on this computer'), redirect.startsWith('http:'));
      for (const field of ['handle', 'invite', 'write'])
        assert.equal(html.match(new RegExp('name="' + field + '"', 'g'))?.length, 1);
      assert.doesNotMatch(html, /name="write"[^>]*checked/);
      assert.ok(html.includes(redirect));
      const handle = html.match(/name="handle" value="([^"]+)"/)[1];
      const cookie = res.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; ');
      const decision = redirect.startsWith('http:') ? 'approve' : 'deny';
      const selected = locales[(index + 1) % locales.length];
      const result = await send('/authorize', {
        method: 'POST',
        headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ decision, handle, lang: selected, invite: 'expired-code' }).toString(),
      });
      if (decision === 'deny') {
        assert.equal(result.status, 302);
        const back = new URL(result.headers.get('Location'));
        assert.equal(back.origin + back.pathname, redirect);
        assert.equal(back.searchParams.get('state'), state);
        assert.equal(back.searchParams.get('error'), 'access_denied');
        assert.ok(!back.searchParams.has('code'));
      } else {
        const error = await page(result, selected, 400);
        assert.ok(!error.includes('expired-code') && !error.includes(handle));
        assert.equal(result.headers.get('Location'), null);
      }
    }
  }
});
