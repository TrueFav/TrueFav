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

function fixture(id: string = storeId, withPanel = false) {
  let receive: Receive | undefined;
  let receivePanel: Receive | undefined;
  let toolbar!: (source?: { windowId: number; incognito?: boolean }) => Promise<void>;
  const calls: unknown[] = [];
  const library = new Map<number, Partial<chrome.tabs.Tab>>();
  const panel = { setting: undefined as unknown, error: false, fail: false };
  let inCallback = false;
  const api = {
    runtime: {
      id,
      getManifest: () => ({ side_panel: { default_path: 'side-panel.html' } }),
      get lastError() {
        return panel.error ? { message: 'Storage unavailable' } : undefined;
      },
      onMessage: { addListener: (handler: Receive) => (receivePanel = handler) },
      onMessageExternal: { addListener: (handler: Receive) => (receive = handler) },
      getURL: (path: string) => 'chrome-extension://' + id + '/' + path,
      getContexts: async (filter: chrome.runtime.ContextFilter) => {
        calls.push('contexts');
        assert.deepEqual(filter.documentUrls, ['chrome-extension://' + id + '/index.html']);
        assert.deepEqual(filter.frameIds, [0]);
        return [...library].map(([tabId, tab]) => ({ tabId, windowId: tab.windowId }));
      },
    },
    sidePanel: withPanel
      ? {
          async open({ windowId }: { windowId: number }) {
            calls.push(['panel', windowId, inCallback]);
            if (panel.fail) throw new Error('Panel unavailable');
          },
        }
      : undefined,
    storage: {
      local: {
        get(key: string, callback: (data: object) => void) {
          assert.equal(key, 'truefav:side-panel:action');
          queueMicrotask(() => {
            inCallback = true;
            callback({ [key]: panel.setting });
            inCallback = false;
          });
        },
      },
    },
    action: { onClicked: { addListener: (handler: typeof toolbar) => (toolbar = handler) } },
    tabs: {
      get: async (id: number) => {
        const tab = library.get(id);
        if (!tab) throw new Error('Tab closed');
        return { id, ...tab };
      },
      query: async (filter: chrome.tabs.QueryInfo): Promise<Partial<chrome.tabs.Tab>[]> => {
        assert.deepEqual(filter, { discarded: true });
        return [{ id: 34, url: url + '?demo=1', windowId: 8 }];
      },
      create: async (tab: object) => {
        calls.push(['create', tab]);
        library.set(35, { windowId: 7 });
        return { id: 35 };
      },
      update: async (...args: unknown[]): Promise<{ windowId: number } | undefined> => {
        calls.push(['tab', ...args]);
        return undefined;
      },
    },
    windows: { update: async (...args: unknown[]) => calls.push(['window', ...args]) },
  };
  registerLibraryLauncher(api as unknown as typeof chrome);
  function send(message: unknown, from: object = sender) {
    return new Promise<boolean | undefined>((resolve) => {
      if (!receive?.(message, from, resolve)) resolve(undefined);
    });
  }
  function sendPanel(message: unknown, from: object) {
    return new Promise<boolean | undefined>((resolve) => {
      if (!receivePanel?.(message, from, resolve)) resolve(undefined);
    });
  }
  return { api, calls, send, sendPanel, toolbar, receive, library, panel };
}

test('アイコンは設定がtrueのときだけクリック元のパネルを開き、公式Web版の起動は一覧のまま', async () => {
  const { panel, calls, toolbar, send } = fixture(storeId, true);
  panel.setting = true;
  await toolbar({ windowId: 7 });
  // SWの起動直後もストレージのコールバック内で開き、ユーザー操作を引き継ぐ。
  assert.deepEqual(calls, [['panel', 7, true]]);
  assert.equal(await send(openLibrary), true);
  assert.deepEqual(calls.filter(Array.isArray), [
    ['panel', 7, true],
    ['create', { url }],
  ]);
  calls.length = 0;
  panel.setting = false;
  await toolbar({ windowId: 7 });
  assert.deepEqual(calls.filter(Array.isArray), [
    ['tab', 35, { active: true }],
    ['window', 7, { focused: true }],
  ]);
});

