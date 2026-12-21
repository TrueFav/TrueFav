import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizePagePanelHide,
  pagePanelAutoKey,
  pagePanelClosedKey,
  pagePanelKey,
  panelSender,
  registerPagePanel,
} from '../src/lib/page-panel';
import { pagePanelAutoEnabled, setPagePanelAuto, watchPagePanelAuto } from '../src/lib/page-panel-auto';

const runtimeId = 'test-extension';
const url = 'chrome-extension://' + runtimeId + '/page-panel.html';
const tab = { active: true, id: 73, incognito: false } as chrome.tabs.Tab;
const topFrame = {
  id: runtimeId,
  documentLifecycle: 'active' as const,
  tab,
  frameId: 0,
  url: 'https://cafe.example/',
};
const frame = { ...topFrame, url, frameId: 5, documentId: 'frame-id' };

function fixture() {
  const settings: Record<string, unknown> = { [pagePanelKey]: true };
  let grant = false;
  let request = 0;
  let failed = false;
  let receive!: (
    message: unknown,
    sender: chrome.runtime.MessageSender,
    reply: (result: unknown) => void,
  ) => boolean;
  let startup!: () => void;
  let removed!: (permissions: chrome.permissions.Permissions) => void;
  const entries = new Map<string, chrome.scripting.RegisteredContentScript>();
  entries.set('truefav-social-sample', {
    id: 'truefav-social-sample',
    js: ['content.js'],
    matches: ['https://social.example/*'],
  });
  let activate!: (event: { tabId: number }) => void;
  let remove!: (id: number) => void;
  const resumed: number[] = [];
  const api = {
    tabs: {
      onActivated: {
        addListener: (fn: typeof activate) => {
          activate = fn;
        },
      },
      onRemoved: {
        addListener: (fn: typeof remove) => {
          remove = fn;
        },
      },
      sendMessage: async (tabId: number, message: string, target: object) => {
        assert.equal(message, 'truefav:page-panel:resume');
        assert.deepEqual(target, { frameId: 0 });
        resumed.push(tabId);
      },
    },
    runtime: {
      id: runtimeId,
      getURL: (name: string) => 'chrome-extension://' + runtimeId + '/' + name,
      onMessage: {
        addListener: (handler: typeof receive) => {
          receive = handler;
        },
      },
      onStartup: {
        addListener: (handler: () => void) => {
          startup = handler;
        },
      },
      onInstalled: { addListener: () => {} },
    },
    scripting: {
      getRegisteredContentScripts: async ({ ids }: { ids: string[] }) =>
        ids.map((id) => entries.get(id)).filter(Boolean),
      registerContentScripts: async ([entry]: chrome.scripting.RegisteredContentScript[]) => {
        if (failed) throw Error('Registration failed');
        entries.set(entry.id, entry);
      },
      unregisterContentScripts: async ({ ids }: { ids: string[] }) => ids.forEach((id) => entries.delete(id)),
    },
    permissions: {
      request: async (input: chrome.permissions.Permissions) => {
        request++;
        assert.deepEqual(input, { origins: ['https://*/*', 'http://*/*'] });
        return grant;
      },
      contains: async () => grant,
      onRemoved: {
        addListener: (handler: typeof removed) => {
          removed = handler;
        },
      },
    },
    storage: {
      onChanged: { addListener() {} },
      local: {
        get: async () => ({ ...settings }),
        set: async (update: object) => {
          Object.assign(settings, update);
        },
      },
    },
  } as unknown as typeof chrome;
  registerPagePanel(api);
  watchPagePanelAuto(api);
  function send(message: unknown, from: chrome.runtime.MessageSender) {
    return new Promise<unknown>((resolve) => {
      if (!receive(message, from, resolve)) resolve(undefined);
    });
  }
  return {
    api,
    settings,
    entries,
    send,
    activate,
    remove,
    resumed,
    grant: (on: boolean) => {
      grant = on;
    },
    count: () => request,
    fail: () => {
      failed = true;
    },
    startup: () => startup(),
    revoke: () => {
      grant = false;
      removed({ origins: ['https://*/*'] });
    },
  };
}

