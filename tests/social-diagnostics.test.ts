import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { captureOrigins } from '../src/lib/social';
import { diagnoseSocialSite } from '../src/lib/social-diagnostics';

type Selection = Parameters<typeof diagnoseSocialSite>[0];
const pixiv: Selection = {
  origin: captureOrigins.pixiv,
  network: 'pixiv',
  enabled: true,
  actions: ['like', 'bookmark'],
};
const x: Selection = { origin: captureOrigins.x, network: 'x', enabled: true, actions: ['like'] };
const tab = { id: 1, url: pixiv.origin + '/artworks/123', status: 'complete' as const };

function fixture(t: TestContext) {
  const state = {
    allowed: true,
    registered: true,
    tabs: [] as Partial<chrome.tabs.Tab>[],
    reply: async (_id: number): Promise<unknown> => ({ network: 'pixiv', actions: ['bookmark', 'like'] }),
  };
  const api = {
    permissions: { contains: t.mock.fn(async () => state.allowed) },
    scripting: {
      getRegisteredContentScripts: async () =>
        state.registered ? [{ id: 'truefav-social-www.pixiv.net', matches: [pixiv.origin + '/*'] }] : [],
    },
    tabs: {
      query: t.mock.fn(async () => state.tabs),
      sendMessage: t.mock.fn(async (id: number) => state.reply(id)),
    },
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  const fetch = t.mock.method(globalThis, 'fetch', async () => assert.fail('外部への通信'));
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'chrome', original);
    else Reflect.deleteProperty(globalThis, 'chrome');
    assert.equal(fetch.mock.callCount(), 0);
  });
  Object.defineProperty(globalThis, 'chrome', { configurable: true, value: api });
  return { api, state };
}

test('未選択・許可の拒否・権限の失効・未登録・操作なしではタブを調べない', async (t) => {
  const { api, state } = fixture(t);
  const off = { ...pixiv, enabled: false };
  assert.equal(await diagnoseSocialSite(off), 'off');
  assert.equal(api.permissions.contains.mock.callCount(), 0);
  state.allowed = false;
  assert.equal(await diagnoseSocialSite(off, true), 'denied');
  assert.equal(await diagnoseSocialSite(pixiv), 'permission');
  state.allowed = true;
  state.registered = false;
  assert.equal(await diagnoseSocialSite(pixiv), 'unregistered');
  state.registered = true;
  assert.equal(await diagnoseSocialSite({ ...pixiv, actions: [] }), 'noActions');
  assert.equal(api.tabs.query.mock.callCount(), 0);
  assert.equal(api.tabs.sendMessage.mock.callCount(), 0);
});

test('対象の通常タブだけに設定確認を送り、読み込み中と一部の応答を区別する', async (t) => {
  const { api, state } = fixture(t);
  state.tabs = [
    { ...tab, incognito: true },
    { ...tab, url: 'https://www.pixiv.net.example.org/' },
    { ...tab, url: undefined },
    { ...tab, id: undefined },
  ];
  assert.equal(await diagnoseSocialSite(pixiv), 'noTabs');
  assert.deepEqual(api.tabs.query.mock.calls[0].arguments, [{ url: [pixiv.origin + '/*'] }]);
  state.tabs.push({ ...tab, status: 'loading' }, { ...tab, discarded: true });
  assert.equal(await diagnoseSocialSite(pixiv), 'loading');
  assert.equal(api.tabs.sendMessage.mock.callCount(), 0);
  state.tabs.push(tab);
  assert.equal(await diagnoseSocialSite(pixiv), 'partial');
  assert.equal(api.tabs.sendMessage.mock.callCount(), 1);
  assert.deepEqual(api.tabs.sendMessage.mock.calls[0].arguments, [
    tab.id,
    { type: 'CHECK_SOCIAL_CONNECTION' },
    { frameId: 0 },
  ]);
  state.tabs = [tab];
  assert.equal(await diagnoseSocialSite(pixiv), 'ready');
});

test('古い設定・別サービス・失効したタブは確認済みにせず、再読み込みを案内する', async (t) => {
  const { state } = fixture(t);
  state.tabs = [tab];
  state.reply = async () => ({ network: 'pixiv', actions: ['like'] });
  assert.equal(await diagnoseSocialSite(pixiv), 'reload');
  state.reply = async () => ({ network: 'youtube', actions: pixiv.actions });
  assert.equal(await diagnoseSocialSite(pixiv), 'reload');
  state.reply = async () => {
    throw Error('No receiver');
  };
  assert.equal(await diagnoseSocialSite(pixiv), 'reload');
  state.reply = async (id) => (id === 1 ? undefined : { network: 'pixiv', actions: pixiv.actions });
  state.tabs.push({ ...tab, id: 2 });
  assert.equal(await diagnoseSocialSite(pixiv), 'partial');
});

test('X と旧ドメインでは追加権限を要求せず、判定不能ならその旨を返す', async (t) => {
  const { api, state } = fixture(t);
  assert.equal(await diagnoseSocialSite(x), 'xUnverified');
  state.tabs = [
    { ...tab, url: 'https://twitter.com/home' },
    { ...tab, id: 2, url: 'https://x.com/home' },
  ];
  state.reply = async () => ({ network: 'x', actions: ['like'] });
  assert.equal(await diagnoseSocialSite(x), 'ready');
  assert.equal(api.permissions.contains.mock.callCount(), 0);
  assert.equal(api.tabs.sendMessage.mock.callCount(), 2);
  api.tabs.query.mock.mockImplementation(async () => {
    throw Error('unavailable');
  });
  assert.equal(await diagnoseSocialSite(x), 'unknown');
});