test('初期設定、無効な値、読み込み失敗、シークレットでは一覧を利用し、パネル起動失敗時も一覧に戻る', async () => {
  for (const testCase of [
    {},
    { setting: 'true' },
    { setting: true, error: true },
    { setting: true, incognito: true },
    { setting: true, fail: true },
  ]) {
    const { panel, calls, toolbar } = fixture(storeId, true);
    Object.assign(panel, testCase);
    await toolbar({ windowId: 7, incognito: testCase.incognito });
    assert.deepEqual(calls.filter(Array.isArray), [
      ...(testCase.fail ? [['panel', 7, true]] : []),
      ['create', testCase.incognito ? { url } : { url, windowId: 7 }],
    ]);
  }
});

test('パネルからの一覧起動は開発版でも拡張自身の固定URLとメインフレームに限定する', async () => {
  const id = 'development';
  const { api, sendPanel, calls, panel } = fixture(id, true);
  const from = { id, url: api.runtime.getURL('side-panel.html') };
  const command = 'truefav:side-panel:open-library';
  panel.setting = true;
  for (const other of [
    { id: storeId },
    { id: undefined },
    { url: api.runtime.getURL('index.html') },
    { url: from.url + '?test' },
    { url: from.url + '#test' },
    { url: 'https://example.invalid/side-panel.html' },
    { frameId: 1 },
    { tab: { windowId: 7 } },
    { tab: { windowId: 7, incognito: true }, frameId: 0 },
  ])
    assert.equal(await sendPanel(command, { ...from, ...other }), undefined);
  assert.equal(await sendPanel({ type: command }, from), undefined);
  assert.equal(await sendPanel(openLibrary, from), undefined);
  assert.deepEqual(calls, []);
  assert.equal(await sendPanel(command, from), true);
  assert.equal(await sendPanel(command, { ...from, frameId: 0 }), true);
  assert.deepEqual(calls.filter(Array.isArray), [
    ['create', { url: api.runtime.getURL('index.html') }],
    ['tab', 35, { active: true }],
    ['window', 7, { focused: true }],
  ]);
});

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
    { id: 31, url: undefined, windowId: 5 },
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

test('複数ウィンドウでは起動元の一覧を選び、稼働中の一覧があれば休止タブを起こさない', async () => {
  const { library, calls, send, toolbar } = fixture();
  const here = { ...sender, tab: { ...sender.tab, windowId: 8 } };
  library.set(31, { windowId: 7, active: true });
  library.set(32, { windowId: 8, pendingUrl: 'https://example.invalid/' });
  library.set(33, { windowId: 8 });
  assert.equal(await send(openLibrary, here), true);
  await toolbar({ windowId: 7 });
  library.set(33, { windowId: 8, discarded: true });
  assert.equal(await send(openLibrary, here), true);
  library.delete(31);
  assert.equal(await send(openLibrary, here), true);
  assert.deepEqual(calls.filter(Array.isArray), [
    ['tab', 33, { active: true }],
    ['window', 8, { focused: true }],
    ['tab', 31, { active: true }],
    ['window', 7, { focused: true }],
    ['tab', 31, { active: true }],
    ['window', 7, { focused: true }],
    ['tab', 33, { active: true }],
    ['window', 8, { focused: true }],
  ]);
});

test('一覧が選択直前に閉じたときは起動元に作り直し、移動した場合は移動先に戻る', async () => {
  const { api, library, calls, send } = fixture();
  library.set(31, { windowId: 7 });
  api.tabs.update = async () => {
    library.delete(31);
    throw new Error('Closed');
  };
  assert.equal(await send(openLibrary, { ...sender, tab: { ...sender.tab, windowId: 8 } }), true);
  assert.deepEqual(calls.filter(Array.isArray), [['create', { url, windowId: 8 }]]);
  calls.length = 0;
  api.tabs.update = async () => ({ windowId: 9 });
  assert.equal(await send(openLibrary), true);
  assert.deepEqual(calls.filter(Array.isArray), [['window', 9, { focused: true }]]);
});

test('フォーカスの失敗はタブを増やさずに通知し、次の操作で再試行できる', async () => {
  const { api, calls, library, send } = fixture();
  library.set(31, { windowId: 7 });
  const update = api.windows.update;
  api.windows.update = async () => {
    throw new Error('Not focused');
  };
  assert.equal(await send(openLibrary), false);
  api.windows.update = update;
  assert.equal(await send(openLibrary), true);
  assert.deepEqual(calls.filter(Array.isArray), [
    ['tab', 31, { active: true }],
    ['tab', 31, { active: true }],
    ['window', 7, { focused: true }],
  ]);
});
