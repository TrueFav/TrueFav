import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { currentLanguage, setLanguage } from '../src/lib/i18n';
import { captureOrigins, xProbeKey } from '../src/lib/social';
import { diagnoseSocialSite } from '../src/lib/social-diagnostics';
import { showSocialStatus } from '../src/ui/social-diagnostics';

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

test('設定の一致する通常タブの保存警告だけを優先し、次の確認で解消を反映する', async (t) => {
  const { api, state } = fixture(t);
  const settings = { network: pixiv.network, actions: ['bookmark', 'like'] };
  state.tabs = [
    tab,
    { ...tab, id: 2 },
    { ...tab, id: 3, status: 'loading' },
    { ...tab, id: 4, incognito: true },
    { ...tab, id: 5, url: 'https://www.pixiv.net.example.org/' },
    { ...tab, id: 6, discarded: true },
  ];
  state.reply = async (id) => ({ ...settings, captureWarning: id !== 1 });
  assert.equal(await diagnoseSocialSite(pixiv), 'captureWarning');
  assert.deepEqual(
    api.tabs.sendMessage.mock.calls.map((call) => call.arguments[0]),
    [1, 2],
  );
  state.reply = async (id) =>
    id === 1 ? settings : { ...settings, actions: ['like'], captureWarning: true };
  assert.equal(await diagnoseSocialSite(pixiv), 'partial');
  state.tabs = [tab];
  state.reply = async () => ({ ...settings, network: 'youtube', captureWarning: true });
  assert.equal(await diagnoseSocialSite(pixiv), 'reload');
  for (const captureWarning of ['true', 1, false, undefined]) {
    state.reply = async () => ({ ...settings, captureWarning });
    assert.equal(await diagnoseSocialSite(pixiv), 'ready');
  }
});

test('SNS保存警告は5言語で手動保存の案内を出し、再確認で消える', async (t) => {
  const win = new Window();
  const language = currentLanguage();
  t.after(() => {
    setLanguage(language);
    return win.happyDOM.close();
  });
  const status = win.document.createElement('small') as unknown as HTMLElement;
  for (const [lang, label] of Object.entries({
    ja: 'URLを追加',
    en: 'Add URL',
    ko: 'URL 추가',
    'zh-CN': '添加网址',
    'zh-TW': '新增網址',
  })) {
    setLanguage(lang);
    showSocialStatus(status, 'captureWarning');
    assert.equal(status.dataset.status, 'captureWarning');
    assert.equal(status.getAttribute('role'), 'status');
    assert.ok(status.textContent?.includes(label), lang);
    showSocialStatus(status, 'ready');
    assert.equal(status.dataset.status, 'ready');
    assert.equal(status.hasAttribute('role'), false);
    assert.ok(!status.textContent?.includes(label), lang);
  }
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

test('Xの手動診断は応答した通常タブだけを調べ、一時キーや受信処理を残さない', async (t) => {
  const { api, state } = fixture(t);
  let listener: ((msg: unknown, sender: unknown) => void) | undefined;
  const remove = t.mock.fn(async (key: string) => assert.equal(key, xProbeKey));
  const set = t.mock.fn(async (data: Record<string, string>) => {
    assert.deepEqual(Object.keys(data), [xProbeKey]);
    const probe = data[xProbeKey];
    assert.match(probe, /^[a-f0-9-]{36}$/);
    const msg = { type: 'X_CHECK_REPLY', probe };
    const sender = { id: 'app', origin: captureOrigins.x, frameId: 0, tab: { id: 15, incognito: false } };
    assert.ok(listener);
    listener(msg, { ...sender, id: 'foreign' });
    listener(msg, { ...sender, origin: 'https://example.org' });
    listener(msg, { ...sender, frameId: 1 });
    listener(msg, { ...sender, tab: { id: 3, incognito: true } });
    listener({ ...msg, probe: 'old' }, sender);
    assert.equal(api.tabs.sendMessage.mock.callCount(), 0);
    listener(msg, { ...sender, tab: { id: 42 } });
    listener(msg, { ...sender, tab: { id: 42 } });
  });
  Object.assign(api, {
    runtime: {
      id: 'app',
      onMessage: {
        addListener: (fn: typeof listener) => {
          listener = fn;
        },
        removeListener: (fn: typeof listener) => {
          assert.equal(listener, fn);
          listener = undefined;
        },
      },
    },
    storage: { local: { set, remove } },
  });
  state.reply = async (id) => (id === 42 ? { network: 'x', actions: ['like'] } : undefined);
  assert.equal(await diagnoseSocialSite(x), 'xUnverified');
  assert.equal(set.mock.callCount(), 0);
  assert.equal(await diagnoseSocialSite(x, false, true), 'xResponded');
  assert.equal(api.tabs.sendMessage.mock.callCount(), 1);
  assert.equal(api.tabs.sendMessage.mock.calls[0].arguments[0], 42);
  assert.equal(remove.mock.callCount(), 1);
  assert.equal(listener, undefined);
  state.reply = async () => ({ network: 'x', actions: ['like'], captureWarning: true });
  api.tabs.sendMessage.mock.resetCalls();
  assert.equal(await diagnoseSocialSite(x, false, true), 'captureWarning');
  assert.equal(api.tabs.sendMessage.mock.callCount(), 1);
  assert.equal(api.tabs.sendMessage.mock.calls[0].arguments[0], 42);
  assert.equal(remove.mock.callCount(), 2);
  assert.equal(listener, undefined);
  set.mock.mockImplementation(async () => {});
  assert.equal(await diagnoseSocialSite(x, false, true), 'xNoReply');
  assert.equal(api.tabs.sendMessage.mock.callCount(), 1);
  assert.equal(listener, undefined);
  set.mock.mockImplementation(async () => {
    throw Error('unavailable');
  });
  assert.equal(await diagnoseSocialSite(x, false, true), 'unknown');
  assert.equal(remove.mock.callCount(), 4);
  assert.equal(listener, undefined);
});
