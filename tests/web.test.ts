import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import 'fake-indexeddb/auto';
import { getMeta, setMeta } from '../src/lib/repository';
import { linkInText, sharedDraft, shortcutInstallUrl, shortcutPrefix } from '../src/lib/web-share';
import {
  beginWebLogin,
  LAST_HANDOFF_CLEANUP_KEY,
  parseAuthorizationResult,
  takeWebLogin,
  webRedirect,
} from '../src/lib/web-auth';
import { userErrorMessage } from '../src/lib/user-error';
import { getCloudSetup, GOOGLE_SCOPES, DROPBOX_SCOPES } from '../src/lib/cloud-auth';
import configured from '../truefav.config.json';

const root = 'https://app.example/truefav/';
const link = 'https://example.org/notes?x=a+b&lang=ja#ch3';

test('iOS shortcut and Android URL/text shares preserve query and fragment without automatic navigation', () => {
  const prefix = shortcutPrefix(root + 'index.html?demo=1#ignored');
  assert.equal(prefix, root + 'index.html#share=');
  assert.deepEqual(sharedDraft(new URL(prefix + encodeURIComponent(link)).hash), {
    url: link,
    title: '',
    text: '',
  });
  const draft = (text: string, title = '', share = '') =>
    sharedDraft('#' + new URLSearchParams({ share, title, text }));
  assert.deepEqual(draft('本のこと\n' + link, '本のこと'), { url: link, title: '本のこと', text: '' });
  assert.deepEqual(draft('覚えておく', '本のこと', link), {
    url: link,
    title: '本のこと',
    text: '覚えておく',
  });
  assert.deepEqual(draft('', link), { url: link, title: '', text: '' });
  for (const bad of [
    'javascript:alert(1)',
    'file:///tmp/x',
    'https://a:b@example.com/',
    'https://example.org/a b',
    '',
  ]) {
    assert.throws(() => draft('', '', bad));
  }
  assert.throws(() => draft(link + ' https://another.example/'));
  assert.throws(() => sharedDraft('#share=a&share=b'));
  assert.equal(sharedDraft('#access_token=secret'), undefined);
});

test('iPhoneの配布用リンクは公式サイトの直下で指定したiCloud共有URLだけを受け付ける', () => {
  const url = 'https://www.icloud.com/shortcuts/' + 'abcd'.repeat(8);
  const page = 'https://truefav.github.io/index.html#phone-setup';
  assert.equal(shortcutInstallUrl(page, url), url);
  for (const address of [
    'https://truefav.github.io/sub/',
    'https://example.test/',
    'http://truefav.github.io/',
  ])
    assert.equal(shortcutInstallUrl(address, url), undefined);
  for (const link of [
    undefined,
    '',
    url + '?query=1',
    url + '#x',
    url + '/download',
    url.replace('icloud.com', 'icloud.com.example'),
    url.replace('https:', 'http:'),
  ])
    assert.equal(shortcutInstallUrl(page, link), undefined);
});

test('iPhoneは1つの設定用URLでリンク単体と文章付きの両方を受け取り、複数リンクを選び直せる', () => {
  const prefix = shortcutPrefix(root + 'index.html?secret=private#phone-setup', true);
  assert.equal(prefix, root + 'index.html#share=&text=');
  const receive = (input: string) => sharedDraft(new URL(prefix + encodeURIComponent(input)).hash);
  assert.deepEqual(receive(link), { url: link, title: '', text: '' });
  const text = '場所 A+B & 行き方 #週末';
  assert.deepEqual(receive(text + '\n' + link), { url: link, title: '', text });
  for (const bad of ['本文のみ', 'file:///tmp/note', link + '\nhttps://another.example/'])
    assert.throws(() => receive(bad));
});

