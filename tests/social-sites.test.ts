import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import {
  dropRevokedSocialSites,
  enableInitialSites,
  enabledNetwork,
  offerSocialStart,
  restoreSocialSites,
  setSocialSite,
  socialStartKey,
} from '../src/lib/social-sites';
import { historyKey, openTabsKey } from '../src/lib/quick-search';
import { offersHistory, setSearchPermission } from '../src/lib/search-permissions';
import { socialOrigins } from '../src/lib/social';

const key = 'truefav-social-sites';
const pixiv = { origin: socialOrigins.pixiv, network: 'pixiv' };
const youtube = { origin: socialOrigins.youtube, network: 'youtube' };
const pixivId = 'truefav-social-www.pixiv.net';
const youtubeId = 'truefav-social-www.youtube.com';
type Script = chrome.scripting.RegisteredContentScript;

function fixture(t: TestContext) {
  const storage: Record<string, unknown> = {};
  const scripts = new Map<string, Script>();
  const denied = new Set<string>();
  const failing = new Set<string>();
  const injected: number[] = [];
  const contains = async ({ origins = [], permissions = [] }: chrome.permissions.Permissions) =>
    [...origins, ...permissions].every((p) => !denied.has(p));
  const request = t.mock.fn(contains);
  const remove = t.mock.fn(async ({ permissions = [] }: chrome.permissions.Permissions) => {
    for (const permission of permissions) denied.add(permission);
    return true;
  });
  const fetch = t.mock.method(globalThis, 'fetch', async () => assert.fail('復元時の外部通信'));
  const api = {
    storage: {
      local: {
        get: async () => structuredClone(storage),
        async set(values: Record<string, unknown>) {
          Object.assign(storage, structuredClone(values));
        },
      },
    },
    permissions: { contains, request, remove },
    runtime: { getManifest: () => ({ optional_permissions: ['history'] }) },
    scripting: {
      async getRegisteredContentScripts({ ids }: { ids?: string[] } = {}) {
        return [...scripts.values()].filter((s) => !ids || ids.includes(s.id));
      },
      async registerContentScripts(entries: Script[]) {
        if (entries.some((s) => failing.has(s.id) || scripts.has(s.id))) throw Error('登録失敗');
        for (const script of entries) scripts.set(script.id, script);
      },
      async unregisterContentScripts({ ids }: { ids: string[] }) {
        for (const id of ids) scripts.delete(id);
      },
      async executeScript({ target }: { target: { tabId: number } }) {
        injected.push(target.tabId);
      },
    },
    tabs: {
      query: async () => [{ id: 1 }, { id: 2, incognito: true }],
      sendMessage: async () => {},
    },
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'chrome', original);
    else Reflect.deleteProperty(globalThis, 'chrome');
    assert.equal(fetch.mock.callCount(), 0);
  });
  Object.defineProperty(globalThis, 'chrome', { configurable: true, value: api });
  return {
    storage,
    scripts,
    denied,
    failing,
    injected,
    request,
    remove,
    api: api as unknown as typeof chrome,
  };
}

test('初回のSNS選択を新規インストール時だけ案内し、未選択なら権限を要求しない', async (t) => {
  const { storage, request } = fixture(t);
  await offerSocialStart('update');
  await offerSocialStart('chrome_update');
  assert.equal(storage[socialStartKey], undefined);
  await offerSocialStart('install');
  assert.equal(storage[socialStartKey], true);
  await enableInitialSites([]);
  assert.equal(request.mock.callCount(), 0);
  assert.equal(storage[key], undefined);
});

test('初回にアイコンだけを許可してもサイトのアクセス権や登録は追加しない', async (t) => {
  const { scripts, request, storage } = fixture(t);
  await enableInitialSites([], { siteIcons: true });
  assert.equal(request.mock.callCount(), 1);
  assert.deepEqual(request.mock.calls[0].arguments, [{ permissions: ['favicon'] }]);
  assert.equal(scripts.size, 0);
  assert.equal(storage[key], undefined);
});

