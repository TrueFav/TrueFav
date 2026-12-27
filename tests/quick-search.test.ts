import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { storeId } from '../src/lib/launcher-protocol';
import {
  historyKey,
  newTabSuggestionsKey,
  searchIntent,
  webSearchEnabled,
  webSearchKey,
} from '../src/lib/quick-search';
import { removePosts, saveBookmark } from '../src/lib/repository';
import { initializeSearchSettings, registerSearch, runSearch } from '../src/lib/search-command';

test('Chrome版を新しく入れた時だけWeb検索とNew Tabの保存済み候補をオンにする', async () => {
  const initial = { [webSearchKey]: true, [newTabSuggestionsKey]: true, [historyKey]: 'offer' };
  const writes: Record<string, unknown>[] = [];
  let bytes = 0;
  let chromeBuild = true;
  const api = {
    runtime: {
      getManifest: () => ({
        web_accessible_resources: chromeBuild ? [{ resources: ['page-panel.html'] }] : undefined,
      }),
    },
    storage: {
      local: {
        async getBytesInUse() {
          if (bytes < 0) throw Error('unavailable');
          return bytes;
        },
        async set(data: Record<string, unknown>) {
          writes.push(data);
          bytes = 100;
        },
      },
    },
  } as unknown as typeof chrome;
  for (const reason of ['update', 'chrome_update', 'shared_module_update'])
    await initializeSearchSettings(api, { reason });
  await initializeSearchSettings(api, { reason: 'install', previousVersion: '0.20.4' });
  chromeBuild = false;
  await initializeSearchSettings(api, { reason: 'install' });
  chromeBuild = true;
  bytes = -1;
  await assert.rejects(initializeSearchSettings(api, { reason: 'install' }), /unavailable/);
  assert.deepEqual(writes, []);
  bytes = 0;
  await initializeSearchSettings(api, { reason: 'install' });
  assert.deepEqual(writes, [initial]);
  // 開発版を読み込み直しても、オフにした設定や初期化後の変更は上書きしない。
  await initializeSearchSettings(api, { reason: 'install' });
  assert.deepEqual(writes, [initial]);
});

const tab = { id: 7, windowId: 2, active: true, incognito: false } as chrome.tabs.Tab;
const blocked = [
  'javascript:alert(1)',
  'data:text/html,test',
  'file:///tmp/test',
  'chrome://settings',
  'chrome-extension://example/index.html',
  'ftp://example.org/',
  '//example.org/private',
  'https://user:password@example.org',
  'https://@example.org/',
  'user@example.org',
  'https:///example.org',
  'https//example.org/path',
  'HTTP//example.org/a?key=sample',
  'http://',
  'https://example.org/a b',
  'example.org:99999/private',
  '127.0.0.1:oops/path',
  '[::1]:bad/a',
  'deleted.invalid./private',
  'https://example.org\\private',
  'https://example.org/\nsecret',
  'https://notes.truefav.invalid/item',
  'deleted.invalid/private',
  '長'.repeat(8193),
];

test('空欄、通常の検索、検索演算子、ドメインとURLを区別する', () => {
  assert.deepEqual(searchIntent('　 '), { kind: 'empty' });
  for (const text of ['散歩道', '公園 地図', 'site:example.com text', 'filetype:pdf 旅行', '3.14 円'])
    assert.deepEqual(searchIntent('  ' + text + '　'), { kind: 'web', text });
  for (const [text, url] of [
    ['example.org', 'https://example.org/'],
    ['example.org./a', 'https://example.org./a'],
    [' HTTP://EXAMPLE.ORG:80/page?lang=ja#top ', 'http://example.org/page?lang=ja#top'],
    ['example.org/@user', 'https://example.org/@user'],
    ['例え.テスト/地図', 'https://xn--r8jz45g.xn--zckzah/%E5%9C%B0%E5%9B%B3'],
    ['localhost:3000', 'https://localhost:3000/'],
    ['127.0.0.1:9000/a', 'https://127.0.0.1:9000/a'],
    ['[::1]:8443', 'https://[::1]:8443/'],
  ])
    assert.deepEqual(searchIntent(text), { kind: 'url', url }, text);
});

