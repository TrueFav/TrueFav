import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { activateTab, combineSuggestions, matchingTabs, preferOpenTabs } from '../src/lib/open-tabs';
import { openTabsKey } from '../src/lib/quick-search';
import { removePosts, saveBookmark, searchRanking, setSearchRanking } from '../src/lib/repository';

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
    focusError: false,
    redirected: false,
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
        const selected = state.tabs.find((tab) => tab.id === id)!;
        return { ...selected, active: true, url: state.redirected ? 'https://changed.test/' : selected.url };
      },
    },
    windows: {
      get: async () => ({ type: state.normal ? 'normal' : 'popup', incognito: false }),
      update: async (id: number, options: object) => {
        calls.push(['focus', id, options]);
        if (state.focusError) throw Error('closed');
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

test('候補が6件埋まっても先頭タブの詳細は同じURLの保存カードに向ける', () => {
  const tab = { tabId: 3, title: 'タブ', url: 'https://forest.test/' };
  const detail = { kind: 'detail' as const, id: 'saved', savedAt: '2026-12-01T00:00:00.000Z' };
  const links = Array.from({ length: 5 }, (_, i) => ({ title: '候補', url: 'https://forest.test/' + i }));
  const saved = { title: '保存カード', url: 'https://forest.test', detail };
  assert.deepEqual(combineSuggestions([tab], [...links, saved]), [{ ...tab, detail }, ...links]);
  assert.equal('detail' in tab, false);
});

test('入力前は保存した5件の順番と題を維持し、同じウィンドウの新しいタブを優先する', async () => {
  const { api, state } = fixture();
  const links = Array.from({ length: 5 }, (_, i) => ({ title: '保存 ' + i, url: target.url + '/' + i }));
  state.tabs = [
    ...links.map((link, i) => ({ ...target, url: link.url, id: 10 + i, lastAccessed: 300 })),
    { ...target, id: 20, windowId: here.windowId, url: links[0].url, lastAccessed: 200 },
    { ...target, id: 21, windowId: here.windowId, url: links[0].url, lastAccessed: 100 },
    { ...target, id: 22, url: links[1].url, incognito: true, lastAccessed: 400 },
    { ...target, id: 23, url: links[1].url + '#part', lastAccessed: 500 },
    { ...target, id: 24, url: links[1].url, lastAccessed: 600, pendingUrl: links[2].url },
    { ...target, id: 25, url: 'https://unrelated.example/' },
  ];
  assert.deepEqual(await preferOpenTabs(api, here, []), []);
  state.enabled = false;
  assert.deepEqual(await preferOpenTabs(api, here, links), links);
  state.enabled = true;
  state.granted = false;
  assert.deepEqual(await preferOpenTabs(api, here, links), links);
  assert.equal(state.reads, 0);
  state.granted = true;
  assert.deepEqual(
    await preferOpenTabs(api, here, links),
    links.map((link, i) => ({ ...link, tabId: i === 0 ? 20 : 10 + i })),
  );
});

test('保存済みURLへTrueFavから移動できた時だけ、記録オンなら利用順に加える', async (t) => {
  const { api, state } = fixture();
  const link = await saveBookmark(
    { url: target.url, title: '保存した題', memo: '', text: '', tags: [] },
    'new',
  );
  t.after(async () => {
    await setSearchRanking(false);
    await removePosts([link.id]);
  });
  const move = () => activateTab(api, here, target.id, target.url);
  await setSearchRanking(false);
  assert.ok(await move());
  assert.equal(await searchRanking(), undefined);
  await setSearchRanking(true);
  state.redirected = true;
  assert.equal(await move(), false);
  state.redirected = false;
  state.focusError = true;
  assert.equal(await move(), false);
  state.focusError = false;
  const other = { ...target, id: 3, url: target.url + '#other' };
  state.tabs.push(other);
  assert.ok(await activateTab(api, here, other.id, other.url));
  await matchingTabs(api, '森', here);
  assert.deepEqual(await searchRanking(), []);
  assert.ok(await move());
  assert.deepEqual(await searchRanking(), [link.id]);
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