test('履歴は未許可でも選択でき、初回に選んだ権限だけをまとめて求める', async (t) => {
  const { api, request, storage, scripts, denied, failing, remove } = fixture(t);
  assert.equal(offersHistory(api), true);
  assert.equal(api.history, undefined);
  denied.add('history');
  await assert.rejects(enableInitialSites(['youtube'], { siteIcons: true, history: true }));
  assert.deepEqual(request.mock.calls[0].arguments, [
    { permissions: ['favicon', 'history'], origins: [youtube.origin + '/*'] },
  ]);
  assert.equal(scripts.size, 0);
  assert.equal(storage[historyKey], undefined);
  denied.clear();
  failing.add(youtubeId);
  await assert.rejects(enableInitialSites(['youtube'], { history: true }));
  assert.deepEqual(remove.mock.calls[0].arguments, [{ permissions: ['history'] }]);
});

test('クイック検索では履歴とタブを個別に許可・撤回し、設定の保存失敗時は権限も解除する', async (t) => {
  const { api, storage, denied, remove } = fixture(t);
  denied.add('history');
  assert.ok(await setSearchPermission(api, 'history', true));
  assert.equal(storage[historyKey], undefined);
  denied.clear();
  assert.equal(await setSearchPermission(api, 'history', true), '');
  assert.equal(storage[historyKey], true);
  await setSearchPermission(api, 'tabs', true);
  assert.equal(await setSearchPermission(api, 'history', false), '');
  assert.equal(storage[historyKey], false);
  assert.equal(storage[openTabsKey], true);
  assert.deepEqual(remove.mock.calls[0].arguments, [{ permissions: ['history'] }]);
  denied.clear();
  t.mock.method(api.storage.local, 'set', async () => {
    throw Error('保存失敗');
  });
  await assert.rejects(setSearchPermission(api, 'history', true), /保存失敗/);
  assert.equal(remove.mock.callCount(), 2);
  assert.equal(storage[historyKey], false);
});

test('初回のアイコンとSNSの許可は一度に求め、拒否後はアイコンを外して再試行できる', async (t) => {
  const { scripts, request, storage, denied } = fixture(t);
  denied.add('favicon');
  await assert.rejects(enableInitialSites(['youtube'], { siteIcons: true }));
  assert.deepEqual(request.mock.calls[0].arguments, [
    { permissions: ['favicon'], origins: [youtube.origin + '/*'] },
  ]);
  assert.equal(scripts.size, 0);
  assert.equal(storage[key], undefined);
  await enableInitialSites(['youtube']);
  assert.equal(request.mock.callCount(), 2);
  assert.deepEqual(request.mock.calls[1].arguments, [{ origins: [youtube.origin + '/*'] }]);
  assert.deepEqual([...scripts.keys()], [youtubeId]);
});

test('選んだSNSだけの許可をまとめて求め、次の起動時も同じ連携を復元する', async (t) => {
  const { scripts, request, storage } = fixture(t);
  await enableInitialSites(['youtube', 'pixiv', 'youtube']);
  assert.equal(request.mock.callCount(), 1);
  assert.deepEqual(request.mock.calls[0].arguments, [
    { origins: [youtube.origin + '/*', pixiv.origin + '/*'] },
  ]);
  assert.deepEqual(new Set(storage[key] as unknown[]), new Set([youtube, pixiv]));
  assert.deepEqual(new Set(scripts.keys()), new Set([youtubeId, pixivId]));
  scripts.clear();
  await restoreSocialSites();
  assert.deepEqual(new Set(scripts.keys()), new Set([youtubeId, pixivId]));
  assert.equal(request.mock.callCount(), 1);
});

test('手動専用サイトや許可拒否・登録失敗で一部だけが有効にならない', async (t) => {
  const { scripts, storage, request, failing, denied } = fixture(t);
  await assert.rejects(enableInitialSites(['pixiv', 'instagram']));
  assert.equal(request.mock.callCount(), 0);
  denied.add(youtube.origin + '/*');
  await assert.rejects(enableInitialSites(['pixiv', 'youtube']));
  assert.equal(scripts.size, 0);
  denied.clear();
  failing.add(youtubeId);
  await assert.rejects(enableInitialSites(['pixiv', 'youtube']));
  assert.equal(storage[key], undefined);
  assert.equal(scripts.size, 0);
});

