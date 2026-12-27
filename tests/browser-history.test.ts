import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { historyLinks } from '../src/lib/browser-history';
import { companionId, registerNewTab } from '../src/lib/new-tab';
import { searchOnlyKey } from '../src/lib/new-tab-layout';
import { combineSuggestions } from '../src/lib/open-tabs';
import { historyKey, openTabsKey, newTabSuggestionsKey } from '../src/lib/quick-search';
import { registerSearch } from '../src/lib/search-command';
import { searchSuggestions } from '../src/lib/quick-search-results';

const source = {
  id: 3,
  windowId: 2,
  url: 'https://current.example/',
  active: true,
  incognito: false,
} as chrome.tabs.Tab;
const item = (i: number) => ({ url: 'https://history.example/' + i, title: '本屋 ' + i });
const result = (i: number) => ({ ...item(i), history: true as const });
function fixture() {
  const local: Record<string, unknown> = { [historyKey]: true, [newTabSuggestionsKey]: true };
  const state = { granted: true, revoke: false, fail: false, calls: [] as string[] };
  const api = {
    storage: {
      local: { get: async () => ({ ...local }), set: async (value: object) => Object.assign(local, value) },
      onChanged: { addListener() {} },
    },
    permissions: {
      contains: async ({ permissions }: chrome.permissions.Permissions) =>
        permissions?.[0] === 'tabs' || state.granted,
      onRemoved: { addListener() {} },
    },
    tabs: { query: async () => [{ id: 7, windowId: source.windowId, ...item(6) }] },
    history: {
      search: async ({ text }: { text: string }) => {
        state.calls.push(text);
        if (state.fail) throw Error('Unavailable');
        if (state.revoke) state.granted = false;
        return [
          ...[
            source.url,
            'chrome://settings',
            'file:///example',
            'https://u:p@site.example/',
            'https://note.truefav.invalid/1',
            'https://deleted.invalid/1',
            'https://host.example/callback?code=private',
            'https://host.example/#access_token=private',
          ].map((url) => ({ url, lastVisitTime: 10 })),
          ...Array.from({ length: 7 }, (_, i) => ({
            ...item(i),
            lastVisitTime: i,
            visitCount: 8,
            id: String(i),
          })),
          { ...item(6), lastVisitTime: 0 },
        ];
      },
    },
  } as unknown as typeof chrome;
  return { api, state, local };
}

test('履歴は初回の選択候補や許可だけでは参照しない。権限撤回と失敗は空候補にする', async () => {
  const { api, state, local } = fixture();
  for (const enabled of [undefined, 'offer', false]) {
    local[historyKey] = enabled;
    assert.deepEqual(await historyLinks(api, source, ''), []);
  }
  local[historyKey] = true;
  for (const tab of [
    { ...source, incognito: true },
    { ...source, active: false },
  ])
    assert.deepEqual(await historyLinks(api, tab, ''), []);
  for (const text of ['  ', '-本屋', 'a'.repeat(513)])
    assert.deepEqual(await historyLinks(api, source, text), []);
  state.granted = false;
  assert.deepEqual(await historyLinks(api, source, ''), []);
  assert.deepEqual(state.calls, []);
  state.granted = true;
  state.revoke = true;
  assert.deepEqual(await historyLinks(api, source, '本屋'), []);
  assert.equal(state.granted, false);
  state.granted = true;
  state.fail = true;
  assert.deepEqual(await historyLinks(api, source, ''), []);
  assert.deepEqual(state.calls, ['本屋', '']);
});

test('履歴に残る通常のURLから現在のページ・認証用URL・重複を除き、最近の5件と入力後の候補を返す', async () => {
  const { api, state } = fixture();
  assert.deepEqual(await historyLinks(api, source, ''), [6, 5, 4, 3, 2].map(result));
  assert.deepEqual(await historyLinks(api, source, '本屋 -6'), [5, 4, 3, 2, 1, 0].map(result));
  assert.deepEqual(await historyLinks(api, source, 'example/3'), [result(3)]);
  assert.deepEqual(state.calls, ['', '本屋', 'example/3']);
});

