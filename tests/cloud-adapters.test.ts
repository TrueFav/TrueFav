import 'fake-indexeddb/auto';
import { test } from 'node:test';
import { getMeta, setMeta, listRecords, removePosts, saveBookmark } from '../src/lib/repository';
import { startSync, disconnectStorage, type SyncState } from '../src/lib/sync';
import assert from 'node:assert/strict';
import { cloudAdapter, isRegisteredProvider, providerOptions } from '../src/integrations/cloud';
import type { CloudProvider } from '../src/lib/cloud-auth';
import { beginWebLogin, takeWebLogin, webRedirect, type Credentials } from '../src/lib/web-auth';

const setup = {
  googleClientId: '',
  dropboxAppKey: '',
  googleConfigured: false,
  dropboxConfigured: false,
};
const context = { inExtension: false, invalid: false };
const fixture: Credentials = {
  provider: 'dropbox',
  token: 'fixture',
  address: 'test@example.org',
  clientId: 'fixture-client',
};

test('保存先の表示順と各サービスの権限が同梱した登録表に対応する', () => {
  assert.deepEqual(providerOptions, ['remotestorage', 'googledrive', 'dropbox']);
  for (const provider of providerOptions) {
    const adapter = cloudAdapter(provider);
    assert.equal(adapter.id, provider);
    assert.ok(isRegisteredProvider(provider));
    assert.equal(adapter.available(setup, true), provider === 'remotestorage');
    assert.equal(adapter.available(setup, false), false);
  }

  assert.deepEqual(cloudAdapter('remotestorage').origins, ['https://*/*']);
  assert.deepEqual(cloudAdapter('googledrive').origins, [
    'https://*.googleapis.com/*',
    'https://*.googleusercontent.com/*',
  ]);
  assert.deepEqual(cloudAdapter('dropbox').origins, [
    'https://api.dropboxapi.com/*',
    'https://content.dropboxapi.com/*',
  ]);
});

test('未登録の保存先を別サービスとして扱わず、保存先の違う認証情報の更新も行わない', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => assert.fail('通信は不要'));
  for (const id of ['retired', 'constructor', 'toString', '__proto__', null, {}, ['dropbox']]) {
    assert.equal(isRegisteredProvider(id), false);
    assert.throws(() => cloudAdapter(id as CloudProvider), /保存先/);
  }
  await assert.rejects(cloudAdapter('googledrive').refresh(fixture, context), /保存先/);
  await assert.rejects(cloudAdapter('remotestorage').refresh(fixture, context), /保存先/);
  assert.equal(fetch.mock.callCount(), 0);
});

test('remoteStorageでは有効な認証情報を変更せずに再利用し、期限切れなら停止する', async () => {
  const provider = cloudAdapter('remotestorage');
  const current: Credentials = {
    provider: 'remotestorage',
    token: 'fixture',
    address: 'test@example.org',
    authURL: 'https://example.org/authorize',
    href: 'https://example.org/files',
    properties: {},
    storageApi: 'draft-dejong-remotestorage-12',
  };
  assert.equal(await provider.refresh(current, context), current);
  await assert.rejects(provider.refresh({ ...current, expiresAt: Date.now() - 1 }, context), /認証/);
});

