import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { parseBookmarkUrls, parseChromeBookmarks } from '../src/lib/bookmarks-direct';
import { migrateBookmarks, migrateLibrary } from '../src/lib/migration';
import { listRecords, pendingIds, undoMigration } from '../src/lib/repository';
import { IMPORT_CHAR_LIMIT, IMPORT_ROW_LIMIT } from '../src/lib/transfer';
import type { Bookmark } from '../src/lib/types';
import { UserError } from '../src/lib/user-error';

type Node = chrome.bookmarks.BookmarkTreeNode;
const link = (url: string, title = ''): Node => ({ id: 'ignored', syncing: false, url, title });
const folder = (title: string, ...children: Node[]): Node => ({
  id: 'folder',
  syncing: true,
  title,
  children,
});
const saved = 'https://reading.example/book?a=1&b=2#chapter';

test('Chromeの階層・順序・保存日時を残し、同名のフォルダーを区別して閲覧履歴やIDは取り込まない', () => {
  const first = {
    ...link(saved, ' 本 & <試し読み> '),
    dateAdded: 1704067200123,
    dateLastUsed: 1750000000000,
  };
  const bar = folder(
    'バー',
    folder('本棚', first),
    folder('本棚', { ...link(saved), dateAdded: Infinity }),
    link('http://reading.example/'),
  );
  const { bookmarks, skipped } = parseChromeBookmarks([{ ...folder('Root', bar), id: '0' }]);
  assert.equal(skipped, 0);
  assert.deepEqual(bookmarks[0], {
    url: saved,
    title: '本 & <試し読み>',
    savedAt: '2024-01-01T00:00:00.123Z',
    folders: ['バー', '本棚'],
    tags: [],
    folderId: bookmarks[0].folderId,
  });
  assert.notEqual(bookmarks[0].folderId, bookmarks[1].folderId);
  assert.equal(bookmarks[1].savedAt, undefined);
  assert.deepEqual(bookmarks[2].folders, ['バー']);
});

test('管理者が配布した読み取り可能なブックマークも選択でき、元のデータは変更しない', () => {
  const managed: Node = {
    ...folder('共通', { ...link(saved), unmodifiable: 'managed' }),
    folderType: 'managed',
  };
  const snapshot = structuredClone(managed);
  const { bookmarks, skipped } = parseChromeBookmarks([managed]);
  assert.equal(skipped, 0);
  assert.equal(bookmarks[0].url, saved);
  assert.deepEqual(bookmarks[0].folders, ['共通']);
  assert.deepEqual(managed, snapshot);
});

test('空のURL、Chrome内部、ローカル、認証情報付き、予約済みのリンクを除外する', () => {
  const excluded = [
    'chrome://bookmarks/',
    'file:///private',
    'javascript:alert(1)',
    'https://user:pass@example.org/',
    'https://files.truefav.invalid/item',
    'https://notes.truefav.invalid/item',
    'https://example.org/a\tb',
    'https://',
    'https://example.org/' + 'x'.repeat(8192),
  ];
  const { bookmarks, skipped } = parseChromeBookmarks([link(''), ...excluded.map((url) => link(url))]);
  assert.deepEqual(bookmarks, []);
  assert.equal(skipped, excluded.length + 1);
  assert.deepEqual(parseBookmarkUrls(excluded.join('\n')), { bookmarks: [], skipped: excluded.length });
});

test('URLの貼り付けは空行を無視し、1行に別のURLや文章があれば移さない', () => {
  const text = [
    '\uFEFF',
    '   ' + saved + '   ',
    '',
    '参考 ' + saved,
    saved + ' ' + saved,
    saved + ' メモ',
    'http://example.org/page',
    '',
  ].join('\r\n');
  assert.deepEqual(parseBookmarkUrls(text), {
    bookmarks: [saved, 'http://example.org/page'].map((url) => ({ url, title: '', tags: [], folders: [] })),
    skipped: 3,
  });
});

test('直接取り込みでも対象外を含めた件数・文字数・階層の上限を守る', () => {
  const blocked = Array<Node>(IMPORT_ROW_LIMIT).fill(link('about:blank'));
  assert.equal(parseChromeBookmarks(blocked).skipped, IMPORT_ROW_LIMIT);
  assert.throws(() => parseChromeBookmarks([...blocked, link(saved)]), UserError);
  assert.throws(() => parseBookmarkUrls('x\n'.repeat(IMPORT_ROW_LIMIT + 1)), UserError);
  const large = 'x'.repeat(IMPORT_CHAR_LIMIT + 1);
  assert.throws(() => parseChromeBookmarks([link(saved, large)]), UserError);
  assert.throws(() => parseBookmarkUrls(large), UserError);
  let nested = link(saved);
  for (let i = 0; i < 257; i++) nested = folder('', nested);
  assert.throws(() => parseChromeBookmarks([nested]), SyntaxError);
});

test('選択後に重複をまとめ、HTMLと貼り付けからの再移行や取り消しでも元のカードを守る', async () => {
  assert.equal(indexedDB, memory);
  await new Promise<void>((resolve, reject) => {
    const request = memory.deleteDatabase('truefav');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
  const parsed = parseChromeBookmarks([
    folder('未選択', link(saved, '外す')),
    folder('本棚', link(saved, '本'), link(saved, '重複')),
  ]);
  await migrateBookmarks(parsed, async () => undefined);
  assert.equal((await listRecords()).length, 0);
  assert.equal((await pendingIds()).size, 0);
  const result = await migrateBookmarks(parsed, async (info) => {
    assert.equal(info.kind, 'bookmarks');
    const groups = new Set([info.groups[1].id]);
    assert.deepEqual(info.preview(groups).samples, [{ title: '本', tags: ['本棚'] }]);
    return { groups, tags: true };
  });
  assert.deepEqual(result, { imported: 1, skipped: 1, unselected: 1 });

  const receipt: Bookmark[] = [];
  const pasted = parseBookmarkUrls(saved + '\nhttps://second.example/\nhttps://second.example/?utm_source=x');
  const added = await migrateBookmarks(
    pasted,
    async (info) => {
      assert.deepEqual([info.added, info.existing, info.repeated], [1, 1, 1]);
      return { tags: false };
    },
    undefined,
    (cards) => receipt.push(...cards),
  );
  assert.deepEqual(added, { imported: 1, skipped: 2 });
  assert.equal(receipt[0].title, 'second.example');
  assert.equal(await undoMigration(receipt), 1);
  const html = new Blob([
    '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><DT><A HREF="' + saved + '">再移行</A></DL>',
  ]);
  await migrateLibrary(html, 'bookmarks', async (info) => {
    assert.deepEqual([info.existing, info.added], [1, 0]);
    return undefined;
  });
  const [kept] = (await listRecords()).filter((card) => !card.trashedAt);
  assert.ok(kept.kind === 'bookmark' && kept.title === '本');
  assert.deepEqual(kept.tags, ['本棚']);
});