test('タブ、カード、履歴は URL ごとにまとめ、メモと詳細を残し、カード多数でも履歴を選べる', () => {
  const detail = { id: 'card', savedAt: '2026-12-20T12:00:00.000Z', kind: 'detail' as const };
  const tabs = [{ ...item(0), tabId: 2 }];
  const note = { url: '', title: '本屋のメモ', detail: { ...detail, id: 'note' } };
  const cards = [{ ...item(0), detail }, note, ...[1, 2, 3, 4, 5].map(item)];
  assert.deepEqual(combineSuggestions(tabs, cards, [0, 1, 8, 9, 10].map(result)), [
    { ...tabs[0], detail },
    note,
    item(1),
    item(2),
    result(8),
    result(9),
  ]);
  assert.deepEqual(
    combineSuggestions([], [], [1, 2, 3, 4, 5, 6].map(result)),
    [1, 2, 3, 4, 5, 6].map(result),
  );
});

test('履歴は許可した検索窓と対応版のNew Tabだけに返す。旧版・tf・入力前の検索欄のみの設定を守る', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { api, state, local } = fixture();
  type Listener = Parameters<typeof chrome.runtime.onMessage.addListener>[0];
  let internal!: Listener;
  let external!: Listener;
  const id = 'main';
  Object.assign(api, {
    runtime: {
      id,
      getURL: (name: string) => 'chrome-extension://main/' + name,
      getManifest: () => ({ web_accessible_resources: [{ resources: ['page-panel.html'] }] }),
      onMessage: { addListener: (f: Listener) => (internal = f) },
      onMessageExternal: { addListener: (f: Listener) => (external = f) },
      sendMessage: async () => {},
    },
  });
  registerNewTab(api, async () => undefined);
  registerSearch(api, async () => undefined);
  const ask = (other: boolean, text: string, recent: unknown = true, includeHistory = false) =>
    new Promise<unknown>((resolve) => {
      const sender = {
        frameId: 0,
        documentLifecycle: 'active',
        tab: source,
        id: other ? companionId : id,
        url: other
          ? 'chrome-extension://' + companionId + '/new-tab.html'
          : api.runtime.getURL('quick-search.html'),
      } as chrome.runtime.MessageSender;
      const message = {
        type: other ? 'truefav.new-tab.suggest' : 'truefav:quick-search:suggest',
        text,
        recent,
        includeTabs: true,
        includeHistory,
      };
      (other ? external : internal)(message, sender, resolve);
    });
  assert.deepEqual(await ask(true, ''), []);
  assert.deepEqual(await ask(true, '本屋'), []);
  assert.deepEqual(await searchSuggestions(api, '本屋', source), []);
  assert.deepEqual(await ask(false, '', 'true'), []);
  const companion = (text: string) => ask(true, text, text === '', true);
  assert.deepEqual(await ask(true, '', 'true', true), []);
  local[newTabSuggestionsKey] = false;
  assert.deepEqual(await companion('本屋'), []);
  local[newTabSuggestionsKey] = true;
  local[searchOnlyKey] = true;
  assert.deepEqual(await companion(''), []);
  state.granted = false;
  assert.deepEqual(await companion('本屋'), []);
  state.granted = true;
  assert.deepEqual(state.calls, []);
  local[openTabsKey] = true;
  assert.deepEqual(await ask(false, ''), [{ ...result(6), tabId: 7 }, ...[5, 4, 3, 2].map(result)]);
  assert.deepEqual(await ask(false, '本屋'), [{ ...item(6), tabId: 7 }, ...[5, 4, 3, 2, 1].map(result)]);
  assert.deepEqual(state.calls, ['', '本屋']);
  assert.deepEqual(await companion('本屋'), [{ ...item(6), tabId: 7 }, ...[5, 4, 3, 2, 1].map(result)]);
  local[searchOnlyKey] = false;
  assert.deepEqual(await companion(''), [{ ...result(6), tabId: 7 }, ...[5, 4, 3, 2].map(result)]);
  local[openTabsKey] = false;
  assert.deepEqual(await companion(''), [6, 5, 4, 3, 2].map(result));
  state.revoke = true;
  assert.deepEqual(await companion('本屋'), []);
  assert.deepEqual(state.calls, ['', '本屋', '本屋', '', '', '本屋']);
});
