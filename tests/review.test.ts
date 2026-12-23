import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { Window } from 'happy-dom';
import {
  commitReview,
  getCaptureActions,
  getSettings,
  listArticleIndexes,
  listPending,
  listPosts,
  markSynced,
  removePosts,
  revisitTarget,
  saveBookmark,
  savePost,
  setCaptureActions,
  setRevisitSite,
  updateMemo,
  updateSettings,
} from '../src/lib/repository';
import { fillSavedPublication } from '../src/integrations/revisit/post';
import { domainTag, isManualOnlyUrl } from '../src/lib/domain-tags';
import { readPageMetadata } from '../src/lib/bookmark';
import { extractArticle } from '../src/lib/article';
import { socialOrigins } from '../src/lib/social';
import type { Bookmark, CapturedPost, ExtensionResponse, Reviewable } from '../src/lib/types';

const item = async (id: string) => (await listPosts()).find((p) => p.id === id);
const pending = async (id: string) => (await listPending()).filter((p) => p.id === id);
const tweet: CapturedPost = {
  kind: 'post',
  id: '910000001100',
  url: 'https://x.com/sample/status/910000001100',
  text: '保存前の本文',
  author: { name: '投稿者', handle: 'sample' },
  source: 'like',
  postedAt: null,
  media: [],
  links: [],
};

test('review is read-only until the edited X snapshot and its sync entry are committed together', async () => {
  const draft = await savePost(tweet, true);
  assert.deepEqual(draft.review, { base: null, action: 'like' });
  assert.equal(await item(draft.id), undefined);
  assert.deepEqual(await pending(draft.id), []);
  await commitReview(draft, {
    authorOverride: '手入力',
    text: '修正後',
    memo: 'メモ',
    tags: [...draft.tags, '保存時'],
  });
  const saved = await item(draft.id);
  assert.ok(saved && !('review' in saved));
  assert.equal(saved.authorOverride, '手入力');
  assert.equal(saved.text, '修正後');
  assert.equal(saved.memo, 'メモ');
  assert.deepEqual(saved.tags, ['x.com', '保存時']);
  assert.deepEqual(await pending(draft.id), [saved]);
  await assert.rejects(commitReview(draft, {}), /変更/);
  await markSynced(saved.id, saved.updatedAt);
  const next = await savePost({ ...tweet, source: 'bookmark' }, true);
  assert.equal(next.text, '修正後');
  assert.equal(next.memo, saved.memo);
  assert.deepEqual(await item(saved.id), saved);
  assert.deepEqual(await pending(saved.id), []);
  await updateMemo(saved.id, '別画面の変更');
  await assert.rejects(commitReview(next, {}), /変更/);
  assert.equal((await item(saved.id))?.memo, '別画面の変更');
});

test('public post preview retains author, text, annotations and actions without a second fetch', async () => {
  const input = { url: 'https://bsky.app/profile/example.com/post/draft999', title: '', text: '公開本文' };
  const source = { network: 'bluesky' as const, author: { name: '表示名', handle: 'example.com' } };
  const draft = await saveBookmark(input, 'capture', undefined, 'like', source, true);
  assert.equal(draft.social?.author?.name, '表示名');
  assert.equal(await item(draft.id), undefined);
  await commitReview(draft, { memo: '最初のメモ' });
  const first = await item(draft.id);
  assert.ok(first);
  await markSynced(draft.id, first.updatedAt);
  const again = await saveBookmark(input, 'capture', undefined, 'bookmark', source, true);
  assert.deepEqual(again.social?.actions, ['like', 'bookmark']);
  assert.deepEqual(await pending(draft.id), []);
  assert.deepEqual(await item(draft.id), first);
  await commitReview(again, { text: '', authorOverride: '' });
  const updated = await item(draft.id);
  assert.ok(updated?.kind === 'bookmark' && updated.textEdited);
  assert.equal(updated.savedAt, first.savedAt);
  assert.equal(updated.memo, '最初のメモ');
  assert.equal(updated.text, '');
  assert.equal(updated.authorOverride, '');
  const stale = await saveBookmark(input, 'capture', undefined, 'like', source, true);
  await removePosts([draft.id]);
  await assert.rejects(commitReview(stale, {}), /変更/);
  assert.equal(await item(draft.id), undefined);
});

