import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import test, { type TestContext } from 'node:test';
import {
  allowAutomaticShortLinks,
  extensionShortRedirect,
  watchShortPermissions,
} from '../src/ui/short-embed-extension';

const origin = 'chrome-extension://' + 'a'.repeat(32);

function install(t: TestContext, key: string, value: unknown) {
  const old = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, key, old);
    else Reflect.deleteProperty(globalThis, key);
  });
}

test('拡張の短縮URL確認は選んだホストだけを要求し、転送先を開かない', async (t) => {
  const short = 'https://vt.tiktok.com/Example/';
  const target = 'https://www.tiktok.com/@example/video/12345';
  const permissions: chrome.permissions.Permissions[] = [];
  const checks: chrome.permissions.Permissions[] = [];
  const requests: { url: string; options: RequestInit }[] = [];
  type Redirect = (event: Partial<chrome.webRequest.OnBeforeRedirectDetails>) => void;
  let listener: Redirect | undefined;
  let filter: chrome.webRequest.RequestFilter | undefined;
  let allow = false;
  let fail = false;
  install(t, 'location', { origin });
  install(t, 'chrome', {
    runtime: { id: 'a'.repeat(32) },
    permissions: {
      async request(value: chrome.permissions.Permissions) {
        permissions.push(value);
        return allow;
      },
      async contains(value: chrome.permissions.Permissions) {
        checks.push(value);
        return false;
      },
    },
    webRequest: {
      onBeforeRedirect: {
        addListener(fn: Redirect, scope: chrome.webRequest.RequestFilter) {
          listener = fn;
          filter = scope;
        },
        removeListener(fn: Redirect) {
          assert.equal(fn, listener);
          listener = undefined;
        },
      },
    },
  });
  install(t, 'fetch', async (url: string, options: RequestInit) => {
    requests.push({ url, options });
    if (fail) throw new Error('offline');
    const event = { url, initiator: origin, method: 'GET', statusCode: 302, redirectUrl: target };
    listener?.({ ...event, initiator: 'https://example.org', redirectUrl: 'https://example.org/wrong' });
    listener?.({ ...event, url: short + 'other', redirectUrl: 'https://example.org/wrong' });
    // 通知が fetch の解決より遅れても受け取れる。
    setTimeout(() => listener?.(event), 0);
    return { type: 'opaqueredirect' };
  });

  for (const url of [
    short + '?id=private',
    short + '#hash',
    'https://t.co/abc',
    'https://vt.tiktok.com.bad/abc',
  ]) {
    assert.equal(await extensionShortRedirect('tiktok', url), '');
  }
  assert.equal(permissions.length, 0);
  assert.equal(await extensionShortRedirect('x', 'https://t.co/Example'), '');
  assert.deepEqual(permissions, [{ permissions: ['webRequest'], origins: ['https://t.co/*'] }]);
  assert.equal(requests.length, 0);

  allow = true;
  assert.equal(await extensionShortRedirect('tiktok', short), target);
  assert.equal(listener, undefined);
  assert.deepEqual(filter, { urls: [short], types: ['xmlhttprequest'] });
  assert.deepEqual(permissions[1], { permissions: ['webRequest'], origins: ['https://vt.tiktok.com/*'] });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, short);
  assert.equal(requests[0].options.redirect, 'manual');
  assert.equal(requests[0].options.credentials, 'omit');
  assert.equal(requests[0].options.referrerPolicy, 'no-referrer');

  assert.equal(await extensionShortRedirect('tiktok', 'https://vm.tiktok.com/Example/', false), '');
  assert.deepEqual(checks, [{ permissions: ['webRequest'], origins: ['https://vm.tiktok.com/*'] }]);
  assert.equal(permissions.length, 2);
  assert.equal(requests.length, 1);
  fail = true;
  assert.equal(await extensionShortRedirect('tiktok', short), '');
  assert.equal(listener, undefined);
});

