import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { extractArticle } from '../src/lib/article';
import { unpack } from '../src/lib/article-search';
import { readPageMetadata } from '../src/lib/bookmark';
import { readPageImage } from '../src/lib/page-image';
import {
  commitReview,
  getSettings,
  listPending,
  listPosts,
  readArticleForSync,
  removePosts,
  saveBookmark,
  updateSettings,
} from '../src/lib/repository';
import type { Bookmark, Reviewable } from '../src/lib/types';
import { attached } from './image-fixture';

test('拡張は記事の画像候補だけを確認に回し、選択済みの表紙や画像なしの指定を守る', async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  const settings = await getSettings();
  const base = 'https://news.example.org/story/';
  const image = 'https://cdn.example.org/cover.jpg';
  const article = { text: '散歩道の途中にある本屋。'.repeat(100), truncated: false };
  const metadata = { url: base, title: '散歩道', text: '本屋の紹介' };
  let candidate: string | undefined = image;
  let documentId = 'page';
  let blocked = false;
  let popups = 0;
  const calls: unknown[] = [];
  const listeners = new Set<Function>();
  const empty = { addListener() {} };
  let save!: (command: string, tab: { id: number; url: string }) => void;
  let menu!: (
    info: {
      menuItemId: string;
      pageUrl: string;
      selectionText?: string;
      frameId?: number;
      editable?: boolean;
    },
    tab: { id: number; url: string; title?: string },
  ) => void;
  let finish!: (value: string) => void;
  const browser = {
    runtime: {
      id: 'truefav',
      getURL: (path: string) => 'chrome-extension://truefav/' + path,
      onInstalled: empty,
      onMessage: {
        addListener: (fn: Function) => listeners.add(fn),
        removeListener: (fn: Function) => listeners.delete(fn),
      },
    },
    tabs: { onUpdated: empty, onRemoved: empty },
    commands: { onCommand: { addListener: (fn: typeof save) => (save = fn) } },
    contextMenus: { onClicked: { addListener: (fn: typeof menu) => (menu = fn) } },
    action: { onClicked: empty, setBadgeText: async ({ text }: { text: string }) => finish(text) },
    windows: {
      async create({ url }: { url: string }) {
        popups++;
        if (blocked) throw new Error('確認画面を開けない');
        finish(url);
      },
    },
    scripting: {
      async executeScript({ func, args }: { func: unknown; args?: unknown[] }) {
        calls.push(func);
        if (func === readPageMetadata) return [{ documentId: 'page', result: { ...metadata } }];
        if (func === extractArticle)
          return [{ documentId: 'page', result: { ...article, url: metadata.url } }];
        assert.equal(func, readPageImage);
        assert.deepEqual(args, [null, metadata.url]);
        return [{ documentId, result: candidate }];
      },
    },
  };
  Object.defineProperty(globalThis, 'chrome', { configurable: true, value: browser });
  t.after(async () => {
    if (previous) Object.defineProperty(globalThis, 'chrome', previous);
    else Reflect.deleteProperty(globalThis, 'chrome');
    await updateSettings(settings);
    await removePosts((await listPosts()).filter((post) => post.url.startsWith(base)).map((post) => post.id));
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const worker = '../src/background.ts?page-image';
  await import(worker);
  await updateSettings({ confirmBeforeSave: false, indexArticles: true });
  function capture(path: string) {
    metadata.url = base + path;
    return new Promise<string>((resolve) => {
      finish = resolve;
      save('save-bookmark', { id: 42, url: metadata.url });
    });
  }
  async function saved() {
    const page = (await listPosts()).find((p) => p.url === metadata.url);
    assert.ok(page?.kind === 'bookmark');
    assert.ok(!('review' in page));
    return page;
  }

  async function review(path: string) {
    calls.length = 0;
    const popup = await capture(path);
    assert.equal(popup.split('#')[0], browser.runtime.getURL('review.html'));
    assert.doesNotMatch(popup, /example|cover|散歩/);
    let draft: Reviewable<Bookmark> | undefined;
    for (const fn of listeners)
      fn(
        { type: 'GET_MANUAL_DRAFT', token: new URL(popup).hash },
        { id: browser.runtime.id, url: popup },
        (value: Reviewable<Bookmark>) => (draft = value),
      );
    assert.equal(listeners.size, 1);
    assert.ok(draft?.review);
    assert.equal(draft.review.pageImageCandidate, candidate);
    assert.equal(draft.pageImage, undefined);
    const id = draft.id;
    assert.ok(!(await listPosts()).some((p) => p.id === id));
    assert.ok(!(await listPending()).some((p) => p.id === id));
    assert.equal(await readArticleForSync(id), undefined);
    return draft;
  }

  const draft = await review('review');
  assert.deepEqual(calls, [readPageMetadata, extractArticle, readPageImage]);
  assert.deepEqual(draft.review?.article, article);
  await commitReview({ ...draft, pageImage: '' }, {}, draft.review?.article);
  const body = await readArticleForSync(draft.id);
  assert.ok(body);
  assert.equal(await unpack(body.body), article.text);
  assert.equal(await capture('review'), '✓');
  assert.equal((await saved()).pageImage, '');

  await updateSettings({ indexArticles: false });
  const chosen = await review('chosen');
  assert.deepEqual(calls, [readPageMetadata, readPageImage]);
  assert.equal(chosen.review?.article, undefined);
  await commitReview({ ...chosen, pageImage: chosen.review?.pageImageCandidate }, {});
  candidate = 'https://cdn.example.org/changed.jpg';
  assert.equal(await capture('chosen'), '✓');
  assert.equal((await saved()).pageImage, image);
  await updateSettings({ indexArticles: true });

  await saveBookmark({ ...metadata, url: base + 'manual', attachments: attached() });
  assert.equal(await capture('manual'), '✓');
  assert.deepEqual((await saved()).attachments, attached());
  assert.equal((await saved()).pageImage, undefined);

  candidate = undefined;
  assert.equal(await capture('none'), '✓');
  assert.equal((await saved()).pageImage, undefined);
  candidate = image + '?token=private';
  assert.equal(await capture('private'), '✓');
  assert.equal((await saved()).pageImage, undefined);
  candidate = image;
  documentId = 'reloaded';
  assert.equal(await capture('other-document'), '✓');
  assert.equal((await saved()).pageImage, undefined);
  assert.equal(popups, 2);

  documentId = 'page';
  blocked = true;
  assert.equal(await capture('blocked'), '✓');
  assert.equal(popups, 3);
  assert.equal(listeners.size, 1);
  const fallback = await saved();
  assert.equal(fallback.pageImage, undefined);
  assert.ok(await readArticleForSync(fallback.id));

  // 保存前の確認を選んだ場合は、画面が開けなくても勝手に即時保存しない。
  await updateSettings({ confirmBeforeSave: true });
  for (const value of [image, undefined]) {
    candidate = value;
    assert.equal(await capture(value ? 'blocked-review' : 'blocked-plain'), '!');
    assert.ok(!(await listPosts()).some((p) => p.url === metadata.url));
    assert.ok(!(await listPending()).some((p) => p.url === metadata.url));
  }
  assert.equal(popups, 5);

  // 確認を省いた「あとで見る」も、既存のページ保存と同じ本文・画像処理を通す。
  await updateSettings({ confirmBeforeSave: false });
  candidate = undefined;
  blocked = false;
  async function later(path: string) {
    metadata.url = base + path;
    const badge = await new Promise<string>((resolve) => {
      finish = resolve;
      menu({ menuItemId: 'save-for-later', pageUrl: metadata.url }, { id: 42, url: metadata.url });
    });
    assert.equal(badge, '✓');
    assert.equal((await saved()).daily?.later, true);
  }
  await later('new-later');
  await later('chosen');
  assert.equal((await saved()).pageImage, image);
  assert.equal(popups, 5);

  // 選択文だけの引用では記事・画像を取りに行かない。即時保存の設定でも確認を通す。
  calls.length = 0;
  metadata.url = base + 'quoted';
  function quote(frameId = 0, editable = false, pageUrl = metadata.url, selectionText = '木陰の公園') {
    return new Promise<string>((resolve) => {
      finish = resolve;
      menu(
        { menuItemId: 'save-quote', pageUrl, frameId, editable, selectionText },
        { id: 42, url: metadata.url, title: metadata.title },
      );
    });
  }
  assert.equal(await quote(1), '!');
  assert.equal(await quote(0, true), '!');
  assert.equal(await quote(0, false, base + 'moved'), '!');
  assert.equal(await quote(0, false, metadata.url, ' '), '!');
  const popup = await quote();
  assert.doesNotMatch(popup, /example|木陰/);
  let quoted: Reviewable<Bookmark> | undefined;
  for (const fn of listeners)
    fn(
      { type: 'GET_MANUAL_DRAFT', token: new URL(popup).hash },
      { id: browser.runtime.id, url: popup },
      (value: Reviewable<Bookmark>) => (quoted = value),
    );
  assert.ok(quoted?.review?.quote);
  assert.equal(quoted.text, '');
  assert.equal(quoted.memo, '> 木陰の公園\n\n— 散歩道 <' + metadata.url + '>');
  assert.ok(!(await listPosts()).some((item) => item.id === quoted!.id));
  assert.deepEqual(calls, []);
  await commitReview(quoted, {});
  assert.equal((await saved()).memo, quoted.memo);
  assert.equal(await readArticleForSync(quoted.id), undefined);
});