test('Manual-only services are excluded from article, generic metadata and revisit paths, including mobile and short URLs', async () => {
  assert.equal(isManualOnlyUrl('https://facebook.com.example.org/'), false);
  assert.equal(isManualOnlyUrl('https://example.org/?url=instagram.com'), false);
  assert.equal(isManualOnlyUrl('https://reddit.com.example.org/'), false);
  assert.equal(isManualOnlyUrl('https://example.org/?url=redd.it'), false);
  for (const host of [
    'www.reddit.com',
    'reddit.com',
    'old.reddit.com',
    'm.reddit.com',
    'redd.it',
    'm.facebook.com',
    'www.facebook.com',
    'fb.watch',
    'fb.me',
    'm.instagram.com',
    'instagr.am',
    'threads.net',
    'www.threads.com',
  ]) {
    const url = 'https://' + host + '/review123';
    const win = new Window({ url });
    try {
      const doc = win.document as unknown as Document;
      doc.head.innerHTML =
        '<title>取得しない</title><meta name="description" content="秘密"><meta property="article:published_time" content="2025-10-05">';
      doc.body.innerHTML = '<article><p>' + '取得しない文章'.repeat(100) + '</p></article>';
      assert.equal(isManualOnlyUrl(url), true);
      assert.deepEqual(readPageMetadata(doc), { url, title: '', text: '' });
      assert.equal(extractArticle(50000, doc), null);
      const saved = await saveBookmark({ url, title: '', text: '' }, 'capture', {
        text: '取得しない',
        truncated: false,
      });
      await setRevisitSite(new URL(url).origin, true);
      assert.equal(await revisitTarget(url), undefined);
      assert.ok(!(await listArticleIndexes()).has(saved.id));
      await fillSavedPublication([url], async () => assert.fail(), new AbortController().signal);
    } finally {
      await win.happyDOM.close();
    }
  }
  assert.equal(domainTag('https://mbasic.facebook.com/abc'), 'facebook.com');
});

