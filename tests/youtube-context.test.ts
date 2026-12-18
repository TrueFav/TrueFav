import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import {
  commitReview,
  getSettings,
  listPending,
  listPosts,
  markSynced,
  removePosts,
  saveBookmark,
  updateSettings,
} from '../src/lib/repository';
import type { Bookmark, ExtensionRequest, ExtensionResponse, Reviewable } from '../src/lib/types';

test('YouTubeの右クリックでは即時保存の設定でも候補を分けて確認し、ページを読み取らない', async (t) => {
  const before = await getSettings();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  const id = 'truefav';
  const base = 'chrome-extension://truefav/';
  const menuItemId = 'save-youtube-channel';
  const origin = 'https://www.youtube.com';
  const video = origin + '/watch?v=creator1234';
  const pageUrl = video + '&list=private';
  const empty = { addListener() {} };
  const listeners = new Set<Function>();
  const menus: chrome.contextMenus.CreateProperties[] = [];
  let install!: Function, click!: Function, finish!: (value: string) => void;
  const executeScript = t.mock.fn(async () => []);
  const mock = {
    runtime: {
      id,
      getURL: (path: string) => base + path,
      onInstalled: { addListener: (fn: Function) => (install = fn) },
      onMessage: {
        addListener: (fn: Function) => listeners.add(fn),
        removeListener: (fn: Function) => listeners.delete(fn),
      },
    },
    contextMenus: {
      onClicked: { addListener: (fn: Function) => (click = fn) },
      removeAll: async () => {},
      create: (menu: chrome.contextMenus.CreateProperties) => menus.push(menu),
    },
    tabs: { onUpdated: empty, onRemoved: empty },
    action: { onClicked: empty, setBadgeText: async ({ text }: { text: string }) => finish(text) },
    scripting: {
      executeScript,
      getRegisteredContentScripts: async () => [
        { id: 'truefav-social-www.youtube.com', matches: [origin + '/*'] },
      ],
    },
    permissions: { contains: async () => true },
    windows: { create: async ({ url }: { url: string }) => finish(url) },
  };
  Object.defineProperty(globalThis, 'chrome', { configurable: true, value: mock });
  t.after(async () => {
    if (previous) Object.defineProperty(globalThis, 'chrome', previous);
    else Reflect.deleteProperty(globalThis, 'chrome');
    await updateSettings(before);
  });

  // ほかの試験とは別にワーカーを読み込み、バッジを消すタイマーは終了時に破棄する。
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const worker = '../src/background.ts?youtube-context';
  await import(worker);
  install({ reason: 'install' });
  await updateSettings({ confirmBeforeSave: false });
  const menu = menus.find((entry) => entry.id === menuItemId);
  assert.deepEqual(menu?.contexts, ['link']);
  assert.deepEqual(menu?.documentUrlPatterns, [
    origin + '/watch?*',
    origin + '/shorts/*',
    origin + '/live/*',
  ]);
  assert.ok(menu?.targetUrlPatterns?.includes(origin + '/@*'));
  assert.ok(menu?.targetUrlPatterns?.includes(origin + '/channel/*'));

  const choose = (linkUrl: string, url = video) =>
    new Promise<string>((resolve) => {
      finish = resolve;
      click({ menuItemId, linkUrl, pageUrl, frameId: 0 }, { id: 1, url, title: '動画 - YouTube' });
    });
  const review = async (linkUrl: string) => {
    const popup = await choose(linkUrl);
    assert.equal(popup.split('#')[0], base + 'review.html');
    assert.doesNotMatch(popup, /youtube|private|creator|@/);
    let draft: Reviewable<Bookmark> | undefined;
    for (const fn of listeners)
      fn({ type: 'GET_MANUAL_DRAFT', token: new URL(popup).hash }, { id, url: popup }, (p: typeof draft) => {
        draft = p;
      });
    assert.ok(draft?.review);
    assert.equal(draft.url, video);
    assert.equal(draft.title, '動画');
    assert.equal(draft.review.youtubeChannel, linkUrl);
    assert.equal(listeners.size, 1);
    return draft;
  };

  const channel = origin + '/@creator';
  assert.equal(await choose(channel, origin + '/watch?v=another1234'), '!');
  assert.equal(await choose('https://example.org/@creator'), '!');
  const first = await review(channel);
  assert.equal(first.youtubeChannel, undefined);
  assert.ok(!(await listPosts()).some((p) => p.id === first.id));
  assert.ok(!(await listPending()).some((p) => p.id === first.id));

  await commitReview(first, { youtubeChannel: channel, authorOverride: '名前', memo: 'メモ' });
  t.after(() => removePosts([first.id]));
  const saved = (await listPosts()).find((p) => p.id === first.id);
  assert.ok(saved);
  await markSynced(saved.id, saved.updatedAt);

  // 別のチャンネルを選んでも、確認を中止すれば保存済みのカードは変わらない。
  const next = await review(origin + '/@commenter');
  assert.equal(next.youtubeChannel, channel);
  assert.equal(next.authorOverride, '名前');
  assert.equal(next.memo, 'メモ');
  assert.deepEqual(
    (await listPosts()).find((p) => p.id === first.id),
    saved,
  );
  assert.ok(!(await listPending()).some((p) => p.id === first.id));
  assert.equal(executeScript.mock.callCount(), 0);

  // 同じ動画の手動カードがある場合、ページからの高評価でも確認後だけそこに記録する。
  await updateSettings({ confirmBeforeSave: true });
  const short = origin + '/shorts/creator5678?si=manual';
  const manual = await saveBookmark(
    { url: short, title: '手入力', text: '', youtubeChannel: channel },
    'new',
  );
  t.after(() => removePosts([manual.id]));
  const sender = { id, frameId: 0, url: short, tab: { id: 1, url: short } };
  function send(message: ExtensionRequest) {
    return new Promise<ExtensionResponse>((resolve) => {
      for (const fn of listeners) if (fn(message, sender, resolve)) return;
      assert.fail('No handler for ' + message.type);
    });
  }
  const action = { type: 'SOCIAL_SAVE', action: 'like', postedAt: '2026-12-01' } as const;
  assert.equal((await send({ ...action, url: short })).ok, false);
  const result = await send({ ...action, url: origin + '/watch?v=creator5678' });
  assert.ok(result.ok);
  const draft = result.data as Reviewable<Bookmark>;
  assert.equal(draft.id, manual.id);
  assert.equal(draft.review?.base, manual.updatedAt);
  const confirm = { type: 'CONFIRM_CAPTURE', changes: {}, draft } as const;
  const invalid = { ...draft, review: { ...draft.review, base: null } };
  assert.equal((await send({ ...confirm, draft: invalid })).ok, false);
  assert.deepEqual(
    (await listPosts()).find((item) => item.id === manual.id),
    manual,
  );
  assert.equal((await send(confirm)).ok, true);
  const updated = (await listPosts()).find((item) => item.id === manual.id);
  assert.ok(updated?.kind === 'bookmark');
  assert.deepEqual(updated.social?.actions, ['like']);
  assert.equal(updated.youtubeChannel, channel);
  assert.equal(updated.title, '手入力');
  assert.equal((await send(confirm)).ok, false);
});
