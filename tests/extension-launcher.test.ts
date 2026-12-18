import assert from 'node:assert/strict';
import test from 'node:test';
import { registerLibraryLauncher } from '../src/lib/extension-launcher';
import { detectLibrary, officialSite, openLibrary, storeId } from '../src/lib/launcher-protocol';

const url = 'chrome-extension://' + storeId + '/index.html';
const sender = {
  origin: officialSite,
  url: officialSite + '/',
  frameId: 0,
  documentLifecycle: 'active',
  tab: { active: true, incognito: false },
};
type Receive = (message: unknown, from: object, reply: (result: boolean) => void) => boolean;

function fixture(id: string = storeId) {
  let receive: Receive | undefined;
  let toolbar!: () => Promise<void>;
  const calls: unknown[] = [];
  let active = false;
  const api = {
    runtime: {
      id,
      onMessageExternal: { addListener: (handler: Receive) => (receive = handler) },
      getURL: (path: string) => 'chrome-extension://' + id + '/' + path,
      getContexts: async (filter: chrome.runtime.ContextFilter) => {
        calls.push('contexts');
        assert.deepEqual(filter.documentUrls, [url]);
        assert.deepEqual(filter.frameIds, [0]);
        return active ? [{ tabId: 35, windowId: 7 }] : [];
      },
    },
    action: { onClicked: { addListener: (handler: typeof toolbar) => (toolbar = handler) } },
    tabs: {
      query: async (filter: chrome.tabs.QueryInfo) => {
        assert.deepEqual(filter, { discarded: true });
        return [{ id: 34, url: url + '?demo=1', windowId: 8 }];
      },
      create: async (tab: object) => {
        calls.push(['create', tab]);
        active = true;
        return { id: 35 };
      },
      update: async (...args: unknown[]) => calls.push(['tab', ...args]),
    },
    windows: { update: async (...args: unknown[]) => calls.push(['window', ...args]) },
  };
  registerLibraryLauncher(api as unknown as typeof chrome);
  function send(message: unknown, from: object = sender) {
    return new Promise<boolean | undefined>((resolve) => {
      if (!receive?.(message, from, resolve)) resolve(undefined);
    });
  }
  return { api, calls, send, toolbar, receive };
}

test('公式Web版の導入確認は一覧や保存データに触れず、別IDでは外部メッセージを受けない', async () => {
  assert.equal(fixture('development').receive, undefined);
  const { calls, send } = fixture();
  assert.equal(await send(detectLibrary), true);
  assert.equal(await send(detectLibrary, { ...sender, url: officialSite + '/index.html' }), true);
  assert.equal(
    await send(detectLibrary, { ...sender, url: officialSite + '/index.html#choose-library' }),
    true,
  );
  for (const overrides of [
    { id: storeId },
    { origin: 'https://other.invalid' },
    { url: officialSite + '/index.html?code=example' },
    { url: officialSite + '/index.html#choose-library&share=example' },
    { url: officialSite + '/index.html#choose-library/' },
    { url: officialSite + '/#choose-library' },
    { url: officialSite + '/#share=example' },
    { url: officialSite + '/handoff.html' },
    { frameId: 3 },
    { documentLifecycle: 'prerender' },
    { tab: { active: true, incognito: true } },
    { tab: { active: false, incognito: false } },
    { tab: undefined },
  ]) {
    for (const message of [detectLibrary, openLibrary]) {
      assert.equal(await send(message, { ...sender, ...overrides }), undefined);
    }
  }
  for (const other of [{ type: openLibrary, url }, [openLibrary], 'save', null])
    assert.equal(await send(other), undefined);
  assert.deepEqual(calls, []);
});

test('ツールバーとWeb版の起動が重なっても一覧は1つだけ作り、再呼び出しではURLを変更しない', async () => {
  const { calls, send, toolbar } = fixture();
  const [first, second] = await Promise.all([send(openLibrary), send(openLibrary), toolbar()]);
  assert.equal(first, true);
  assert.equal(second, true);
  assert.deepEqual(calls.filter(Array.isArray), [['create', { url }]]);
  calls.length = 0;
  assert.equal(await send(openLibrary), true);
  assert.deepEqual(calls.filter(Array.isArray), [
    ['tab', 35, { active: true }],
    ['window', 7, { focused: true }],
  ]);
});

test('タブの作成に失敗しても外部には理由を返さず、次の操作でやり直せる', async () => {
  const { api, send } = fixture();
  const create = api.tabs.create;
  api.tabs.create = async () => {
    throw Error('internal');
  };
  assert.equal(await send(openLibrary), false);
  api.tabs.create = create;
  assert.equal(await send(openLibrary), true);
});

test('休止中の一覧を識別できた場合だけ、そのタブとウィンドウを再選択する', async () => {
  const { api, calls, send } = fixture();
  api.tabs.query = async () => [
    { id: 33, url, windowId: 8, incognito: true },
    { id: 34, url: url + '?demo=1', windowId: 8 },
    { id: 35, url, windowId: 7 },
  ];
  assert.equal(await send(openLibrary), true);
  assert.deepEqual(calls.filter(Array.isArray), [
    ['tab', 35, { active: true }],
    ['window', 7, { focused: true }],
  ]);
});
