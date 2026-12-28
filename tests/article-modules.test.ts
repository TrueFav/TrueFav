import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { articles } from '../src/integrations/articles';
import { articleCapture } from '../src/integrations/articles/capture';
import { createArticleSearch } from '../src/integrations/articles/search';
import { ARTICLE_LIMIT, extractArticle } from '../src/lib/article';
import { prepareArticle, unpack } from '../src/lib/article-search';
import { restoreBackup, writeBackup } from '../src/lib/backup';
import { createBookmark, readPageMetadata } from '../src/lib/bookmark';
import { filterPosts, type ArticleMatch } from '../src/lib/query';
import type { Query } from '../src/lib/types';
import {
  articleSnapshot,
  listArticleIndexes,
  listPosts,
  readArticleForSync,
  saveBookmark,
  setRevisitSite,
  updateSettings,
} from '../src/lib/repository';

const draft = { url: 'https://guide.example/walk', title: '散歩道', text: '本屋の紹介' };
const article = { text: '水車小屋のそばにある喫茶店。'.repeat(100), truncated: false };

// JSONLを別の端末に復元する手順を、メモリ上の試験用DBだけで再現する。
async function fresh() {
  assert.equal(indexedDB, memory);
  await new Promise<void>((resolve, reject) => {
    const request = memory.deleteDatabase('truefav');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

test('記事機能を外してもページの概要は取得でき、既存の本文は同期・バックアップ・復元・削除できる', async (t) => {
  await fresh();
  const original = { ...articles };
  const chrome = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  t.after(async () => {
    delete articles.capture;
    Object.assign(articles, original);
    if (chrome) Object.defineProperty(globalThis, 'chrome', chrome);
    else Reflect.deleteProperty(globalThis, 'chrome');
    await fresh();
  });

  // 保存完了のバッジだけを待ち、バッジを消すタイマーは試験の終了時に破棄する。
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const empty = { addListener() {} };
  let save!: (command: string, tab: { id: number; url: string }) => void;
  let finish!: (badge: string) => void;
  const capture = (url = draft.url) =>
    new Promise<string>((resolve) => {
      finish = resolve;
      save('save-bookmark', { id: 42, url });
    });
  const metadata = { ...draft };
  const calls: unknown[] = [];
  let documentId = 'page';
  const browser = {
    runtime: { onInstalled: empty, onMessage: empty },
    tabs: { onUpdated: empty, onRemoved: empty },
    commands: {
      onCommand: {
        addListener(listener: typeof save) {
          save = listener;
        },
      },
    },
    action: {
      onClicked: empty,
      async setBadgeText({ text }: { text: string }) {
        finish(text);
      },
    },
    scripting: {
      async executeScript({ func, args }: { func: unknown; args?: unknown[] }) {
        calls.push(func);
        if (func === readPageMetadata) return [{ documentId: 'page', result: metadata }];
        assert.equal(func, extractArticle);
        assert.deepEqual(args, [ARTICLE_LIMIT]);
        return [{ documentId, result: { url: draft.url, ...article } }];
      },
    },
  };
  Object.defineProperty(globalThis, 'chrome', { configurable: true, value: browser });

  // ほかの試験のリスナーと混ざらないよう、専用のワーカーを読み込む。
  const worker = '../src/background.ts?articles';
  await import(worker);
  articles.capture = articleCapture;
  // 即時保存で記事取得の有無を検証する。確認を伴う保存は別の試験で扱う。
  await updateSettings({ confirmBeforeSave: false });
  // クラウド文書の保存は、記事取得が有効でもタブ内でのスクリプト実行を必要としない。
  const fileUrl = 'https://docs.google.com/document/d/fixture/edit';
  assert.equal(await capture(fileUrl), '✓');
  assert.deepEqual(calls, []);
  const [file] = await listPosts();
  assert.equal(file.url, fileUrl);
  assert.equal(file.text, '');
  assert.equal(await readArticleForSync(file.id), undefined);
  await fresh();
  await updateSettings({ confirmBeforeSave: false });

  documentId = 'reloaded';
  assert.equal(await capture(), '✓');
  const [page] = await listPosts();
  assert.equal(page.text, draft.text);
  assert.equal(await readArticleForSync(page.id), undefined);

  documentId = 'page';
  assert.equal(await capture(), '✓');
  const before = await articleSnapshot();
  assert.ok(before.get(page.id)?.digest);

  delete articles.capture;
  delete articles.search;
  calls.length = 0;
  metadata.text = '改訂版の概要';
  assert.equal(await capture(), '✓');
  assert.deepEqual(calls, [readPageMetadata]);
  assert.deepEqual(await articleSnapshot(), before);
  const posts = await listPosts();
  const indexes = await listArticleIndexes();
  assert.deepEqual(filterPosts(posts, { text: '散歩道' }, undefined, indexes), posts);
  assert.deepEqual(filterPosts(posts, { text: '水車小屋' }, undefined, indexes), []);

  const chunks: Blob[] = [];
  const stats = await writeBackup(async (part) => {
    chunks.push(part);
  });
  assert.deepEqual(stats, { count: 1, articles: 1 });
  await fresh();
  const backup = new Blob(chunks);
  assert.deepEqual(await restoreBackup(backup), { imported: 1, restored: 1, skipped: 0 });
  const restored = await readArticleForSync(page.id);
  assert.ok(restored);
  assert.equal(await unpack(restored.body), article.text);
  assert.deepEqual(restored.index, indexes.get(page.id));

  await saveBookmark(draft, 'edit', null);
  assert.equal(await readArticleForSync(page.id), undefined);
  assert.equal((await articleSnapshot()).get(page.id)?.digest, null);
  assert.equal((await restoreBackup(backup))?.restored, 0);
  assert.equal((await listPosts()).length, 1);
});

test('再訪は同じURLでサイトを有効にした場合に限り権限を確認し、許可なしでは本文を読まない', async (t) => {
  await fresh();
  t.after(fresh);
  const chrome = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  t.after(() => {
    if (chrome) Object.defineProperty(globalThis, 'chrome', chrome);
    else Reflect.deleteProperty(globalThis, 'chrome');
  });

  const contains = t.mock.fn(async () => false);
  const executeScript = t.mock.fn();
  Object.defineProperty(globalThis, 'chrome', {
    configurable: true,
    value: { permissions: { contains }, scripting: { executeScript } },
  });
  await saveBookmark(draft, 'capture', article);
  const signal = new AbortController().signal;
  await articleCapture.revisit(42, draft.url, signal);
  await setRevisitSite(new URL(draft.url).origin, true);
  await articleCapture.revisit(42, draft.url + '?other', signal);
  assert.equal(contains.mock.callCount(), 0);
  await articleCapture.revisit(42, draft.url, signal);
  assert.deepEqual(contains.mock.calls[0].arguments, [{ origins: ['https://guide.example/*'] }]);
  assert.equal(executeScript.mock.callCount(), 0);
});

test('検索条件が変われば古い結果を破棄し、本文の読み込みに失敗しても基本検索を続ける', async () => {
  const page = await createBookmark(draft);
  const { index, body } = await prepareArticle(page.id, article);
  const library = {
    posts: [page],
    indexes: new Map([[page.id, index]]),
    bodyHits: new Map<string, ArticleMatch>(),
    searched: '',
  };
  let reads = 0;
  let errors = 0;
  let complete!: () => void;
  const waiting = createArticleSearch({
    library,
    cache: new WeakMap(),
    async read(ids) {
      assert.deepEqual(ids, [page.id]);
      reads++;
      if (reads === 1) {
        waiting({ text: '喫茶店' });
        return [body];
      }
      if (reads === 2) return [body];
      throw new Error('試験用の読み込み失敗');
    },
    renderGrid() {
      complete();
    },
    onError() {
      errors++;
    },
  });
  const search = (text: string) =>
    new Promise<void>((resolve) => {
      complete = resolve;
      assert.equal(waiting({ text }), true);
    });

  await search('水車小屋');
  assert.deepEqual(library.bodyHits.get(page.id)?.terms, new Set(['喫茶店']));
  assert.equal(waiting({ text: '喫茶店', sort: 'posted-desc' }), false);
  assert.equal(reads, 2);
  await search('本屋 -水車小屋');
  assert.equal(errors, 1);
  assert.equal(library.bodyHits.size, 0);
  assert.deepEqual(filterPosts([page], { text: '本屋 -水車小屋' }, library.bodyHits), [page]);
  assert.equal(waiting({ text: '水車小屋', kind: 'image' }), false);
  assert.equal(library.searched, '');
});

test('全件の本文検索後に同じ語で絞り込むときだけ一致を再利用し、変更後は読み直す', async () => {
  const page = await createBookmark(draft);
  const posts = [
    { ...page, id: 'a', tags: ['guide.example', '旅行'] },
    { ...page, id: 'b', tags: ['散歩'] },
    { ...page, id: 'c', url: 'https://book.example/walk', tags: [] },
  ];
  const { index, body } = await prepareArticle(page.id, article);
  const library = {
    posts,
    indexes: new Map(posts.map(({ id }) => [id, { ...index, id }])),
    bodyHits: new Map<string, ArticleMatch>(),
    searched: '',
  };
  const reads: string[][] = [];
  let changed = false;
  let complete!: () => void;
  const waiting = createArticleSearch({
    library,
    cache: new WeakMap(),
    async read(ids) {
      reads.push(ids);
      return ids.map(() => (changed ? '別の本文' : body));
    },
    renderGrid() {
      complete();
    },
    onError() {
      assert.fail('検索に失敗しました');
    },
  });
  const text = '水車小屋';
  async function search(filter: Query = {}) {
    await new Promise<void>((resolve) => {
      complete = resolve;
      if (!waiting({ text, ...filter })) resolve();
    });
    return [...library.bodyHits.keys()].sort();
  }

  // 先に旅行だけを調べても、あとで範囲を広げたらほかのカードも検索する。
  assert.deepEqual(await search({ tags: ['旅行'] }), ['a']);
  assert.deepEqual(await search(), ['a', 'b', 'c']);
  assert.deepEqual(reads, [['a'], ['a', 'b', 'c']]);

  assert.deepEqual(await search({ kind: 'untagged' }), ['c']);
  assert.deepEqual(await search({ tags: ['旅行', '散歩'] }), ['a', 'b']);
  assert.deepEqual(await search({ sourceSite: 'guide.example' }), ['a', 'b']);
  assert.deepEqual(await search(), ['a', 'b', 'c']);
  assert.equal(reads.length, 2);

  // ほかのタブで変更された本文を取り込んだ後の再検索。
  changed = true;
  library.searched = '';
  assert.deepEqual(await search({ tags: ['旅行'] }), []);
  assert.deepEqual(reads[2], ['a']);
  assert.deepEqual(await search(), []);
  assert.deepEqual(reads[3], ['a', 'b', 'c']);
});
