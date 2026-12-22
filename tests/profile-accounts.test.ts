import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import configured from '../truefav.config.json';
import { DROPBOX_SCOPES, GOOGLE_SCOPES, type CloudCredentials } from '../src/lib/cloud-auth';
import { commitWrites, request } from '../src/lib/indexed-db';
import {
  authorizeProfileAccount,
  completeProfileLogin,
  profileAccounts,
  profileCredentials,
  profileLoginPending,
  removeProfileAccount,
} from '../src/lib/profile-accounts';
import { mainDatabase } from '../src/lib/profile-context';
import { createProfile, profiles } from '../src/lib/profiles';
import { getMeta, setMeta } from '../src/lib/repository';
import { beginWebLogin, takeWebLogin, webRedirect } from '../src/lib/web-auth';

const mainKey = 'truefav:sync-credentials';
const clientId = '123-profile-test.apps.googleusercontent.com';
function drive(accountId: string, token = 'main'): CloudCredentials {
  return {
    provider: 'googledrive',
    accountId,
    token,
    clientId,
    address: 'test@example.org',
    expiresAt: Date.now() + 3600000,
  };
}

async function fixture(t: TestContext, chrome?: unknown) {
  const here = new URL('https://example.org/index.html');
  let destination = new URL(here);
  const session = new Map<string, string>();
  const config = configured.dropboxAppKey;
  configured.dropboxAppKey = 'fixture-dropbox';
  t.after(() => {
    configured.dropboxAppKey = config;
  });
  const globals = {
    chrome,
    browser: undefined,
    window: { isSecureContext: true },
    location: Object.assign(here, { assign: (url: string) => (destination = new URL(url)) }),
    document: { querySelector: () => ({ content: clientId }) },
    history: {
      replaceState(_s: unknown, _title: string, path: string) {
        here.href = new URL(path, here).href;
      },
    },
    sessionStorage: {
      setItem: (k: string, v: string) => session.set(k, v),
      removeItem: (k: string) => session.delete(k),
      getItem: (k: string) => session.get(k),
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (saved) Object.defineProperty(globalThis, name, saved);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  const db = await mainDatabase();
  const main = await getMeta(mainKey);
  const keys = await request(db.transaction('meta').objectStore('meta').getAllKeys());
  t.after(async () => {
    await setMeta(mainKey, main);
    const tx = db.transaction('meta', 'readwrite');
    await commitWrites(tx, async () => {
      const meta = tx.objectStore('meta');
      for (const key of await request(meta.getAllKeys()))
        if (typeof key === 'string' && key.startsWith('truefav:profile-account') && !keys.includes(key))
          meta.delete(key);
    });
  });
  await setMeta(mainKey, drive('A'));
  return {
    session,
    state: () => destination.searchParams.get('state')!,
    callback(state: string, token = 'test') {
      here.href =
        webRedirect() +
        '#' +
        new URLSearchParams({
          state,
          access_token: token,
          expires_in: '3600',
          token_type: 'Bearer',
          scope: GOOGLE_SCOPES[0],
        });
      return takeWebLogin()!;
    },
  };
}

test('プロファイル認証とメインの認証を混ぜず、同じメールアドレスでも別IDを区別する', async (t) => {
  const page = await fixture(t);
  let accountId = 'B';
  const call = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ user: { emailAddress: 'test@example.org', permissionId: accountId } }),
  );
  const [main] = await profileAccounts();
  const original = await getMeta(mainKey);
  assert.ok(main.main);
  assert.deepEqual(await profileCredentials(main.id), original);
  await beginWebLogin('googledrive');
  const normal = page.state();
  await authorizeProfileAccount('googledrive');
  const profile = page.state();
  const login = page.callback(profile);
  assert.ok(profileLoginPending(login));
  await assert.rejects(login(), /認証/);
  assert.equal(call.mock.callCount(), 0);
  const other = await completeProfileLogin(login);
  assert.notEqual(other.id, main.id);
  assert.equal(other.address, main.address);
  assert.ok(!JSON.stringify(other).includes('"token"'));
  await assert.rejects(completeProfileLogin(login));
  const replay = page.callback(profile);
  assert.ok(profileLoginPending(replay));
  await assert.rejects(completeProfileLogin(replay));
  assert.deepEqual(await profileAccounts(), [main, other]);
  assert.equal((await profileCredentials(other.id)).token, 'test');

  const first = page.callback(normal);
  assert.equal(page.session.size, 0);
  assert.equal(profileLoginPending(first), false);
  await assert.rejects(completeProfileLogin(first));
  assert.equal(call.mock.callCount(), 1);
  accountId = 'A';
  assert.equal((await first()).provider, 'googledrive');
  await authorizeProfileAccount('googledrive', other.id);
  await assert.rejects(completeProfileLogin(page.callback(page.state(), 'other')), /保存先/);
  assert.equal((await profileCredentials(other.id)).token, 'test');
  await removeProfileAccount(other.id);
  await assert.rejects(profileCredentials(other.id));
  await assert.rejects(removeProfileAccount(main.id));
  assert.deepEqual(await getMeta(mainKey), original);
});

