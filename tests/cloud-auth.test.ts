import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { UserError, userErrorMessage } from '../src/lib/user-error';
import {
  createPKCE,
  dropboxAuthorizationURL,
  parseDropboxCallback,
  exchangeDropboxCode,
  refreshDropbox,
  authorizeGoogle,
  CloudUnauthorized,
  getCloudSetup,
  assertCloudConfigured,
  GOOGLE_SCOPES,
  DROPBOX_SCOPES,
} from '../src/lib/cloud-auth';

test('Dropbox public-client flow uses a random S256 challenge and rejects callback substitution', async () => {
  const pkce = await createPKCE(),
    next = await createPKCE();
  assert.notEqual(pkce.verifier, next.verifier);
  assert.match(pkce.verifier, /^[A-Za-z0-9_-]{43,128}$/);
  assert.equal(pkce.challenge, createHash('sha256').update(pkce.verifier).digest('base64url'));
  const redirect = 'https://extension.chromiumapp.org/dropbox';
  const auth = new URL(dropboxAuthorizationURL('public-app-key', redirect, pkce));
  assert.equal(auth.searchParams.get('response_type'), 'code');
  assert.equal(auth.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(auth.searchParams.get('token_access_type'), 'offline');
  assert.equal(auth.searchParams.has('client_secret'), false);
  assert.equal(parseDropboxCallback(`${redirect}?code=abc&state=${pkce.state}`, redirect, pkce.state), 'abc');
  for (const callback of [
    `https://evil.example/dropbox?code=abc&state=${pkce.state}`,
    `${redirect}?code=abc&state=wrong`,
    `${redirect}?code=abc&state=${pkce.state}&state=another`,
    `${redirect}?code=abc&state=${pkce.state}#access_token=bad`,
    `${redirect}?state=${pkce.state}`,
    'invalid callback',
  ])
    assert.throws(
      () => parseDropboxCallback(callback, redirect, pkce.state),
      (error) => {
        assert.equal(userErrorMessage(error, ''), '認証を確認できませんでした。もう一度接続してください。');
        return true;
      },
    );
});

test('Dropboxの認証情報が不足しても、利用者には再接続だけを案内する', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      access_token: 'fixture',
      token_type: 'bearer',
      expires_in: 14400,
      account_id: 'dbid:test',
      scope: DROPBOX_SCOPES.join(' '),
      // 更新用のトークンがない応答
    }),
  );
  await assert.rejects(
    exchangeDropboxCode('public-key', 'https://extension.chromiumapp.org/dropbox', 'code', 'v'.repeat(64)),
    (error) => {
      assert.equal(userErrorMessage(error, ''), '認証を確認できませんでした。もう一度接続してください。');
      return true;
    },
  );
});

test('Dropbox code exchange and refresh need no client secret and retain the refresh token', async () => {
  const original = globalThis.fetch;
  const bodies: URLSearchParams[] = [];
  globalThis.fetch = async (input, options) => {
    assert.equal(String(input), 'https://api.dropboxapi.com/oauth2/token');
    assert.equal(options?.credentials, 'omit');
    const body = new URLSearchParams(String(options?.body));
    bodies.push(body);
    assert.equal(body.has('client_secret'), false);
    return Response.json({
      access_token: bodies.length === 1 ? 'access-1' : 'access-2',
      refresh_token: 'refresh-1',
      token_type: 'bearer',
      expires_in: 14400,
      account_id: 'dbid:test',
      scope: DROPBOX_SCOPES.join(' '),
    });
  };
  try {
    const tokens = await exchangeDropboxCode(
      'public-key',
      'https://extension.chromiumapp.org/dropbox',
      'code',
      'v'.repeat(64),
    );
    assert.equal(bodies[0].get('code_verifier'), 'v'.repeat(64));
    assert.equal(bodies[0].get('grant_type'), 'authorization_code');
    const result = await refreshDropbox({
      provider: 'dropbox',
      clientId: 'public-key',
      address: 'alice@example.com',
      ...tokens,
    });
    assert.equal(result.token, 'access-2');
    assert.equal(result.refreshToken, 'refresh-1');
    assert.equal(bodies[1].get('grant_type'), 'refresh_token');
    assert.equal(bodies[1].get('client_id'), 'public-key');
    await assert.rejects(refreshDropbox({ ...result, accountId: 'dbid:other' }), /アカウント/);
    globalThis.fetch = async () =>
      Response.json({
        access_token: 'access',
        refresh_token: 'refresh',
        token_type: 'bearer',
        expires_in: 14400,
        account_id: 'dbid:test',
        scope: 'account_info.read',
      });
    await assert.rejects(
      exchangeDropboxCode('public-key', 'https://extension.chromiumapp.org/dropbox', 'code', 'v'.repeat(64)),
      /アクセス/,
    );
  } finally {
    globalThis.fetch = original;
  }
});
test('Drive の本人確認で 401 を受け取ったときだけ、拒否されたトークンを取り除く', async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  const removed: string[] = [];
  let status = 200;
  let token = 'previous';
  Object.defineProperty(globalThis, 'chrome', {
    configurable: true,
    value: {
      runtime: {
        id: 'fixture',
        getManifest: () => ({ oauth2: { client_id: '123-fixture.apps.googleusercontent.com' } }),
      },
      identity: {
        getAuthToken: async () => ({ token, grantedScopes: GOOGLE_SCOPES }),
        removeCachedAuthToken: async (details: { token: string }) => {
          removed.push(details.token);
          token = 'renewed';
        },
      },
    },
  });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'chrome', descriptor);
    else Reflect.deleteProperty(globalThis, 'chrome');
  });
  t.mock.method(globalThis, 'fetch', async () => {
    if (!status) throw new Error('offline');
    return Response.json({ user: { emailAddress: 'alice@example.com', permissionId: 'owner' } }, { status });
  });

  const previous = await authorizeGoogle(true);
  token = 'refused';
  for (status of [0, 400, 403, 503]) {
    await assert.rejects(authorizeGoogle(false, previous), (error) => {
      assert.ok(error instanceof UserError);
      assert.doesNotMatch(error.message, /offline|400|403|503|token|トークン/);
      assert.match(error.message, /通信状態|もう一度接続|アクセス許可/);
      return true;
    });
  }
  assert.deepEqual(removed, []);

  status = 401;
  await assert.rejects(authorizeGoogle(false, previous), CloudUnauthorized);
  assert.deepEqual(removed, ['refused']);
  assert.equal(previous.token, 'previous');

  status = 200;
  const renewed = await authorizeGoogle(false, previous);
  assert.equal(renewed.token, 'renewed');

  // Chrome がキャッシュ削除の直後にも同じ値を返した場合。
  status = 401;
  await assert.rejects(authorizeGoogle(false, renewed, true), CloudUnauthorized);
  assert.deepEqual(removed, ['refused', 'renewed', 'renewed']);
});