test('ページ内サイドバーは同一タブの正規フレームにだけ一度だけ接続する', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture();
  const request = 'truefav:page-panel:request';
  const type = 'truefav:page-panel:claim';
  assert.equal(await f.send(request, frame), undefined);
  const ticket = await f.send(request, topFrame);
  assert.equal(typeof ticket, 'string');
  for (const patch of [
    { id: 'other' },
    { documentLifecycle: 'prerender' as const },
    { documentId: undefined },
    { frameId: 0 },
    { url: url + '#bad' },
    { url: topFrame.url },
    { tab: { ...tab, active: false } },
    { tab: { ...tab, incognito: true } },
  ]) {
    const invalid = { ...frame, ...patch };
    assert.equal(panelSender(f.api, invalid), false);
    assert.notEqual(await f.send({ type, ticket }, invalid), true);
  }
  assert.notEqual(await f.send({ type, ticket }, { ...frame, tab: { ...tab, id: 72 } }), true);
  assert.notEqual(await f.send({ type, ticket: 'wrong' }, frame), true);
  assert.equal(await f.send({ type, ticket }, frame), true);
  assert.equal(await f.send({ type, ticket }, frame), false);
  const expired = await f.send(request, topFrame);
  t.mock.timers.tick(11000);
  assert.equal(await f.send({ type, ticket: expired }, frame), false);
  f.settings[pagePanelKey] = false;
  assert.equal(await f.send(request, topFrame), false);
});

test('全タブを閉じている間は再読み込みしても表示を再開せず、権限と自動表示の選択を保つ', async () => {
  const f = fixture();
  f.grant(true);
  await setPagePanelAuto(f.api, true);
  f.settings[pagePanelClosedKey] = true;
  f.startup();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.settings[pagePanelClosedKey], true);
  assert.equal(await pagePanelAutoEnabled(f.api), true);
  assert.equal(await f.send('truefav:page-panel:request', topFrame), 'closed');
  assert.equal(f.count(), 1);
  await setPagePanelAuto(f.api, false);
  await setPagePanelAuto(f.api, true);
  assert.equal(f.settings[pagePanelClosedKey], false);
});

test('自動非表示は初期オフ。秒数は1〜300の整数だけを使う', () => {
  for (const value of [undefined, null, false, true, '1', 0, -1, 1.5, 301, NaN, Infinity]) {
    assert.equal(normalizePagePanelHide(value), 0);
  }
  for (const n of [1, 5, 300]) assert.equal(normalizePagePanelHide(n), n);
});

test('非アクティブなタブには一覧を渡さず、復帰時に一度だけ再表示を促す', async () => {
  const f = fixture();
  const hidden = { ...topFrame, tab: { ...tab, active: false } };
  for (const cmd of ['truefav:page-panel:paused', 'truefav:page-panel:request']) {
    assert.equal(await f.send(cmd, hidden), 'suspend');
  }
  f.activate({ tabId: 42 });
  assert.deepEqual(f.resumed, []);
  f.activate({ tabId: 73 });
  f.activate({ tabId: 73 });
  assert.deepEqual(f.resumed, [73]);
  assert.equal(await f.send('truefav:page-panel:paused', topFrame), 'resume');
  await f.send('truefav:page-panel:paused', hidden);
  f.remove(73);
  f.activate({ tabId: 73 });
  assert.deepEqual(f.resumed, [73]);
});

test('全サイトの許可だけでは常時表示しない。許可を拒否・撤回してもSNSの登録は維持する', async () => {
  const f = fixture();
  assert.equal(await setPagePanelAuto(f.api, true), false);
  assert.equal(f.entries.size, 1);
  f.grant(true);
  f.startup();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(await pagePanelAutoEnabled(f.api), false);
  assert.equal(f.entries.size, 1);
  assert.equal(await setPagePanelAuto(f.api, true), true);
  assert.equal(await pagePanelAutoEnabled(f.api), true);
  const entry = f.entries.get('truefav-page-rail');
  assert.deepEqual(entry?.js, ['page-rail.js']);
  assert.equal(entry?.world, 'ISOLATED');
  assert.equal(entry?.allFrames, false);
  f.revoke();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.settings[pagePanelAutoKey], false);
  assert.equal(f.count(), 2);
  assert.deepEqual([...f.entries.keys()], ['truefav-social-sample']);
});

test('常時表示の復元、登録失敗、オフ時の後始末はいずれも専用スクリプトに限定する', async () => {
  const f = fixture();
  f.grant(true);
  f.settings[pagePanelAutoKey] = true;
  f.startup();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(await pagePanelAutoEnabled(f.api), true);
  assert.equal(f.count(), 0);
  assert.equal(await setPagePanelAuto(f.api, false), true);
  assert.equal(await pagePanelAutoEnabled(f.api), false);
  f.fail();
  await assert.rejects(setPagePanelAuto(f.api, true));
  assert.equal(f.settings[pagePanelAutoKey], false);
  assert.deepEqual([...f.entries.keys()], ['truefav-social-sample']);
});