test('メインと同じアカウントの追加接続を解除してもプロファイルの同期を再開しない', async (t) => {
  const page = await fixture(t);
  const original = await getMeta('truefav:profiles:1');
  t.after(() => setMeta('truefav:profiles:1', original));
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ user: { emailAddress: 'test@example.org', permissionId: 'A' } }),
  );
  const [main] = await profileAccounts();
  await authorizeProfileAccount('googledrive');
  const extra = await completeProfileLogin(page.callback(page.state()));
  assert.equal(extra.id, main.id);
  const first = await createProfile('旅行', undefined, main.id);
  const second = await createProfile('別の保存先', undefined, 'f'.repeat(64));
  await removeProfileAccount(extra.id);
  assert.deepEqual(await profileAccounts(), [main]);
  assert.deepEqual(await profiles(), [{ ...first, enabled: false }, second]);
});

test('Dropboxの追加接続は専用の認証だけを更新し、別タブでの解除後には復活させない', async (t) => {
  const page = await fixture(t);
  const original = await getMeta(mainKey);
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const call = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('get_current_account'))
      return Response.json({ account_id: 'dbid:123', email: 'dropbox@example.org' });
    assert.equal(url, 'https://api.dropboxapi.com/oauth2/token');
    const params = init.body as URLSearchParams;
    return Response.json({
      account_id: 'dbid:123',
      token_type: 'bearer',
      scope: DROPBOX_SCOPES.join(' '),
      access_token: params.get('grant_type') === 'refresh_token' ? 'refreshed' : 'first',
      refresh_token: 'refresh',
      expires_in: 3600,
    });
  });
  async function begin(expected?: string) {
    await authorizeProfileAccount('dropbox', expected);
    location.href = webRedirect() + '?code=mock&state=' + page.state();
    return takeWebLogin()!;
  }
  const account = await completeProfileLogin(await begin());
  assert.equal((await profileCredentials(account.id)).token, 'first');
  assert.equal(call.mock.callCount(), 2);
  now += 3600_000;
  assert.equal((await profileCredentials(account.id)).token, 'refreshed');
  assert.equal((await profileCredentials(account.id)).token, 'refreshed');
  assert.equal(call.mock.callCount(), 3);
  const stale = await begin(account.id);
  now++;
  await removeProfileAccount(account.id);
  await assert.rejects(completeProfileLogin(stale));
  await assert.rejects(profileCredentials(account.id));
  assert.deepEqual(await getMeta(mainKey), original);
});

test('拡張版は許可とGoogleアカウントを確認し、切り替わったアカウントには送らない', async (t) => {
  let granted = false;
  let token = 'one';
  const getAuthToken = t.mock.fn(async () => ({ token, grantedScopes: GOOGLE_SCOPES }));
  await fixture(t, {
    runtime: { id: 'test', getManifest: () => ({ oauth2: { client_id: clientId } }) },
    permissions: { request: async () => granted, contains: async () => granted },
    identity: { getAuthToken },
  });
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      user: { emailAddress: 'test@example.org', permissionId: token },
    }),
  );
  await assert.rejects(authorizeProfileAccount('googledrive'), /アクセス許可/);
  assert.equal(getAuthToken.mock.callCount(), 0);
  granted = true;
  const extra = await authorizeProfileAccount('googledrive');
  assert.ok(extra);
  assert.equal((await profileCredentials(extra.id)).accountId, 'one');
  token = 'two';
  await assert.rejects(profileCredentials(extra.id), /アカウント/);
  granted = false;
  await assert.rejects(profileCredentials(extra.id), /アクセス許可/);
  assert.equal((await profileAccounts()).length, 2);
});