test('共有文と貼り付けでは単独のURLを抽出し、句読点とURL内の括弧を区別する', () => {
  const android = (text: string, share = '', title = '') =>
    sharedDraft('#' + new URLSearchParams({ share, text, title }));
  const article = 'https://example.org/article_(2026)?ref=a+b&topic=1#text';
  const text = '週末に読む。\n（' + article + '）';
  assert.deepEqual(linkInText(text), { url: article, text: '週末に読む。' });
  assert.deepEqual(android(text), { url: article, text: '週末に読む。', title: '' });
  const ios = shortcutPrefix(root + 'index.html?demo=1#previous', true);
  assert.equal(ios, root + 'index.html#share=&text=');
  assert.deepEqual(sharedDraft(new URL(ios + encodeURIComponent(text)).hash), android(text));
  const search = 'https://example.org/search?q=a+b!';
  assert.deepEqual(android(search), { url: search, title: '', text: '' });
  assert.deepEqual(android('「' + article + '」がおすすめ。', article), {
    url: article,
    title: '',
    text: 'がおすすめ。',
  });
  assert.deepEqual(android('読みたい\n' + article, article, '読みたい'), {
    url: article,
    title: '読みたい',
    text: '',
  });
  assert.deepEqual(android('別の記事 ' + article, 'https://example.org/article'), {
    url: 'https://example.org/article',
    title: '',
    text: '別の記事 ' + article,
  });
  assert.equal(linkInText('See ' + article + '.')?.url, article);
  assert.equal(linkInText('参考 ' + article + '。続き')?.url, article);
  for (const bad of [
    'URLなし',
    '閲覧 https://someone:pw@example.org/test',
    'file:///etc/private',
    '複数 ' + article + '\n' + link,
    '複数 ' + article + '、' + link,
    article + ',' + link,
    article + '、' + link,
    '省略 https://example.org/abc…',
    '無効 https://example.org/a\\b',
    'あ'.repeat(100001) + link,
  ]) {
    assert.equal(linkInText(bad), undefined);
    assert.throws(() => android(bad));
  }
});

test('the scoped service worker serves a cached shell offline and turns POST into an unsaved fragment', async () => {
  const manifest = JSON.parse(readFileSync('web/manifest.webmanifest', 'utf8'));
  assert.equal(manifest.share_target.method, 'POST');
  const events: Record<string, (event: unknown) => void> = {};
  const keys: string[] = [];
  const cache = {
    async addAll(reqs: Request[]) {
      for (const req of reqs) keys.push(req.url);
    },
    async match(key: string) {
      if (keys.includes(key)) return new Response('offline shell');
    },
  };
  const sw = readFileSync('web/sw.js', 'utf8');
  runInNewContext(sw, {
    __SHELL__: ['index.html', 'assets/app.js'],
    __REVISION__: 'fixture',
    self: {
      registration: { scope: root },
      addEventListener: (name: string, fn: (typeof events)[string]) => {
        events[name] = fn;
      },
    },
    caches: { open: async () => cache },
    Response,
    Request,
    URL,
    URLSearchParams,
    fetch: () => assert.fail('unexpected network request'),
  });
  let installing: Promise<void> | undefined;
  events.install({
    waitUntil: (p: Promise<void>) => {
      installing = p;
    },
  });
  await installing;
  assert.deepEqual(keys, [root + 'index.html', root + 'assets/app.js']);
  const invoke = (request: Partial<Request>) => {
    let response: Promise<Response> | undefined;
    events.fetch({
      request,
      respondWith: (p: Promise<Response>) => {
        response = p;
      },
    });
    return response;
  };
  for (const url of [root, root + 'index.html?demo=1', root + 'index.html?code=token&state=abc']) {
    assert.equal(await (await invoke({ method: 'GET', url, mode: 'navigate' }))?.text(), 'offline shell');
  }
  for (const url of [
    link,
    root + 'private.json',
    root + 'about/',
    root + 'about/index.html',
    root + 'assets/app.js?secret=token',
    'https://app.example/other/index.html',
  ]) {
    assert.equal(invoke({ method: 'GET', url }), undefined);
  }
  const reply = await invoke(
    new Request(new URL(manifest.share_target.action, root), {
      method: 'POST',
      body: new URLSearchParams({ text: '覚えておく ' + link, title: '投稿' }),
    }),
  );
  assert.equal(reply?.status, 303);
  const dest = new URL(reply!.headers.get('location')!);
  assert.equal(dest.search, '');
  assert.equal(dest.pathname, '/truefav/index.html');
  assert.deepEqual(sharedDraft(dest.hash), { url: link, title: '投稿', text: '覚えておく' });
  assert.equal(keys.length, 2);
});