test('Google uses the manifest client and Chrome token cache, verifies grants and blocks silent account switches', async () => {
  assert.deepEqual(GOOGLE_SCOPES, ['https://www.googleapis.com/auth/drive.file']);
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'chrome'),
    originalFetch = globalThis.fetch;
  let token = 'google-token',
    email = 'alice@example.com';
  const interactions: boolean[] = [],
    removed: string[] = [];
  Object.defineProperty(globalThis, 'chrome', {
    configurable: true,
    value: {
      runtime: {
        id: 'fixture',
        getManifest: () => ({ oauth2: { client_id: '123-fixture.apps.googleusercontent.com' } }),
      },
      identity: {
        getAuthToken: async (options: { interactive: boolean; scopes: string[] }) => {
          interactions.push(options.interactive);
          assert.deepEqual(options.scopes, GOOGLE_SCOPES);
          return { token, grantedScopes: GOOGLE_SCOPES };
        },
        removeCachedAuthToken: async (details: { token: string }) => {
          removed.push(details.token);
        },
      },
    },
  });
  globalThis.fetch = async () =>
    Response.json({ user: { emailAddress: email, permissionId: 'google-user' } });
  try {
    assert.equal(getCloudSetup().googleConfigured, true);
    const credentials = await authorizeGoogle(true);
    assert.equal(credentials.address, email);
    assert.equal(credentials.clientId, '123-fixture.apps.googleusercontent.com');
    assert.equal(await authorizeGoogle(false, credentials), credentials);
    token = 'renewed';
    const renewed = await authorizeGoogle(false, credentials, true);
    assert.equal(renewed.token, 'renewed');
    assert.deepEqual(removed, ['google-token']);
    email = 'another@example.com';
    token = 'other-account';
    await assert.rejects(authorizeGoogle(false, renewed), /アカウントが変わりました/);
    assert.deepEqual(interactions, [true, false, false, false]);
    email = renewed.address;
    for (const permissionId of ['another-user', undefined]) {
      globalThis.fetch = async () => Response.json({ user: { emailAddress: email, permissionId } });
      await assert.rejects(authorizeGoogle(false, renewed), /アカウントが変わりました/);
    }
    assert.deepEqual(removed, ['google-token']);
    chrome.runtime.getManifest = () => ({}) as chrome.runtime.Manifest;
    assert.equal(getCloudSetup().googleConfigured, false);
    assert.throws(
      () => assertCloudConfigured('googledrive'),
      (error) => {
        assert.equal(userErrorMessage(error, ''), 'この版ではGoogle Driveに接続できません。');
        return true;
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (descriptor) Object.defineProperty(globalThis, 'chrome', descriptor);
    else Reflect.deleteProperty(globalThis, 'chrome');
  }
});

test('Google rejects broad, mixed, missing and unverified grants before the first Drive request', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'chrome'),
    originalFetch = globalThis.fetch;
  const full = 'https://www.googleapis.com/auth/drive';
  const grants = [[full], [full, ...GOOGLE_SCOPES], [full + '.readonly', ...GOOGLE_SCOPES], [], undefined];
  const removed: string[] = [];
  let index = 0,
    requests = 0;
  Object.defineProperty(globalThis, 'chrome', {
    configurable: true,
    value: {
      runtime: {
        id: 'fixture',
        getManifest: () => ({ oauth2: { client_id: '123-fixture.apps.googleusercontent.com' } }),
      },
      identity: {
        getAuthToken: async () => ({ token: 'rejected-' + index, grantedScopes: grants[index] }),
        removeCachedAuthToken: async ({ token }: { token: string }) => {
          removed.push(token);
        },
      },
    },
  });
  globalThis.fetch = async () => {
    requests++;
    throw new Error('must not call Drive');
  };
  try {
    for (; index < grants.length; index++) {
      await assert.rejects(
        authorizeGoogle(index === 0),
        index < 3 ? /以前のGoogle Drive権限/ : /アクセス権.*もう一度接続/,
      );
    }
    assert.deepEqual(
      removed,
      grants.map((_, i) => 'rejected-' + i),
    );
    assert.equal(requests, 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (descriptor) Object.defineProperty(globalThis, 'chrome', descriptor);
    else Reflect.deleteProperty(globalThis, 'chrome');
  }
});