type Receive = (message: unknown, sender: object, reply: (result: unknown) => void) => boolean;
type Suggestion = chrome.omnibox.SuggestResult;
type Where = 'currentTab' | 'newForegroundTab' | 'newBackgroundTab';
function fixture() {
  const state = { enabled: false, granted: false, fail: '', tab };
  const calls: unknown[] = [];
  const receivers: Receive[] = [];
  let removed!: (change: chrome.permissions.Permissions) => void;
  let changed!: (text: string, suggest: (rows: Suggestion[]) => void) => void;
  let entered!: (text: string, where: Where) => void;
  let cancel!: () => void;
  const api = {
    runtime: {
      id: storeId,
      getManifest: () => ({ web_accessible_resources: [{ resources: ['page-panel.html'] }] }),
      getURL: (path: string) => 'chrome-extension://' + storeId + '/' + path,
      onMessage: { addListener: (fn: Receive) => receivers.push(fn) },
    },
    storage: {
      local: {
        async get() {
          if (state.fail === 'storage') throw Error('Storage unavailable');
          return { [webSearchKey]: state.enabled };
        },
        async set(data: Record<string, boolean>) {
          state.enabled = data[webSearchKey];
        },
      },
    },
    permissions: {
      async contains(p: chrome.permissions.Permissions) {
        if (state.fail === 'permissions') throw Error('Permissions unavailable');
        assert.deepEqual(p, { permissions: ['search'] });
        return state.granted;
      },
      onRemoved: { addListener: (fn: typeof removed) => (removed = fn) },
    },
    windows: { getLastFocused: async () => ({ id: tab.windowId }) },
    tabs: {
      query: async () => [state.tab],
      update: async (id: number, data: object) => calls.push(['update', id, data]),
      async create(data: object) {
        calls.push(['create', data]);
        return { id: 42 };
      },
    },
    search: { query: async (args: object) => calls.push(['search', args]) },
    omnibox: {
      setDefaultSuggestion() {},
      onInputStarted: { addListener() {} },
      onInputChanged: { addListener: (fn: typeof changed) => (changed = fn) },
      onInputEntered: { addListener: (fn: typeof entered) => (entered = fn) },
      onInputCancelled: { addListener: (fn: typeof cancel) => (cancel = fn) },
    },
  } as unknown as typeof chrome;
  const launch = async () => {
    calls.push('library');
    return undefined;
  };
  registerSearch(api, launch);
  const send = (sender: object, message: unknown) =>
    new Promise<unknown>((reply) => {
      if (!receivers.some((receive) => receive(message, sender, reply))) reply(undefined);
    });
  const suggest = (text: string) => new Promise<Suggestion[]>((resolve) => changed(text, resolve));
  async function enter(text: string, where: Where = 'currentTab') {
    entered(text, where);
    await new Promise<void>((done) => setImmediate(done));
  }
  return { state, calls, api, launch, removed, cancel, send, suggest, enter };
}

test('不正なURL・認証情報と操作の取り違えを実行時にも拒否し、検索語として送信しない', async () => {
  const { api, launch, state, calls } = fixture();
  state.enabled = state.granted = true;
  for (const text of blocked) {
    assert.equal(searchIntent(text).kind, 'invalid', text.slice(0, 80));
    assert.equal(await runSearch(api, launch, tab, text, 'web'), false);
    assert.equal(await runSearch(api, launch, tab, text, 'url'), false);
  }
  assert.equal(await runSearch(api, launch, tab, 'example.org', 'web'), false);
  assert.equal(await runSearch(api, launch, tab, '散歩道', 'url'), false);
  for (const text of [undefined, 42, [], '', '　'])
    assert.equal(await runSearch(api, launch, tab, text, 'web'), false);
  for (const change of [{ active: false }, { incognito: true }, { id: undefined }])
    assert.equal(await runSearch(api, launch, { ...tab, ...change }, '散歩道', 'web'), false);
  assert.deepEqual(calls, []);
});

test('設定と権限の両方が必要。読み取り失敗や許可の取り消し時はURLもWeb検索も実行しない', async () => {
  const { api, launch, state, calls, removed } = fixture();
  for (const patch of [
    { enabled: false, granted: true },
    { enabled: true, granted: false },
    { enabled: true, granted: true, fail: 'storage' },
    { enabled: true, granted: true, fail: 'permissions' },
  ]) {
    Object.assign(state, patch);
    assert.equal(await webSearchEnabled(api), false);
    assert.equal(await runSearch(api, launch, tab, 'example.org', 'url'), false);
    assert.equal(await runSearch(api, launch, tab, '散歩', 'web'), false);
  }
  state.fail = '';
  assert.equal(await webSearchEnabled(api), true);
  removed({ permissions: ['favicon'] });
  assert.equal(await webSearchEnabled(api), true);
  removed({ permissions: ['search'] });
  assert.equal(await webSearchEnabled(api), false);
  assert.deepEqual(calls, []);
});

test('URLは直接開き、通常の語句だけをChromeへ送る。現在、前面、背面のタブを区別する', async () => {
  const { api, launch, state, calls } = fixture();
  state.enabled = state.granted = true;
  for (const where of ['currentTab', 'newForegroundTab', 'newBackgroundTab'] as const) {
    assert.equal(await runSearch(api, launch, tab, 'example.org', 'url', where), true);
    assert.equal(await runSearch(api, launch, tab, ' 散歩 ', 'web', where), true);
  }
  const url = 'https://example.org/';
  assert.deepEqual(calls, [
    ['update', 7, { url }],
    ['search', { text: '散歩', tabId: 7 }],
    ['create', { url, windowId: 2, active: true }],
    ['search', { text: '散歩', disposition: 'NEW_TAB' }],
    ['create', { url, windowId: 2, active: false }],
    ['create', { url: 'about:blank', windowId: 2, active: false }],
    ['search', { text: '散歩', tabId: 42 }],
  ]);
});