function site(t: TestContext) {
  const storage = new Map<string, string>();
  const here = new URL(root);
  let outgoing = new URL(root);
  const page = {
    get href() {
      return here.href;
    },
    protocol: 'https:',
    assign(url: string) {
      outgoing = new URL(url);
    },
  };
  const properties = {
    window: { isSecureContext: true },
    chrome: undefined,
    location: page,
    document: { querySelector: () => ({ content: '123-web.apps.googleusercontent.com' }) },
    sessionStorage: {
      setItem: (k: string, v: string) => storage.set(k, v),
      getItem: (k: string) => storage.get(k),
      removeItem: (k: string) => storage.delete(k),
    },
    history: {
      replaceState: (_data: unknown, _name: string, url: string) => {
        here.href = new URL(url, here).href;
      },
    },
  };
  for (const [key, value] of Object.entries(properties)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  return { here, outgoing: () => outgoing, storage };
}

const info = {
  address: 'me@example.org',
  href: 'https://storage.example/org/me',
  authURL: 'https://login.example/authorize',
  storageApi: 'draft',
  properties: {},
};

test('Web remoteStorage authorization is single-use and clears the fragment before library startup', async (t) => {
  const { here, outgoing, storage } = site(t);
  await beginWebLogin(info);
  const params = outgoing().searchParams;
  assert.equal(params.get('scope'), 'truefav:rw');
  assert.equal(params.get('client_id'), here.origin);
  assert.equal(params.get('redirect_uri'), webRedirect());
  const callback = webRedirect() + '#access_token=fixture&state=' + params.get('state');
  here.href = callback;
  const login = takeWebLogin()!;
  assert.equal(here.hash, '');
  assert.equal(storage.size, 0);
  assert.deepEqual(await login(), { ...info, provider: 'remotestorage', token: 'fixture' });
  here.href = callback;
  await assert.rejects(takeWebLogin()!(), /認証/);
  await beginWebLogin(info);
  here.href = callback;
  await assert.rejects(takeWebLogin()!(), /認証/);
});

test('容量解放前に始めた認証では同期を再開せず、解放後に始めた接続だけ受け付ける', async (t) => {
  const { here, outgoing } = site(t);
  const old = await getMeta(LAST_HANDOFF_CLEANUP_KEY);
  t.after(() => setMeta(LAST_HANDOFF_CLEANUP_KEY, old));
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const request = t.mock.method(globalThis, 'fetch', async () => assert.fail('認証の交換や照会は不要'));
  const callback = async (target: Parameters<typeof beginWebLogin>[0]) => {
    await beginWebLogin(target);
    const state = outgoing().searchParams.get('state')!;
    here.href =
      webRedirect() +
      (target === 'dropbox'
        ? '?code=sample-code&state=' + state
        : '#' +
          new URLSearchParams({
            state,
            access_token: 'fixture',
            scope: GOOGLE_SCOPES[0],
            token_type: 'Bearer',
            expires_in: '3600',
          }));
    return takeWebLogin()!;
  };

  const drive = await callback('googledrive');
  const dropbox = await callback('dropbox');
  now++;
  const remote = await callback(info);
  // 同期待ちの間に別タブで容量を解放。同じミリ秒で始めた認証も無効にする。
  await setMeta(LAST_HANDOFF_CLEANUP_KEY, now);
  for (const login of [drive, dropbox, remote]) await assert.rejects(login(), /認証/);
  now++;
  const fresh = await callback(info);
  assert.equal((await fresh()).provider, 'remotestorage');
  assert.equal(request.mock.callCount(), 0);
});

test('Web版の認証に失敗しても戻り先や認証データを表示しない', () => {
  const redirect = root + 'index.html';
  for (const callback of [
    root + 'wrong.html#access_token=private&state=nonce',
    redirect + '#state=nonce',
    redirect + '#access_token=private&access_token=other&state=nonce',
    'invalid callback',
  ]) {
    assert.throws(
      () => parseAuthorizationResult(callback, redirect, 'nonce'),
      (error) => {
        assert.equal(
          userErrorMessage(error, ''),
          '認証を確認できませんでした。同じブラウザでもう一度接続してください。',
        );
        return true;
      },
    );
  }
});

test('Drive returns both official Web entry points to the registered index.html', async (t) => {
  const { here, outgoing } = site(t);
  const redirect = 'https://truefav.github.io/index.html';

  // Google に登録した戻り先に、起動時のクエリや共有内容を引き継がない。
  for (const entry of ['https://truefav.github.io/', redirect + '?source=pwa#share=private']) {
    here.href = entry;
    await beginWebLogin('googledrive');
    assert.equal(outgoing().searchParams.get('redirect_uri'), redirect);
    assert.equal(outgoing().searchParams.get('prompt'), 'select_account');
  }
});

test('Web版Driveの再接続ではアカウント選択を強制せず、認証結果の待機時間も有効期限に含める', async (t) => {
  const { here, outgoing } = site(t);
  const receivedAt = Date.now();
  let now = receivedAt;
  t.mock.method(Date, 'now', () => now);
  const request = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ user: { emailAddress: 'me@example.org', permissionId: 'owner' } }),
  );
  async function callback() {
    await beginWebLogin('googledrive', 'resume');
    const params = outgoing().searchParams;
    assert.equal(params.has('prompt'), false);
    assert.equal(params.has('login_hint'), false);
    assert.equal(params.get('scope'), GOOGLE_SCOPES[0]);
    assert.ok(params.get('state'));
    here.href =
      webRedirect() +
      '#' +
      new URLSearchParams({
        state: params.get('state')!,
        access_token: 'fixture',
        scope: GOOGLE_SCOPES[0],
        token_type: 'Bearer',
        expires_in: '120',
      });
    return takeWebLogin()!;
  }

  const resume = await callback();
  assert.equal(here.hash, '');
  now += 60_000;
  assert.equal((await resume(undefined, 'googledrive')).expiresAt, receivedAt + 120_000);
  const disconnected = await callback();
  await assert.rejects(disconnected(), /認証/);
  const switched = await callback();
  await assert.rejects(switched(undefined, 'dropbox'), /認証/);
  const delayed = await callback();
  now += 121_000;
  await assert.rejects(delayed(undefined, 'googledrive'), /認証/);
  assert.equal(request.mock.callCount(), 1, '待機中に失効した情報で本人確認をしない');
});

