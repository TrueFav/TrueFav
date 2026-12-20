import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { migrateLibrary } from '../src/lib/migration';
import { readMigrationText } from '../src/lib/migration-file';
import {
  listPosts,
  listRecords,
  removePosts,
  updateTrash,
  saveBookmark,
  pendingIds,
} from '../src/lib/repository';
import { isNoteUrl } from '../src/lib/note-url';
import { verifyBackup, backupBlob } from '../src/lib/backup';
import { bookmarkId } from '../src/lib/bookmark';

async function fresh() {
  assert.equal(indexedDB, memory);
  await new Promise<void>((resolve, reject) => {
    const req = memory.deleteDatabase('truefav');
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}
const yes = async () => ({ tags: true });
const book = (body: string) => new Blob(['<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<DL><p>', body, '</DL><p>']);
const note = (title: string, body: string, rest = '') =>
  '<note><title>' +
  title +
  '</title><content><![CDATA[<en-note>' +
  body +
  '</en-note>]]></content>' +
  rest +
  '</note>';
const exportFile = (s: string) => new Blob(['<?xml version="1.0"?><en-export>', s, '</en-export>']);

test('ENEXでは同じ参照元の別メモを残す。付属物を除外し、キャンセル・再取り込み・削除済みを区別する', async () => {
  await fresh();
  const source =
    '<note-attributes><source-url>https://example.org/path?a=2&amp;b=3</source-url></note-attributes>';
  const file = exportFile(
    note(
      '読書',
      '緑の本<br/>2冊目<en-crypt>NO</en-crypt>',
      '<created>20250102T030405Z</created><updated>20250304T010203Z</updated><tag>本</tag>' +
        source +
        '<resource><data encoding="base64">AA==</data></resource>',
    ) +
      note('予定', '毎週', source) +
      note('秘密', '<en-crypt>HIDE</en-crypt>') +
      note('超過', 'a'.repeat(100001)),
  );
  assert.equal(
    await migrateLibrary(file, 'enex', async (s) => {
      assert.deepEqual(
        [s.total, s.added, s.skipped, s.oversized, s.encrypted, s.resources],
        [4, 2, 1, 1, 2, 1],
      );
      assert.equal((await listPosts()).length, 0);
      return undefined;
    }),
    undefined,
  );
  assert.equal((await pendingIds()).size, 0);
  assert.deepEqual(await migrateLibrary(file, 'enex', yes), { imported: 2, skipped: 2 });
  const cards = await listPosts();
  assert.ok(cards.every((p) => isNoteUrl(p.url)));
  const first = cards.find((p) => p.kind === 'bookmark' && p.title === '読書')!;
  assert.deepEqual(first.tags, ['本']);
  assert.equal(first.memo, '緑の本\n2冊目\n\nhttps://example.org/path?a=2&b=3');
  assert.equal(first.savedAt, '2025-01-02T03:04:05.000Z');
  assert.equal(first.updatedAt, '2025-03-04T01:02:03.000Z');
  assert.equal(first.id, await bookmarkId(first.url));
  assert.equal((await verifyBackup((await backupBlob()).file)).count, 2);
  await updateTrash([first], 'move');
  await removePosts(cards.filter((p) => p.id !== first.id).map((p) => p.id));
  assert.equal((await listPosts()).length, 0);
  await migrateLibrary(file, 'enex', async (s) => {
    assert.equal(s.existing, 2);
    assert.equal(s.added, 0);
    return undefined;
  });
  assert.equal((await listRecords()).length, 2);
  assert.equal((await listPosts()).length, 0);
});

test('ブックマークは重複URLのタグだけをまとめ、既存カードや確認後の手動追加を上書きしない', async () => {
  await fresh();
  const url = 'https://example.com/';
  await saveBookmark({ url, title: '手元', text: '変更前', tags: ['大切'] }, 'new');
  const [original] = await listPosts();
  assert.ok(original.tags.includes('大切'));
  const file = book(
    '<DT><A HREF="https://example.com">古い</A><DT><H3>ごはん</H3><DL><DT><A HREF="https://example.org" TAGS="買い物" ADD_DATE="1700000000">お店</A><DD>駅前</DL><DT><A HREF="https://example.org/" TAGS="夜">違う名前</A><DT><A HREF="javascript:alert(1)">NG</A><DT><A HREF="https://example.net">新規</A>',
  );
  const out = await migrateLibrary(file, 'bookmarks', async (s) => {
    assert.deepEqual([s.total, s.added, s.repeated, s.skipped, s.existing], [5, 2, 1, 1, 1]);
    assert.deepEqual(s.samples[0].tags, ['買い物', 'ごはん', '夜']);
    await saveBookmark({ url: 'https://example.net/', title: '別タブ', text: '' });
    return { tags: true };
  });
  assert.deepEqual(out, { imported: 1, skipped: 4 });
  const cards = await listPosts();
  assert.equal(cards.length, 3);
  assert.deepEqual(
    cards.find((p) => p.url === url),
    original,
  );
  const store = cards.find((p) => p.url === 'https://example.org/')!;
  assert.equal(store.kind === 'bookmark' && store.title, 'お店');
  assert.equal(store.memo, '駅前');
  assert.equal(store.savedAt, '2023-11-14T22:13:20.000Z');
  assert.deepEqual(store.tags, ['買い物', 'ごはん', '夜']);
  assert.ok(cards.some((p) => p.kind === 'bookmark' && p.title === '別タブ'));
  assert.equal((await verifyBackup((await backupBlob()).file)).count, 3);
});

test('複数バッチを通し、タグを外して取り込める。壊れた末尾は確認前に止める', async () => {
  await fresh();
  const list = Array.from({ length: 67 }, (_, i) => note(String(i), '例' + i, '<tag>非公開</tag>')).join('');
  await assert.rejects(migrateLibrary(exportFile(list + '<note>'), 'enex', yes), SyntaxError);
  assert.equal((await listPosts()).length, 0);
  const file = exportFile(list);
  const result = await migrateLibrary(file, 'enex', async () => ({ tags: false }));
  assert.equal(result?.imported, 67);
  assert.equal((await pendingIds()).size, 67);
  assert.ok((await listPosts()).every((p) => !p.tags.length));
  await migrateLibrary(file, 'enex', async (s) => {
    assert.equal(s.existing, 67);
    return undefined;
  });
});

test('ENEX添付のデータだけを読み飛ばし、途中で分割されたCDATAやコメントの内容は変えない', async () => {
  const sample = '<data encoding="base64">YWJj</data>';
  const kept = '<?xml version="1.0"?><!--' + sample + '--><en-export><![CDATA[' + sample + ']]>';
  const bytes = new TextEncoder().encode(kept + sample + '</en-export>');
  const expected = kept + '<data encoding="base64"></data></en-export>';
  for (const size of [1, 2, 3, 4, 7, 8, 11, 13, 22, 97]) {
    const file = new Blob([bytes]);
    Object.defineProperty(file, 'stream', {
      value: () =>
        new ReadableStream({
          start(c) {
            for (let i = 0; i < bytes.length; i += size) c.enqueue(bytes.slice(i, i + size));
            c.close();
          },
        }),
    });
    assert.equal(await readMigrationText(file, true), expected);
  }
  const big = new Blob(['<data encoding="base64">', 'A'.repeat(26_000_000), '</data>']);
  assert.equal(await readMigrationText(big, true), '<data encoding="base64"></data>');
  await assert.rejects(readMigrationText(new Blob(['<data encoding="base64">A<note/>']), true), SyntaxError);
  await assert.rejects(readMigrationText(new Blob([Uint8Array.of(255)]), false), TypeError);
});