test('Shift+EnterはWeb検索がオンでも検索語を一覧内にだけ渡す', async (t) => {
  const { api, state, calls } = fixture();
  state.enabled = state.granted = true;
  const bus = new BroadcastChannel('truefav:library-visit');
  t.after(() => bus.close());
  const visits: unknown[] = [];
  bus.onmessage = ({ data }) => {
    if (data.tabId !== 78 || !data.target) return;
    visits.push(data.target);
    bus.postMessage({ token: data.token, tabId: 78, state: 'opened' });
  };
  assert.equal(await runSearch(api, async () => 78, tab, '  example.org  ', 'lookup'), true);
  assert.deepEqual(visits, [{ kind: 'lookup', text: 'example.org' }]);
  assert.deepEqual(calls, []);
});

test('検索の実行は自分のポップアップと正規のサイドバーからだけ受け付ける', async () => {
  const { api, state, send, calls } = fixture();
  state.enabled = state.granted = true;
  const popup = { id: storeId, url: api.runtime.getURL('quick-search.html'), frameId: 0, tab };
  const panel = {
    ...popup,
    url: api.runtime.getURL('page-panel.html'),
    frameId: 1,
    documentId: 'test',
    documentLifecycle: 'active',
  };
  const message = { type: 'truefav:quick-search:run', text: '古書店', action: 'web' };
  const detail = {
    type: 'truefav:quick-search:detail',
    detail: { kind: 'detail', id: 'card', savedAt: '2026-12-23T12:00:00.000Z' },
  };
  for (const sender of [
    { ...popup, id: 'other' },
    { ...popup, frameId: 1 },
    { ...popup, url: 'https://example.org/' },
    { ...panel, frameId: 0 },
    { ...panel, documentLifecycle: 'prerender' },
    { ...panel, tab: { ...tab, incognito: true } },
  ]) {
    assert.equal(await send(sender, message), undefined);
    assert.equal(await send(sender, detail), undefined);
  }
  assert.equal(await send(panel, { ...detail, detail: { id: 'card' } }), false);
  assert.deepEqual(calls, []);
  assert.equal(await send(popup, message), true);
  assert.equal(await send(panel, message), true);
  assert.deepEqual(calls, [
    ['create', { active: true, url: 'about:blank', windowId: tab.windowId }],
    ['search', { text: '古書店', tabId: 42 }],
    ['search', { text: '古書店', disposition: 'NEW_TAB' }],
  ]);
  // 既存の一覧を開けない場合も、詳細の要求はURL移動やWeb検索に変換しない。
  assert.equal(await send(panel, detail), false);
  assert.equal(await send(popup, detail), false);
  assert.deepEqual(calls.slice(3), ['library', 'library']);
});

test('tf は保存済み候補の選択時に検索せず、未確定の入力や権限の変化でWeb検索へ切り替えない', async (t) => {
  const manifest = JSON.parse(await readFile(new URL('../public/manifest.json', import.meta.url), 'utf8'));
  assert.equal(manifest.omnibox.keyword, 'tf');
  const { state, suggest, enter, calls, cancel } = fixture();
  const text = 'tf-2026-testtown';
  const url = 'https://example.org/tf-fixture';
  const card = await saveBookmark(
    { url, title: text + ' A&B <駅>', text: '本文', memo: '非公開のメモ' },
    'new',
  );
  t.after(() => removePosts([card.id]));
  // 候補のキャッシュ破棄まで30秒待たずに試験を終了できるようにする。
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const rows = await suggest(text);
  assert.deepEqual(rows, [
    { content: url, description: text + ' A&amp;B &lt;駅&gt; <url>example.org</url>' },
  ]);
  assert.deepEqual(calls, []);
  await enter(url);
  assert.deepEqual(calls.splice(0), [['update', tab.id, { url }]]);
  await suggest(text);
  state.enabled = state.granted = true;
  await enter(text);
  assert.deepEqual(calls.splice(0), ['library']);
  await suggest(text);
  state.granted = false;
  await enter(text);
  assert.deepEqual(calls, []);
  state.granted = true;
  await suggest(text);
  cancel();
  await enter(text);
  assert.deepEqual(calls.splice(0), ['library']);
  await suggest(text);
  await enter(text);
  assert.deepEqual(calls, [['search', { text, tabId: tab.id }]]);
  t.mock.timers.tick(30000);
});
