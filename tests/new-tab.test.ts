import assert from 'node:assert/strict';
import test from 'node:test';
import { companionId, fromNewTab } from '../src/lib/new-tab';
import { linkPins, linkPinsKey, newTabKey, newTabUnifiedKey } from '../src/lib/side-panel';
import { showNewTabPins, pinnedNoteId, newTabPins } from '../src/lib/new-tab-pins';
test('旧固定リンクの表示を廃止し、統合ピンを許可するまでカードを一件も渡さない', async () => {
  const settings = { [linkPinsKey]: ['a', 'c', 'b'], [newTabKey]: true };
  assert.deepEqual(showNewTabPins({}), false);
  assert.deepEqual(showNewTabPins({ ...settings, [newTabKey]: false, [newTabUnifiedKey]: true }), false);
  assert.deepEqual(showNewTabPins(settings), false);
  assert.deepEqual(showNewTabPins({ ...settings, [newTabUnifiedKey]: true }), true);
  const api = { storage: { local: { get: async () => settings } } } as unknown as typeof chrome;
  assert.deepEqual(await newTabPins(api, true), { enabled: false, links: [] });
  assert.equal(await pinnedNoteId(api, '0'.repeat(64)), undefined);
});
test('新しいタブの連携は専用拡張の有効なトップページだけ', () => {
  const sender = {
    id: companionId,
    url: 'chrome-extension://' + companionId + '/new-tab.html',
    frameId: 0,
    tab: { id: 10, incognito: false },
    documentLifecycle: 'active',
  } as chrome.runtime.MessageSender;
  assert.ok(fromNewTab(sender));
  for (const change of [
    { id: undefined },
    { id: 'x' },
    { url: 'https://truefav.github.io/' },
    { url: sender.url + '?id=1' },
    { frameId: 1 },
    { tab: undefined },
    { tab: { id: 5, incognito: true } },
    { documentLifecycle: 'prerender' },
  ])
    assert.equal(fromNewTab({ ...sender, ...change } as chrome.runtime.MessageSender), false);
});
test('リンク固定の設定を検証し、先頭から重複のない50個の識別子だけを使う', () => {
  assert.deepEqual(linkPins(null), []);
  assert.deepEqual(linkPins([0, '', null, '2', '2', '5', {}, '8']), ['2', '5', '8']);
  assert.equal(linkPins(Array.from({ length: 100 }, (_, i) => String(i))).length, 50);
});
