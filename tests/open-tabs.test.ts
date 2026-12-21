import assert from 'node:assert/strict';
import test from 'node:test';
import { activateTab, combineSuggestions, matchingTabs } from '../src/lib/open-tabs';
import { openTabsKey } from '../src/lib/quick-search';

const here = {
  id: 1,
  active: true,
  windowId: 7,
  incognito: false,
  url: 'https://current.test/',
  title: '森の古書店',
} as chrome.tabs.Tab;
const target = {
  ...here,
  id: 2,
  active: false,
  windowId: 8,
  title: '森の古書店',
  url: 'https://forest.test/book',
};
function fixture() {
  const state = {
    enabled: true,
    granted: true,
    normal: true,
    closed: false,
    tabs: [target] as chrome.tabs.Tab[],
    reads: 0,
  };
  const calls: unknown[] = [];
  const api = {
    permissions: {
      contains: async (p: chrome.permissions.Permissions) => {
        assert.deepEqual(p, { permissions: ['tabs'] });
        return state.granted;
      },
    },
    storage: { local: { get: async () => ({ [openTabsKey]: state.enabled }) } },
    tabs: {
      query: async (options: object) => {
        state.reads++;
        assert.deepEqual(options, { windowType: 'normal' });
        return state.tabs;
      },
      get: async (id: number) => {
        if (state.closed) throw Error('closed');
        return state.tabs.find((t) => t.id === id);
      },
      update: async (id: number, options: object) => {
        calls.push(['activate', id, options]);
        return { ...target, active: true };
      },
    },
    windows: {
      get: async () => ({ type: state.normal ? 'normal' : 'popup', incognito: false }),
      update: async (id: number, options: object) => {
        calls.push(['focus', id, options]);
      },
    },
  } as unknown as typeof chrome;
  return { api, state, calls };
}

test('タブ候補をオフにした端末、許可なし、空欄、シークレットでは他タブを照会しない', async () => {
  const { api, state } = fixture();
  state.enabled = false;
  assert.deepEqual(await matchingTabs(api, '森', here), []);
  state.enabled = true;
  state.granted = false;
  assert.deepEqual(await matchingTabs(api, '森', here), []);
  state.granted = true;
  assert.deepEqual(await matchingTabs(api, '   ', here), []);
  assert.deepEqual(await matchingTabs(api, '森', { ...here, incognito: true }), []);
  assert.equal(state.reads, 0);
});

test('本人の通常タブからだけ候補を作り、同じURLは現在のウィンドウを優先し保存リンクとまとめる', async () => {
  const { api, state } = fixture();
  state.tabs = [
    here,
    target,
    { ...target, id: 3, windowId: 7 },
    { ...target, id: 4, incognito: true, url: 'https://secret.test/' },
    { ...target, id: 5, url: 'chrome://settings/' },
    { ...target, id: 6, url: 'https://who:secret@forest.test/' },
    { ...target, id: 7, url: 'https://old.test/', pendingUrl: 'https://new.test/' },
    { ...target, id: 8, url: 'https://forest.test/shop', title: '森の古書店 休業中' },
  ];
  const tabs = await matchingTabs(api, '森 ＦＯＲＥＳＴ -休業中', here);
  assert.deepEqual(tabs, [{ tabId: 3, title: target.title, url: target.url }]);
  const other = { title: '別ページ', url: 'https://forest.test/book#part' };
  assert.deepEqual(combineSuggestions(tabs, [{ title: '別の題', url: target.url! }, other]), [
    ...tabs,
    other,
  ]);
});

test('選んだ既存タブを再読み込みせずアクティブにし、所属ウィンドウにフォーカスを移す', async () => {
  const { api, calls } = fixture();
  assert.ok(await activateTab(api, here, 2, target.url));
  assert.deepEqual(calls, [
    ['activate', 2, { active: true }],
    ['focus', 8, { focused: true }],
  ]);
});

test('候補取得後に閉じたタブ、移動・許可解除済みのタブには切り替えず、検索や再作成もしない', async () => {
  const { api, state, calls } = fixture();
  const [row] = await matchingTabs(api, '古書店', here);
  const check = async () => assert.equal(await activateTab(api, here, row.tabId, row.url), false);
  state.closed = true;
  await check();
  state.closed = false;
  state.normal = false;
  await check();
  state.normal = true;
  state.tabs = [{ ...target, incognito: true }];
  await check();
  state.tabs = [{ ...target, url: 'https://changed.test/' }];
  await check();
  state.tabs = [target];
  state.granted = false;
  await check();
  state.granted = true;
  state.enabled = false;
  await check();
  assert.deepEqual(calls, []);
});
