import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import {
  detectMigrationFile,
  isMigrationId,
  migrationCatalog,
  migrationSource,
  resolveMigrationSource,
} from '../src/integrations/migrations';
import { example } from '../src/integrations/migrations/example';
import { currentLanguage, languages, setLanguage } from '../src/lib/i18n';
import { migrateSource } from '../src/lib/migration';
import { listRecords, pendingIds, undoMigration } from '../src/lib/repository';
import { isNoteUrl } from '../src/lib/note-url';
import { UserError } from '../src/lib/user-error';

const note = {
  title: '出発前',
  createdTimestampUsec: '1711929600000123',
  userEditedTimestampUsec: 1712016000000000,
  textContent: '時刻表\r\n駅前集合',
  labels: [{ name: '旅行' }, { name: ' 旅行 ' }, { name: '春' }],
  isTrashed: false,
  isArchived: true,
  attachments: [{ filePath: '../private-photo.jpg' }],
  textContentHtml: '<img src="https://images.example/private">',
  collaborators: [{ email: 'private@example.invalid' }],
};
const json = (value: unknown, name = 'note.json') => new File([JSON.stringify(value)], name);
const checklist = {
  title: '買い物',
  createdTimestampUsec: 1711929600000456,
  listContent: [
    { text: 'パン', isChecked: true },
    { text: '牛乳', isChecked: false },
  ],
};

test('移行元カタログは一意で登録済みのIDだけを含み、全言語の案内を返す', (t) => {
  const previous = currentLanguage();
  t.after(() => setLanguage(previous));
  assert.ok(migrationCatalog.length >= 8);
  assert.equal(new Set(migrationCatalog.map((x) => x.id)).size, migrationCatalog.length);
  for (const key of ['__proto__', 'constructor', 'toString', 'keep/../enex', 'KEEP', ''])
    assert.equal(isMigrationId(key), false);
  for (const { id, format, name } of migrationCatalog) {
    const source = migrationSource(id);
    assert.ok(format && name && source.accept);
    assert.equal(typeof source.read, 'function');
    for (const locale of Object.keys(languages)) {
      setLanguage(locale);
      assert.ok(source.label() && source.hint());
      assert.ok(source.notices?.().every(Boolean) ?? true);
      if (source.noteFiles) assert.ok(source.multiple && source.noteFiles.folderLabel());
    }
  }
});

test('共用の選択欄では登録した移行形式だけを判定し、復元用データを横取りしない', async () => {
  for (const [name, text, expected] of [
    ['notes.ENEX', '<en-export/>', 'enex'],
    ['links.HTM', '<!DOCTYPE NETSCAPE-Bookmark-file-1>', 'bookmarks'],
    ['cards.html', '<!doctype html><title>TrueFav</title>', undefined],
    ['articles.csv', 'title,url,time_added,tags,status\n', 'pocket'],
    ['collection.csv', 'url,title,tags,folder,created\n', 'raindrop'],
    ['posts.csv', 'tweet_id,page_url,page_title\n', undefined],
    ['unrelated.csv', 'title,url,password\n', undefined],
    ['export.json', '{"textContent":"Keep"}', undefined],
    ['manual.md', '# My note', undefined],
    ['plugin.example', '{}', undefined],
  ] as const) {
    assert.equal(await detectMigrationFile(new Blob([text]), name), expected, name);
  }
});

test('HTMLの形式を明示しても、はてなの非公開項目を除外する専用の読み方を選ぶ', async () => {
  const file = (title: string) =>
    new File(['<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<title>' + title + '</title>'], 'export.html');
  for (const title of ['はてなブックマーク', 'Hatena::Bookmark', 'Hatena Bookmark']) {
    assert.equal(await resolveMigrationSource('bookmarks', [file(title)]), 'hatena');
  }
  assert.equal(await resolveMigrationSource('bookmarks', [file('Bookmarks')]), 'bookmarks');
  await assert.rejects(resolveMigrationSource('bookmarks', [file('A'), file('B')]), SyntaxError);
});

test('ENEXは元URLを1行だけ補い、旧版と同じGUIDまたは作成日時・タイトル・本文でメモを識別する', async () => {
  const url = 'https://example.org/books';
  const source = `<note-attributes><source-url>${url}</source-url></note-attributes>`;
  const xml = `<en-export>
    <note guid="book-1"><content><![CDATA[<en-note>予定<br/>${url}</en-note>]]></content>${source}</note>
    <note><created>20250401T080000Z</created><title>図書館</title>
      <content><![CDATA[<en-note>返却</en-note>]]></content>${source}</note>
    <note>${source}</note>
  </en-export>`;
  const result = await migrationSource('enex').read([new File([xml], 'books.enex')]);
  assert.ok(result && 'notes' in result);
  assert.deepEqual(
    result.notes.map(({ body, identity }) => [body, identity]),
    [
      ['予定\n' + url, ['guid', 'book-1']],
      ['返却\n\n' + url, ['content', '2025-04-01T08:00:00.000Z', '図書館', '返却\n\n' + url]],
      [url, ['content', undefined, '', url]],
    ],
  );
});