test(
  'Driveの再認証から戻ったタブは担当を待ち、待機中に解除した接続を復活させない',
  { timeout: 5000 },
  async (t) => {
    const key = 'truefav:sync-credentials';
    const old = await getMeta(key);
    const clientId = '123-web.apps.googleusercontent.com';
    const fetch = t.mock.method(globalThis, 'fetch', async () => assert.fail('解除後に照会しない'));
    const page = new URL('https://app.example/index.html');
    let destination = new URL(page);
    const session = new Map<string, string>();
    let release!: () => void;
    let lock: Promise<void> | undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    const locks = {
      request: (_name: string, _options: unknown, run: () => Promise<void>) => (lock = held.then(run)),
    };
    const globals = {
      navigator: { locks },
      chrome: undefined,
      BroadcastChannel: undefined,
      window: Object.assign(new EventTarget(), { isSecureContext: true }),
      document: { querySelector: () => ({ content: clientId }) },
      sessionStorage: {
        getItem: (k: string) => session.get(k),
        setItem: (k: string, v: string) => session.set(k, v),
        removeItem: (k: string) => session.delete(k),
      },
      location: Object.assign(page, { assign: (url: string) => (destination = new URL(url)) }),
      history: {
        replaceState: (_state: unknown, _title: string, path: string) => {
          page.href = new URL(path, page).href;
        },
      },
    };
    for (const [name, value] of Object.entries(globals)) {
      const before = Object.getOwnPropertyDescriptor(globalThis, name);
      Object.defineProperty(globalThis, name, { configurable: true, value });
      t.after(() => {
        if (before) Object.defineProperty(globalThis, name, before);
        else Reflect.deleteProperty(globalThis, name);
      });
    }

    let stop: (() => void) | undefined;
    try {
      await setMeta(key, { ...fixture, provider: 'googledrive', clientId, expiresAt: Date.now() - 1 });
      await beginWebLogin('googledrive', 'resume');
      page.href =
        webRedirect() +
        '#' +
        new URLSearchParams({
          state: destination.searchParams.get('state')!,
          scope: destination.searchParams.get('scope')!,
          token_type: 'Bearer',
          access_token: 'fixture',
          expires_in: '3600',
        });
      const login = takeWebLogin();
      assert.ok(login);
      assert.equal(page.hash, '');
      assert.equal(session.size, 0);

      let waiting!: () => void;
      const pending = new Promise<void>((resolve) => (waiting = resolve));
      const result = new Promise<SyncState>((resolve) => {
        let returning = false;
        stop = startSync((status) => {
          if (status.status === 'standby' && status.loginPending) {
            returning = true;
            waiting();
          }
          if (returning && status.status === 'error') resolve(status);
        }, login);
      });
      await pending;
      assert.equal(fetch.mock.callCount(), 0);
      await setMeta(key, null);
      release();
      const status = await result;
      assert.match(status.message ?? '', /認証/);
      assert.ok(!status.loginPending && !status.needsReconnect);
      assert.equal(fetch.mock.callCount(), 0);
      assert.equal(await getMeta(key), null);
    } finally {
      release();
      stop?.();
      await lock;
      await setMeta(key, old ?? null);
    }
  },
);

test('配布版から外れた保存先へ送信せず、端末のカードを残したまま切断できる', { timeout: 5000 }, async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => assert.fail('通信は不要'));
  const key = 'truefav:sync-credentials';
  const old = await getMeta(key);
  const saved = { ...fixture, provider: 'retired' };
  const card = await saveBookmark({ url: 'https://example.org/keep-local', title: '手元のカード', text: '' });
  await setMeta(key, saved);

  // 同期担当になるタブはこの一つだけ。ロックの解放後にテスト環境を元に戻す。
  let lock: Promise<void> | undefined;
  const locks = {
    request: (_name: string, _options: unknown, run: () => Promise<void>) => (lock = run()),
  };
  const globals = {
    navigator: { locks },
    chrome: { runtime: { id: 'fixture' } },
  };
  for (const [name, value] of Object.entries(globals)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, name, before);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  let stop: (() => void) | undefined;
  try {
    const state = await new Promise<SyncState>((resolve) => {
      stop = startSync((status) => {
        if (status.status === 'error' && status.provider === saved.provider) resolve(status);
      });
    });
    assert.match(state.message ?? '', /保存先/);
    assert.deepEqual(await getMeta(key), saved);
    await disconnectStorage();
    assert.equal(await getMeta(key), null);
    assert.deepEqual(
      (await listRecords()).find((post) => post.id === card.id),
      card,
    );
    assert.equal(fetch.mock.callCount(), 0);
  } finally {
    stop?.();
    await lock;
    await setMeta(key, old ?? null);
    await removePosts([card.id]);
  }
});