test('自動確認の初回許可はサービス別。許可を求める時点では接続しない', async (t) => {
  const permissions: chrome.permissions.Permissions[] = [];
  const location = { origin };
  let calls = 0;
  install(t, 'location', location);
  install(t, 'fetch', () => calls++);
  install(t, 'chrome', {
    runtime: { id: 'a'.repeat(32) },
    permissions: {
      async request(value: chrome.permissions.Permissions) {
        permissions.push(value);
        return permissions.length > 1;
      },
    },
    webRequest: { onBeforeRedirect: {} },
  });
  assert.equal(await allowAutomaticShortLinks('x'), false);
  assert.equal(await allowAutomaticShortLinks('tiktok'), true);
  location.origin = 'https://truefav.invalid';
  assert.equal(await allowAutomaticShortLinks('x'), false);
  assert.deepEqual(permissions, [
    { permissions: ['webRequest'], origins: ['https://t.co/*'] },
    {
      permissions: ['webRequest'],
      origins: [
        'https://vt.tiktok.com/*',
        'https://vm.tiktok.com/*',
        'https://www.tiktok.com/*',
        'https://tiktok.com/*',
      ],
    },
  ]);
  assert.equal(calls, 0);
});

test('Chrome側で転送確認の権限が外れたら、対象の短縮元の転送先を破棄する', (t) => {
  let removed!: (change: chrome.permissions.Permissions) => void;
  const onRemoved = {
    addListener(listener: typeof removed) {
      removed = listener;
    },
  };
  install(t, 'location', { origin });
  install(t, 'chrome', { runtime: { id: 'a'.repeat(32) }, permissions: { onRemoved } });
  let cleared = 0;
  watchShortPermissions('tiktok', () => cleared++);
  removed({ origins: ['https://t.co/*', 'https://*.example.com/*', 'https://vt.tiktok.com.example.org/*'] });
  removed({ permissions: ['history'] });
  assert.equal(cleared, 0);
  removed({ origins: ['https://vm.tiktok.com/*'] });
  removed({ origins: ['*://*.tiktok.com/*'] });
  removed({ permissions: ['webRequest'] });
  removed({ origins: ['<all_urls>'] });
  assert.equal(cleared, 4);
});

test('自動確認は許可済みの短縮元だけを使い、中止時は通信・待機・監視を終了する', async (t) => {
  const short = 'https://t.co/Test';
  const target = 'https://x.com/sample/status/123';
  const checks: chrome.permissions.Permissions[] = [];
  const requests: AbortSignal[] = [];
  let prompts = 0;
  let listener: ((details: Partial<chrome.webRequest.OnBeforeRedirectDetails>) => void) | undefined;
  let mode: 'request' | 'redirect' | 'success' = 'request';
  install(t, 'location', { origin });
  install(t, 'chrome', {
    runtime: { id: 'a'.repeat(32) },
    permissions: {
      request: () => ++prompts,
      async contains(value: chrome.permissions.Permissions) {
        checks.push(value);
        return true;
      },
    },
    webRequest: {
      onBeforeRedirect: {
        addListener(fn: typeof listener) {
          listener = fn;
        },
        removeListener(fn: typeof listener) {
          assert.equal(fn, listener);
          listener = undefined;
        },
      },
    },
  });
  install(t, 'fetch', async (url: string, { signal }: { signal: AbortSignal }) => {
    requests.push(signal);
    if (mode === 'request') {
      return new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
      );
    }
    if (mode === 'success')
      listener?.({ url, method: 'GET', initiator: origin, statusCode: 302, redirectUrl: target });
    return { type: 'opaqueredirect' };
  });
  assert.equal(await extensionShortRedirect('x', short, false, AbortSignal.abort()), '');
  assert.equal(checks.length, 0);
  const early = new AbortController();
  const pending = extensionShortRedirect('x', short, false, early.signal);
  early.abort();
  assert.equal(await pending, '');
  assert.equal(requests.length, 0);

  for (mode of ['request', 'redirect', 'success'] as const) {
    const active = new AbortController();
    const result = extensionShortRedirect('x', short, false, active.signal);
    await new Promise((resolve) => setImmediate(resolve));
    if (mode !== 'success') {
      assert.ok(listener);
      active.abort();
    }
    assert.equal(await result, mode === 'success' ? target : '');
    assert.equal(requests.at(-1)?.aborted, mode !== 'success');
    assert.equal(listener, undefined);
    assert.deepEqual(getEventListeners(active.signal, 'abort'), []);
  }
  assert.equal(prompts, 0);
  assert.deepEqual(checks, Array(4).fill({ permissions: ['webRequest'], origins: ['https://t.co/*'] }));
});
