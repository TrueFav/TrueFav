import assert from 'node:assert/strict';
import test from 'node:test';
import { registerSidebarAccess, sidebarAccessIds, sidebarAccessKey } from '../src/lib/sidebar-access';
import { companionId, storeId } from '../src/lib/launcher-protocol';

const partner = 'abcdefgphijklmno'.repeat(2);
const origin = 'chrome-extension://' + partner;
const worker = { id: partner, origin, url: origin + '/worker.js' };
const command = 'truefav.sidebar.open';
const selected = { id: 4, active: true, windowId: 7, incognito: false };

function fixture() {
  let receive!: (
    message: unknown,
    sender: chrome.runtime.MessageSender,
    reply: (ok: boolean) => void,
  ) => boolean;
  const state = {
    ids: [] as string[],
    current: { ...selected } as Partial<chrome.tabs.Tab>,
    reads: 0,
    queries: 0,
    opened: 0,
    fail: false,
  };
  const api = {
    runtime: { id: storeId, onMessageExternal: { addListener: (cb: typeof receive) => (receive = cb) } },
    storage: {
      local: {
        async get(key: string) {
          state.reads++;
          if (state.fail) throw Error('Unavailable');
          return { [key]: key === sidebarAccessKey ? state.ids : [] };
        },
      },
    },
    tabs: {
      async query(filter: chrome.tabs.QueryInfo) {
        state.queries++;
        assert.deepEqual(filter, { active: true, lastFocusedWindow: true });
        return [state.current];
      },
    },
  };
  registerSidebarAccess(api as unknown as typeof chrome, async (tab) => {
    assert.equal(tab.id, selected.id);
    state.opened++;
    return true;
  });
  function send(from: object = worker, message: unknown = command) {
    return new Promise<boolean | undefined>((resolve) => {
      if (!receive(message, from, resolve)) resolve(undefined);
    });
  }
  return { send, state };
}

test('許可リストは初期空。正規の拡張IDだけを重複なく扱い、自分と専用拡張を除外', () => {
  for (const raw of [undefined, null, partner, {}, '*']) assert.deepEqual(sidebarAccessIds(raw, storeId), []);
  assert.deepEqual(
    sidebarAccessIds(['*', 'a', 'z'.repeat(32), partner, storeId, companionId, 1, partner], storeId),
    [partner],
  );
});

test('許可前と解除後はタブを調べず、利用者指定の拡張だけが表示を依頼できる', async () => {
  const { send, state } = fixture();
  assert.equal(await send(), false);
  assert.equal(state.queries, 0);
  state.ids.push(partner);
  assert.equal(await send(), true);
  assert.equal(
    await send({ ...worker, frameId: 0, url: origin + '/popup.html', documentLifecycle: 'active' }),
    true,
  );
  state.ids = [];
  assert.equal(await send(), false);
  state.fail = true;
  assert.equal(await send(), false);
  assert.equal(state.queries, 2);
  assert.equal(state.opened, 2);
});

test('Web、ページ内の送信元、命令への付加情報や閲覧・保存の要求を受け付けない', async () => {
  const { send, state } = fixture();
  state.ids.push(partner);
  for (const patch of [
    { id: undefined },
    { url: undefined },
    { url: origin + '.example/test' },
    { origin: 'null' },
    { origin: 'https://truefav.github.io' },
    { url: 'https://truefav.github.io/' },
    { tab: selected },
    { frameId: 2 },
    { documentLifecycle: 'prerender' },
  ])
    assert.equal(await send({ ...worker, ...patch }), undefined);
  for (const message of [
    { type: 'truefav.new-tab.cards' },
    'truefav:page-panel:request',
    'truefav:side-panel:save',
    { type: command, tabId: 8 },
    { type: command, url: 'https://example.com' },
    null,
  ])
    assert.equal(await send(worker, message), undefined);
  assert.equal(state.reads, 0);
  assert.equal(state.queries, 0);
});

test('休止中・非選択・シークレットでは表示しない。同時の表示要求はまとめる', async () => {
  const { send, state } = fixture();
  state.ids.push(partner);
  for (const change of [{ active: false }, { incognito: true }, { discarded: true }, { windowId: -1 }]) {
    state.current = { ...selected, ...change };
    assert.equal(await send(), false);
  }
  state.current = selected;
  assert.deepEqual(await Promise.all([send(), send()]), [true, true]);
  assert.equal(state.opened, 1);
});