test('Drive uses a Web client, rejects extra scopes, and carries expiry without Chrome identity', async (t) => {
  const { here, outgoing } = site(t);
  const clientId = '123-web.apps.googleusercontent.com';
  assert.equal(getCloudSetup().googleClientId, clientId);
  const login = async (scope: string) => {
    await beginWebLogin('googledrive');
    const params = outgoing().searchParams;
    assert.equal(params.get('client_id'), clientId);
    assert.equal(params.get('scope'), GOOGLE_SCOPES[0]);
    here.href =
      webRedirect() +
      '#' +
      new URLSearchParams({
        state: params.get('state')!,
        access_token: 'fixture',
        scope,
        token_type: 'Bearer',
        expires_in: '3600',
      });
    return takeWebLogin()!();
  };
  const request = t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.equal(url, 'https://www.googleapis.com/drive/v2/about?fields=user');
    return Response.json({ user: { emailAddress: 'me@example.org' } });
  });
  await assert.rejects(login(GOOGLE_SCOPES[0] + ' https://www.googleapis.com/auth/drive'), /アクセス権/);
  assert.equal(request.mock.callCount(), 0);
  const account = await login(GOOGLE_SCOPES[0]);
  assert.equal(account.address, 'me@example.org');
  assert.ok(account.expiresAt! > Date.now());
  assert.equal(request.mock.callCount(), 1);
});

test('Web Dropbox resumes the PKCE flow without exposing a secret or keeping the code in the URL', async (t) => {
  const { here, outgoing } = site(t);
  const old = configured.dropboxAppKey;
  configured.dropboxAppKey = 'fixture-key';
  t.after(() => {
    configured.dropboxAppKey = old;
  });
  await beginWebLogin('dropbox');
  const params = outgoing().searchParams;
  assert.equal(params.get('code_challenge_method'), 'S256');
  const request = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/oauth2/token')) {
      const values = new URLSearchParams(String(init.body));
      assert.equal(values.get('code'), 'sample-code');
      assert.ok(values.get('code_verifier'));
      assert.ok(!values.has('client_secret'));
      return Response.json({
        access_token: 'fixture',
        refresh_token: 'refresh',
        expires_in: 3600,
        token_type: 'bearer',
        scope: DROPBOX_SCOPES.join(' '),
        account_id: '123',
      });
    }
    assert.equal(url, 'https://api.dropboxapi.com/2/users/get_current_account');
    return Response.json({ account_id: '123', email: 'me@example.org' });
  });
  here.href = webRedirect() + '?code=sample-code&state=' + params.get('state');
  const login = takeWebLogin()!;
  assert.equal(here.search, '');
  assert.equal((await login()).address, 'me@example.org');
  assert.equal(request.mock.callCount(), 2);

  // 認証から戻る前に保存先が配布版から外れた場合、認証コードを交換しない。
  await beginWebLogin('dropbox');
  here.href = webRedirect() + '?code=sample-code&state=' + outgoing().searchParams.get('state');
  const retired = takeWebLogin()!;
  await assert.rejects(
    retired((id) => id !== 'dropbox'),
    /認証/,
  );
  assert.equal(request.mock.callCount(), 2);
});