test('Google Keepの複数JSONは確認後、選んだラベルだけ取り込み、同一内容の再試行・削除済みは追加しない', async () => {
  // 全テストを同じプロセスで走らせる場合も、検査対象はこの試験のカードだけにする。
  assert.equal(indexedDB, memory);
  await new Promise<void>((resolve, reject) => {
    const request = memory.deleteDatabase('truefav');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
  const files = [
    json(note),
    json(note, 'copy.JSON'),
    json(checklist),
    json({ ...note, isTrashed: true }),
    json({ labels: note.labels }),
    json({ ...note, textContent: '' }),
    new File(['{'], 'broken.json'),
    json({ ...note, textContent: 'A'.repeat(100001) }),
  ];
  assert.equal(
    await migrateSource('keep', files, async (info) => {
      assert.equal(info.kind, 'keep');
      assert.deepEqual(
        [info.total, info.added, info.repeated, info.skipped, info.oversized],
        [8, 2, 1, 4, 1],
      );
      assert.deepEqual(
        info.groups.map((g) => g.names),
        [['旅行'], ['春'], []],
      );
      return undefined;
    }),
    undefined,
  );
  assert.equal((await listRecords()).length, 0);
  assert.equal((await pendingIds()).size, 0);
  const result = await migrateSource('keep', files, async (info) => {
    const groups = new Set([info.groups[0].id]);
    assert.deepEqual(info.preview(groups).samples, [{ title: '出発前', tags: ['旅行', '春'] }]);
    return { groups, tags: true };
  });
  assert.deepEqual(result, { imported: 1, skipped: 6, unselected: 1 });
  const [saved] = await listRecords();
  assert.ok(isNoteUrl(saved.url));
  assert.equal(saved.memo, '時刻表\n駅前集合');
  assert.equal(saved.savedAt, '2024-04-01T00:00:00.000Z');
  assert.equal(saved.updatedAt, '2024-04-02T00:00:00.000Z');
  assert.deepEqual(saved.tags, ['旅行', '春']);
  assert.doesNotMatch(JSON.stringify(saved), /private|images\.example/);
  const more = await migrateSource('keep', [json(note, 'another.json'), json(checklist)], async (info) => {
    assert.equal(info.existing, 1);
    return { tags: false };
  });
  assert.deepEqual(more, { imported: 1, skipped: 1 });
  const list = (await listRecords()).find((item) => item.id !== saved.id)!;
  assert.equal(list.memo, '- [x] パン\n- [ ] 牛乳');
  assert.equal(saved.kind, 'bookmark');
  if (saved.kind === 'bookmark') await undoMigration([saved]);
  assert.equal(
    await migrateSource('keep', [json(note)], async (info) => {
      assert.equal(info.existing, 1);
      return { tags: true };
    }),
    undefined,
  );
});

test('Keepは別形式や壊れたUTF-8を除外し、件数・容量の上限超過では開かない', async () => {
  const source = migrationSource('keep');
  for (const files of [Array(1001).fill(json(note)), [{ size: 50_000_001 } as File]]) {
    await assert.rejects(source.read(files), UserError);
  }
  const result = await source.read([
    json(note, 'note.html'),
    json({ title: '別形式', textContent: '秘密' }),
    json({ ...note, isTrashed: 'false' }),
    new File([new Uint8Array([0xff])], 'invalid.json'),
    json({ ...checklist, listContent: [{ text: 'x' }] }),
    json({ ...note, createdTimestampUsec: null }),
    json({ ...note, ignored: 'x'.repeat(2_000_001) }),
  ]);
  assert.ok(result && 'notes' in result);
  assert.equal(result.skipped, 7);
  assert.equal(result.oversized, undefined);
  assert.equal(result.notes.length, 0);
});

test('別サービスのCSVを明示した場合は誤って取り込まない。開発用の例は形式を検査する', async () => {
  const csv = new File(
    ['url,title,tags,time_added,status\nhttps://example.org/,A,,1609459200,unread'],
    'pocket.csv',
  );
  await assert.rejects(
    migrateSource('raindrop', [csv], async () => assert.fail()),
    SyntaxError,
  );
  await assert.rejects(
    migrateSource('bookmarks', [csv, csv], async () => assert.fail()),
    SyntaxError,
  );
  await assert.rejects(example.read([json(note)]), SyntaxError);
  const result = await example.read([json({ format: 'example-note-v1', title: '例', text: '本文' })]);
  assert.ok(result && 'notes' in result);
  assert.equal(result.notes[0].body, '本文');
});