test('連携を更新後に権限の再要求なしで復元し、明示的なオフを維持する', async (t) => {
  const { scripts, storage, request, injected } = fixture(t);
  await setSocialSite(pixiv.origin, true);
  assert.deepEqual(storage[key], [pixiv]);
  assert.ok(scripts.has(pixivId));
  const requests = request.mock.callCount();
  scripts.clear();
  injected.length = 0;
  await restoreSocialSites(true);
  assert.deepEqual(scripts.get(pixivId)?.matches, [pixiv.origin + '/*']);
  assert.deepEqual(scripts.get(pixivId)?.js, ['content.js']);
  assert.deepEqual(injected, [1], 'シークレットタブは除外する');
  await setSocialSite(pixiv.origin, false);
  await restoreSocialSites();
  assert.deepEqual(storage[key], []);
  assert.equal(scripts.size, 0);
  assert.equal(request.mock.callCount(), requests);
});

test('初回だけ旧版の有効な登録を引き継ぎ、保存済みの空一覧を尊重する', async (t) => {
  const { scripts, storage, denied } = fixture(t);
  const old = { id: pixivId, matches: [pixiv.origin + '/*'], js: ['content.js'] };
  scripts.set(pixivId, old);
  scripts.set(youtubeId, { ...old, id: youtubeId, matches: [youtube.origin + '/*'] });
  denied.add(youtube.origin + '/*');
  await restoreSocialSites();
  assert.deepEqual(storage[key], [pixiv]);
  storage[key] = [];
  scripts.set(pixivId, old);
  await restoreSocialSites();
  assert.deepEqual(storage[key], []);
  assert.equal(scripts.has(pixivId), false);
});

test('登録が消えた後に権限を取り消すと、再許可しても連携は復活しない', async (t) => {
  const { storage, scripts, denied, request } = fixture(t);
  storage[key] = [pixiv];
  denied.add(pixiv.origin + '/*');
  await dropRevokedSocialSites();
  denied.clear();
  await restoreSocialSites();
  assert.deepEqual(storage[key], []);
  assert.equal(scripts.size, 0);
  assert.equal(request.mock.callCount(), 0);
});

test('独自サーバーの種別を維持し、手動専用サイトや不正な保存値を除外する', async (t) => {
  const { storage, scripts, request } = fixture(t);
  storage[key] = [
    { origin: 'https://mine.example', network: 'misskey' },
    { origin: 'https://other.example', network: 'mastodon' },
    { origin: socialOrigins.instagram, network: 'instagram' },
    { origin: socialOrigins.youtube, network: 'pixiv' },
    { origin: 'http://plain.example', network: 'mastodon' },
    { origin: 'https://invalid.example/path', network: 'misskey' },
    { origin: 'broken', network: 'misskey' },
    null,
  ];
  await restoreSocialSites();
  assert.deepEqual([...scripts.keys()].sort(), [
    'truefav-social-instance-mine.example',
    'truefav-social-mastodon-other.example',
  ]);
  assert.equal(request.mock.callCount(), 0);
});

test('一件の復元に失敗しても他サイトを登録し、次回に再試行する', async (t) => {
  const { storage, scripts, failing } = fixture(t);
  storage[key] = [pixiv, youtube];
  failing.add(pixivId);
  await restoreSocialSites();
  assert.deepEqual([...scripts.keys()], [youtubeId]);
  failing.clear();
  await restoreSocialSites();
  assert.deepEqual([...scripts.keys()].sort(), [pixivId, youtubeId]);
});

test('設定画面と更新処理が重なっても、別サイトを消さず最後のオフを反映する', async (t) => {
  const { storage, scripts } = fixture(t);
  await Promise.all([setSocialSite(pixiv.origin, true), setSocialSite(youtube.origin, true)]);
  assert.equal(scripts.size, 2);
  scripts.clear();
  await Promise.all([restoreSocialSites(true), setSocialSite(pixiv.origin, false), restoreSocialSites()]);
  assert.deepEqual(storage[key], [youtube]);
  assert.deepEqual([...scripts.keys()], [youtubeId]);
  assert.equal(await enabledNetwork(youtube.origin), 'youtube');
});

test('オフのまま残った古い登録や、取り消し直後の再許可からは保存しない', async (t) => {
  const { storage, scripts } = fixture(t);
  await setSocialSite(pixiv.origin, true);
  storage[key] = [];
  assert.equal(await enabledNetwork(pixiv.origin), undefined);
  storage[key] = [pixiv];
  await dropRevokedSocialSites({ origins: [pixiv.origin + '/*'] });
  await restoreSocialSites();
  assert.deepEqual(storage[key], []);
  assert.equal(scripts.size, 0);
});