test('extension worker routes manual-only links to a one-time review window, and checks source and action at confirmation', async (t) => {
  const before = await getSettings();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  const listeners = new Set<Function>();
  const empty = { addListener() {} };
  let menu!: Function, revisit!: Function, install!: Function;
  const injected: unknown[] = [];
  const removed: string[] = [];
  const id = 'truefav';
  const base = 'chrome-extension://truefav/';
  let resolveWindow!: (url: string) => void;
  let next = new Promise<string>((resolve) => {
    resolveWindow = resolve;
  });
  const host = socialOrigins.youtube;
  const script = (origin: string) => ({
    id: 'truefav-social-' + new URL(origin).hostname,
    matches: [origin + '/*'],
  });
  const mock = {
    permissions: { onRemoved: empty, contains: async () => true },
    scripting: {
      executeScript: (value: unknown) => {
        injected.push(value);
        return [];
      },
      getRegisteredContentScripts: async () => [
        script(host),
        script(socialOrigins.instagram),
        script(socialOrigins.threads),
        script(socialOrigins.reddit),
      ],
      unregisterContentScripts: async ({ ids }: { ids: string[] }) => removed.push(...ids),
    },
    runtime: {
      id,
      getURL: (s: string) => base + s,
      onInstalled: {
        addListener: (f: Function) => {
          install = f;
        },
      },
      onMessage: {
        addListener: (f: Function) => listeners.add(f),
        removeListener: (f: Function) => listeners.delete(f),
      },
    },
    contextMenus: {
      onClicked: {
        addListener: (f: Function) => {
          menu = f;
        },
      },
      removeAll: async () => {},
      create() {},
    },
    tabs: {
      onUpdated: {
        addListener: (f: Function) => {
          revisit = f;
        },
      },
      onRemoved: empty,
    },
    commands: { onCommand: empty },
    action: { onClicked: empty, setBadgeText: async () => {} },
    windows: { create: async ({ url }: { url: string }) => resolveWindow(url) },
  };
  Object.defineProperty(globalThis, 'chrome', { configurable: true, value: mock });
  t.after(async () => {
    if (previous) Object.defineProperty(globalThis, 'chrome', previous);
    else Reflect.deleteProperty(globalThis, 'chrome');
    await updateSettings(before);
  });
  await import('../src/background');
  install();
  await updateSettings({ confirmBeforeSave: false });
  assert.deepEqual(removed, [
    'truefav-social-www.instagram.com',
    'truefav-social-www.threads.com',
    'truefav-social-www.reddit.com',
  ]);
  const url = 'https://m.facebook.com/user/posts/4512';
  revisit(2, { status: 'complete' }, { url, status: 'complete' });
  menu(
    { menuItemId: 'save-manual-link', linkUrl: url },
    { id: 2, url: 'https://example.net', title: '取得しない' },
  );
  const popup = await next;
  assert.ok(!popup.includes('facebook'));
  let page: Reviewable<Bookmark> | undefined;
  for (const fn of listeners)
    fn(
      { type: 'GET_MANUAL_DRAFT', token: new URL(popup).hash },
      { id, url: popup },
      (p: Reviewable<Bookmark>) => {
        page = p;
      },
    );
  assert.equal(listeners.size, 1);
  assert.ok(page?.review);
  assert.equal(page.url, url);
  assert.equal(page.text, '');
  assert.equal(page.title, 'm.facebook.com');
  assert.equal(await item(page.id), undefined);
  assert.deepEqual(injected, []);
  const [receive] = listeners;
  const send = (url: string, message: unknown) =>
    new Promise<ExtensionResponse<Reviewable<Bookmark>>>((resolve, reject) => {
      if (!receive(message, { id, url, frameId: 0, tab: { id: 3, url, title: 'タイトル' } }, resolve))
        reject(new Error('rejected'));
    });
  const postUrl = 'https://www.reddit.com/r/demo/comments/abc777/';
  const postTab = {
    id: 9,
    url: postUrl + 'title/',
    title: 'タブからは保存しない - Reddit',
    status: 'complete',
  };
  await assert.rejects(send(postUrl, { type: 'SOCIAL_SAVE', url: postUrl, action: 'like' }), /rejected/);
  revisit(9, { status: 'complete' }, postTab);
  for (const [menuItemId, text] of [
    ['save-manual-link', ''],
    ['save-bookmark', ''],
    ['save-social-caption', '選択した文'],
  ]) {
    next = new Promise<string>((resolve) => {
      resolveWindow = resolve;
    });
    menu(
      {
        menuItemId,
        linkUrl: postTab.url,
        pageUrl: postTab.url,
        selectionText: text || '通常保存では無視する',
      },
      postTab,
    );
    const review = await next;
    let draft: Reviewable<Bookmark> | undefined;
    for (const fn of listeners)
      fn(
        { type: 'GET_MANUAL_DRAFT', token: new URL(review).hash },
        { id, url: review },
        (p: Reviewable<Bookmark>) => {
          draft = p;
        },
      );
    assert.ok(draft?.review);
    assert.equal(draft.title, 'www.reddit.com');
    assert.equal(draft.text, text);
    assert.equal(draft.postedAt, undefined);
    assert.equal(draft.social, undefined);
    assert.equal(draft.url, postUrl);
    assert.equal(await item(draft.id), undefined);
    if (text) {
      await commitReview(draft, { memo: 'メモ', authorOverride: 'u/garden' });
      assert.equal((await item(draft.id))?.memo, 'メモ');
      assert.equal((await item(draft.id))?.text, text);
    }
  }
  assert.deepEqual(injected, []);
  await updateSettings({ confirmBeforeSave: true, tagPromptEnabled: false });
  const video = host + '/watch?v=ytReview123';
  const result = await send(video, {
    type: 'SOCIAL_SAVE',
    url: video,
    action: 'like',
    postedAt: '2025-02-03',
  });
  assert.ok(result.ok && result.data.review);
  assert.equal(await item(result.data.id), undefined);
  const avatar = 'https://images.example/review.webp';
  const confirm = {
    type: 'CONFIRM_CAPTURE',
    draft: result.data,
    changes: { memo: '動画メモ', authorOverride: '履歴テスト用の投稿者', avatarOverride: avatar },
  };
  assert.equal((await send('https://x.com/', confirm)).ok, false);
  assert.equal((await send(video, confirm)).ok, true);
  assert.equal((await item(result.data.id))?.memo, '動画メモ');
  assert.equal((await item(result.data.id))?.avatarOverride, avatar);

  // 連携中のサイトでだけ履歴を取得でき、メモや本文は候補に含まれない。
  const history = { type: 'GET_AUTHORS', query: '履歴テスト用', excludeId: 'other' };
  assert.deepEqual(await send(video, history), {
    ok: true,
    data: [{ name: '履歴テスト用の投稿者', site: 'youtube.com', avatar }],
  });
  assert.deepEqual(await send(video, { ...history, excludeId: result.data.id }), { ok: true, data: [] });
  assert.deepEqual(await send(video, { ...history, offset: 1 }), { ok: true, data: [] });
  await assert.rejects(send(postUrl, history), /rejected/);

  // 有効中に開いたパネルからでも、連携解除後は候補を取得したりメモを変更したりできない。
  const tags = { type: 'GET_TAGS' };
  const change = { type: 'SAVE_ANNOTATIONS', id: result.data.id, changes: { memo: '動画の追記' } };
  const enabled = await getCaptureActions('youtube', host);
  t.after(async () => {
    await setCaptureActions('youtube', host, enabled);
  });
  assert.equal((await send(video, tags)).ok, true);
  assert.equal((await send(video, change)).ok, true);

  // 読み込み開始時には許可されていても、完了時に権限がなければ候補を返さない。
  const permission = t.mock.method(mock.permissions, 'contains', async () => false);
  permission.mock.mockImplementationOnce(async () => true);
  assert.equal((await send(video, tags)).ok, false);
  assert.equal(permission.mock.callCount(), 2);
  permission.mock.restore();

  await setCaptureActions('youtube', host, []);
  assert.equal((await send(video, tags)).ok, false);
  assert.equal((await send(video, history)).ok, false);
  assert.equal((await send(video, { ...change, changes: { memo: '無効な変更' } })).ok, false);
  assert.equal((await item(result.data.id))?.memo, '動画の追記');

  const old = await savePost({
    ...tweet,
    id: '910000001101',
    url: 'https://x.com/sample/status/910000001101',
  });
  t.after(() => removePosts([old.id]));
  await updateSettings({ captureEnabled: false });
  assert.equal((await send('https://x.com/', history)).ok, false);
  assert.equal((await send('https://x.com/', tags)).ok, false);
  assert.equal((await send('https://x.com/', { ...change, id: old.id })).ok, false);
  assert.equal((await item(old.id))?.memo, old.memo);
});
