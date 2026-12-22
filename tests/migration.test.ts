import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import {
  migrateLibrary,
  migrateMarkdown,
  migrateNotionCsv,
  type MigrationSummary,
} from '../src/lib/migration';
import { prepareArticle } from '../src/lib/article-search';
import type { Bookmark } from '../src/lib/types';
import { readMigrationText } from '../src/lib/migration-file';
import {
  listPosts,
  listRecords,
  removePosts,
  updateTrash,
  saveBookmark,
  pendingIds,
  undoMigration,
  updateAnnotations,
  mergeRemote,
  markSynced,
  commitArticleSync,
} from '../src/lib/repository';
import { isNoteUrl } from '../src/lib/note-url';
import { verifyBackup, backupBlob, restoreBackup } from '../src/lib/backup';
import { bookmarkId } from '../src/lib/bookmark';
import { red } from './image-fixture';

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

function select(summary: MigrationSummary, ...paths: string[][]) {
  return new Set(
    paths.map((path) => {
      const group = summary.groups.find(
        ({ names }) => names.length === path.length && names.every((name, i) => name === path[i]),
      );
      assert.ok(group, '候補がありません: ' + JSON.stringify(path));
      return group.id;
    }),
  );
}

test('はてなブックマークのタグ・コメント・日時を残し、非公開や選択外は取り込まない', async () => {
  await fresh();
  const file = new Blob([
    '<!DOCTYPE NETSCAPE-Bookmark-file-1><TITLE>Hatena::Bookmark</TITLE><DL>',
    '<DT><A HREF="https://books.example/1" TAGS="趣味,読書" PRIVATE="0" ADD_DATE="1704067200">本棚</A><DD>[趣味][小説]続きあり',
    '<DT><A HREF="https://books.example/2" PRIVATE="1">秘密</A><DD>[小説]未公開',
    '<DT><A HREF="https://books.example/3" TAGS="雑誌">月刊誌</A></DL>',
  ]);
  const result = await migrateLibrary(file, 'bookmarks', async (s) => {
    assert.equal(s.kind, 'hatena');
    assert.deepEqual([s.added, s.skipped], [2, 1]);
    const groups = select(s, ['小説']);
    assert.deepEqual(s.preview(groups).samples, [{ title: '本棚', tags: ['趣味', '読書', '小説'] }]);
    return { tags: true, groups };
  });
  assert.deepEqual(result, { imported: 1, skipped: 1, unselected: 1 });
  const [card] = await listPosts();
  assert.equal(card.savedAt, '2024-01-01T00:00:00.000Z');
  assert.equal(card.memo, '[趣味][小説]続きあり');
  assert.equal(
    await migrateLibrary(file, 'hatena', async (s) => {
      assert.equal(s.existing, 1);
      return undefined;
    }),
    undefined,
  );
});

test('Notionは列とタグを選択後に新規分のみ追加し、確認中の別表記の保存を取り消し対象に含めない', async () => {
  await fresh();
  const file = new Blob([
    '名前,資料,タグ,備考,担当者\n',
    '保存済み,https://trip.example/a?utm_source=sample,旅,,内部\n',
    '別タブ,https://trip.example/b,旅,,内部\n',
    '違うタグ,https://trip.example/c?utm_source=other,仕事,個人,内部\n',
    '本命,https://trip.example/c,旅,予約済,内部\n',
    '重複,https://trip.example/c?fbclid=x,旅,,内部',
  ]);
  await saveBookmark({ url: 'https://trip.example/a', title: '保存済み', text: '' });
  assert.equal(
    await migrateNotionCsv(
      file,
      async () => undefined,
      async () => assert.fail(),
    ),
    undefined,
  );
  const receipt: Bookmark[] = [];
  const result = await migrateNotionCsv(
    file,
    async (names) => {
      assert.equal(names[1], '資料');
      return { url: 1, title: 0, tags: 2, note: 3 };
    },
    async (s) => {
      assert.equal(s.kind, 'notion');
      assert.deepEqual([s.existing, s.added, s.repeated], [1, 2, 2]);
      const groups = select(s, ['旅']);
      assert.deepEqual(s.preview(groups).samples, [
        { title: '別タブ', tags: ['旅'] },
        { title: '本命', tags: ['旅'] },
      ]);
      await saveBookmark({
        url: 'https://trip.example/b?utm_medium=email',
        title: '別タブから追加',
        text: '',
      });
      return { groups, tags: true };
    },
    undefined,
    (cards) => receipt.push(...cards),
  );
  assert.deepEqual(result, { imported: 1, skipped: 3, unselected: 1 });
  assert.equal(receipt.length, 1);
  assert.equal(receipt[0].memo, '予約済');
  assert.equal(await undoMigration(receipt), 1);
  assert.deepEqual(
    (await listPosts()).map((p) => p.kind === 'bookmark' && p.title).sort(),
    ['保存済み', '別タブから追加'].sort(),
  );
  assert.equal(await undoMigration(receipt), 0);
});

test('移行後の変更や本文・メモを保護し、同期済みの未変更分だけをゴミ箱へ移す', async () => {
  await fresh();
  const file = book(
    ['memo', 'tags', 'body', 'sync', 'restore', 'clean']
      .map((name) => '<DT><A HREF="https://test.example/' + name + '">' + name + '</A>')
      .join(''),
  );
  const receipt: Bookmark[] = [];
  await migrateLibrary(file, 'bookmarks', yes, undefined, (cards) => receipt.push(...cards));
  const [memo, tags, body, sync, restore, clean] = receipt;
  for (const p of receipt) await markSynced(p.id, p.updatedAt);
  await updateAnnotations(memo.id, { memo: '変更後' });
  await updateAnnotations(tags.id, { tags: ['重要'] });
  const article = await prepareArticle(body.id, { text: '追加された本文', truncated: false });
  await commitArticleSync(
    undefined,
    { id: body.id, updatedAt: body.updatedAt, digest: article.digest },
    article,
  );
  await mergeRemote({
    ...sync,
    memo: '同期で変更',
    updatedAt: new Date(Date.parse(sync.updatedAt) + 1000).toISOString(),
  });
  await updateTrash([restore], 'move');
  await updateTrash(
    (await listRecords()).filter((c) => c.id === restore.id),
    'restore',
  );
  assert.equal(await undoMigration(receipt), 1);
  assert.equal((await listPosts()).length, 5);
  const saved = await listRecords();
  assert.equal(saved.find((c) => c.id === memo.id)?.memo, '変更後');
  assert.equal(saved.find((c) => c.id === sync.id)?.memo, '同期で変更');
  assert.ok(saved.find((c) => c.id === clean.id)?.trashedAt);
  assert.ok((await pendingIds()).has(clean.id));
});

test('メモ移行でも編集後は取り消さず、大量移行の失敗時は一部も残さない', async () => {
  await fresh();
  const contents = exportFile(Array.from({ length: 88 }, (_, i) => note('メモ' + i, '原稿')).join(''));
  const receipt: Bookmark[] = [];
  await assert.rejects(
    migrateLibrary(
      contents,
      'enex',
      yes,
      (phase, n) => {
        if (phase === 'restore' && n > 64) throw new Error('stop');
      },
      (cards) => receipt.push(...cards),
    ),
    /stop/,
  );
  assert.equal(receipt.length, 0);
  assert.equal((await listRecords()).length, 0);
  assert.equal((await pendingIds()).size, 0);
  await migrateLibrary(contents, 'enex', yes, undefined, (cards) => receipt.push(...cards));
  await updateAnnotations(receipt[0].id, { memo: '加筆' });
  assert.equal(await undoMigration(receipt), 87);
  assert.equal((await listPosts())[0].memo, '加筆');
});

test('ブックマークはフォルダーを選んでから重複をまとめ、対象外のタイトル・メモ・タグを混ぜない', async () => {
  await fresh();
  const file = book(
    '<DT><A HREF="https://walk.example/root">直下</A>' +
      '<DT><H3>仕事</H3><DL><DT><H3>地図</H3><DL><DT><A HREF="https://walk.example/park" TAGS="社内">会場</A><DD>職場</DL></DL>' +
      '<DT><H3>休日 › 地図</H3><DL><DT><A HREF="https://walk.example/other">別の場所</A></DL>' +
      '<DT><H3>休日</H3><DL><DT><H3>地図</H3><DL>' +
      '<DT><A HREF="https://walk.example/park" TAGS="花見" ADD_DATE="1704067200">公園</A><DD>桜並木' +
      '<DT><A HREF="https://walk.example/park" TAGS="散歩">同じ公園</A></DL></DL>',
  );
  const result = await migrateLibrary(file, 'bookmarks', async (s) => {
    assert.deepEqual([s.groups.length, s.total, s.added, s.repeated], [4, 5, 3, 2]);
    assert.equal(s.preview(select(s, [])).samples[0].title, '直下');
    const groups = select(s, ['休日', '地図']);
    const planned = s.preview(groups);
    assert.deepEqual(planned.samples, [{ title: '公園', tags: ['花見', '休日', '地図', '散歩'] }]);
    assert.equal(planned.repeated, 1);
    assert.equal(s.preview(select(s, ['仕事', '地図'])).samples[0].title, '会場');
    assert.deepEqual(s.preview(groups), planned);
    return { tags: true, groups };
  });
  assert.deepEqual(result, { imported: 1, skipped: 1, unselected: 3 });
  const cards = await listPosts();
  assert.equal(cards.length, 1);
  const [saved] = cards;
  assert.equal(saved.kind === 'bookmark' && saved.title, '公園');
  assert.equal(saved.memo, '桜並木');
  assert.equal(saved.savedAt, '2024-01-01T00:00:00.000Z');
  assert.deepEqual(saved.tags, ['花見', '休日', '地図', '散歩']);
  assert.deepEqual(await pendingIds(), new Set([saved.id]));
});

test('同じ階層の同名フォルダーと無名の子を個別に選び、選択した直下のリンクだけを取り込む', async () => {
  await fresh();
  const file = book(
    '<DT><H3>バー</H3><DL>' +
      '<DT><H3>資料</H3><DL><DT><A HREF="https://docs.example/private">個人用</A></DL>' +
      '<DT><H3>資料</H3><DL><DT><A HREF="https://docs.example/start" TAGS="仕事">前半</A>' +
      '<DT><H3></H3><DL><DT><A HREF="https://docs.example/inner">無名の子</A></DL>' +
      '<DT><A HREF="https://docs.example/end">後半</A></DL></DL>',
  );
  const result = await migrateLibrary(file, 'bookmarks', async (s) => {
    assert.deepEqual(
      s.groups.map(({ count }) => count),
      [1, 2, 1],
    );
    for (const group of s.groups) assert.deepEqual(group.names, ['バー', '資料']);
    const groups = new Set([s.groups[1].id]);
    assert.deepEqual(s.preview(groups).samples, [
      { title: '前半', tags: ['仕事', 'バー', '資料'] },
      { title: '後半', tags: ['バー', '資料'] },
    ]);
    return { tags: true, groups };
  });
  assert.deepEqual(result, { imported: 2, skipped: 0, unselected: 2 });
  const cards = await listPosts();
  assert.deepEqual(cards.map((p) => p.url).sort(), [
    'https://docs.example/end',
    'https://docs.example/start',
  ]);
  assert.deepEqual(cards.find((p) => p.url.endsWith('/start'))?.tags, ['仕事', 'バー', '資料']);
  assert.deepEqual(await pendingIds(), new Set(cards.map((p) => p.id)));
});

test('ENEXの選択はタグのいずれかに一致すれば1件。タグなしと全解除も区別する', async () => {
  await fresh();
  const file = exportFile(
    note('山', '登山口', '<tag>旅行</tag><tag>散歩</tag>') +
      note('海', '港', '<tag>旅行</tag>') +
      note('川', '橋', '<tag>散歩</tag>') +
      note('本', '駅前') +
      note('仕事', '会場', '<tag>会議</tag>'),
  );
  assert.equal(
    await migrateLibrary(file, 'enex', async (s) => {
      const groups = new Set<number>();
      assert.equal(s.preview(groups).added, 0);
      return { tags: true, groups };
    }),
    undefined,
  );
  assert.equal((await listRecords()).length, 0);
  assert.equal((await pendingIds()).size, 0);
  const result = await migrateLibrary(file, 'enex', async (s) => {
    const groups = select(s, ['旅行'], ['散歩']);
    const planned = s.preview(groups);
    assert.deepEqual([planned.added, planned.repeated], [3, 0]);
    assert.deepEqual(
      planned.samples.map(({ title }) => title),
      ['山', '海', '川'],
    );
    return { tags: false, groups };
  });
  assert.deepEqual(result, { imported: 3, skipped: 0, unselected: 2 });
  assert.ok((await listPosts()).every((p) => !p.tags.length));
  const untagged = await migrateLibrary(file, 'enex', async (s) => {
    assert.equal(s.existing, 3);
    const groups = select(s, []);
    assert.deepEqual(s.preview(groups).samples, [{ title: '本', tags: [] }]);
    return { tags: true, groups };
  });
  assert.deepEqual(untagged, { imported: 1, skipped: 3, unselected: 1 });
  assert.deepEqual((await listPosts()).map((p) => p.memo).sort(), ['登山口', '港', '橋', '駅前'].sort());
});

test('Markdownは同名ファイルも個別に選択でき、キャンセルでは記録を残さず、選んだ原稿だけをバックアップから復元できる', async () => {
  await fresh();
  const memo = '---\ntags: [旅]\n---\n# 旅支度\n[[行き先]] ![[地図.png]]';
  const date = '2025-03-02T10:00:00.000Z';
  const files = [
    new File(['対象外の原稿'], '旅行.md'),
    new File([memo], '旅行.md', { lastModified: Date.parse(date) }),
    new File(['未選択'], '仕事.markdown'),
    new File(['無効'], '画像.png'),
  ];
  assert.equal(await migrateMarkdown(files, async () => undefined), undefined);
  assert.equal((await listRecords()).length, 0);
  assert.equal((await pendingIds()).size, 0);
  const result = await migrateMarkdown(files, async (s) => {
    assert.equal(s.kind, 'markdown');
    const matching = s.groups.filter(({ names }) => names[0] === '旅行.md');
    assert.equal(matching.length, 2);
    assert.notEqual(matching[0].id, matching[1].id);
    const groups = new Set([matching[1].id]);
    assert.deepEqual(s.preview(groups).samples, [{ title: '旅行', tags: [] }]);
    return { tags: true, groups };
  });
  assert.deepEqual(result, { imported: 1, skipped: 1, unselected: 2 });
  const [saved] = await listPosts();
  assert.ok(isNoteUrl(saved.url));
  assert.equal(saved.memo, memo);
  assert.equal(saved.savedAt, date);
  assert.deepEqual(saved.tags, []);
  const { file } = await backupBlob();
  assert.equal((await verifyBackup(file)).count, 1);
  await fresh();
  assert.equal((await restoreBackup(file))?.imported, 1);
  assert.deepEqual(await listPosts(), [saved]);
});

test('保管庫の同名・同文ノートは個別に選べる。タグは明示選択し、本文のコード・コメントを除く', async () => {
  await fresh();
  const memo = [
    '---',
    'tags: ["本", 旅/春]',
    'aliases: [遠足, "山, 海"]',
    '---',
    '[[資料]] #旅行 #本 #123',
    '\x60#コード\x60 %% #非公開 %%',
    '~~~',
    '#コード内',
    '~~~',
    '',
  ].join('\n');
  const input = ['A', 'B', '.obsidian'].map((name) =>
    Object.defineProperty(new File([memo], '同名.md'), 'webkitRelativePath', {
      value: '私の保管庫/' + name + '/同名.md',
    }),
  );
  assert.deepEqual(
    await migrateMarkdown(input, async (summary) => {
      assert.equal(summary.hasMarkdownTags, true);
      assert.deepEqual([summary.total, summary.added, summary.repeated], [2, 2, 0]);
      const groups = select(summary, ['A/同名.md']);
      assert.deepEqual(summary.preview(groups).samples, [{ title: '同名', tags: [] }]);
      assert.deepEqual(summary.preview(groups, true).samples, [
        { title: '同名', tags: ['本', '旅/春', '旅行'] },
      ]);
      return { groups, tags: true, markdownTags: true };
    }),
    { imported: 1, skipped: 0, unselected: 1 },
  );
  const [saved] = await listPosts();
  assert.equal(saved.memo, memo);
  assert.equal(saved.notePath, 'A/同名.md');
  assert.deepEqual(saved.noteAliases, ['遠足', '山, 海']);
  assert.deepEqual(saved.tags, ['本', '旅/春', '旅行']);
  assert.doesNotMatch(JSON.stringify(saved), /私の保管庫/);
  assert.deepEqual(await migrateMarkdown(input, yes), { imported: 1, skipped: 1 });
  assert.deepEqual((await listPosts()).find((post) => post.notePath === 'B/同名.md')?.tags, []);
});

test('参照されたローカル画像だけを添付する。上限、曖昧な名前、範囲外のパス、復元、取り消しを確認', async (t) => {
  await fresh();
  const decoded: string[] = [];
  const webp = new Blob([Buffer.from(red, 'base64')], { type: 'image/webp' });
  const document = {
    createElement: () => ({
      getContext: () => ({ drawImage() {} }),
      toBlob: (done: (blob: Blob) => void) => done(webp),
    }),
  };
  const createImageBitmap = async (item: File) => {
    decoded.push(item.webkitRelativePath);
    if (item.name === 'broken.png') throw new Error('private path');
    return { width: 8, height: 8, close() {} };
  };
  for (const [name, value] of Object.entries({ document, createImageBitmap })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  const request = t.mock.method(globalThis, 'fetch', async () => assert.fail('外部への取得要求'));
  const input = (name: string, text = '') =>
    Object.defineProperty(
      new File([text], name.split('/').at(-1)!, { type: text ? 'text/markdown' : 'image/png' }),
      'webkitRelativePath',
      { value: 'Vault/' + name },
    );
  const memo = [
    '![](私用.png)',
    '![写真](../assets/a%20b.png) ![[同じ.png|120]] ![[同じ.png]]',
    '![[broken.png]] ![[重複.png]] ![越境](../../外.png) ![不正](%2e%2e/%2e%2e/外.png)',
    '![](https://example.org/外.png) ![](file:///外.png) \x60![[外.png]]\x60',
    '![[三.png]] ![[四.png]] ![[五.png]]',
  ].join('\n');
  const files = [
    input('notes/記録.md', memo),
    input('notes/同じ.png'),
    input('他/同じ.png'),
    input('private/私用.png'),
    input('assets/a b.png'),
    input('broken.png'),
    input('a/重複.png'),
    input('b/重複.png'),
    input('外.png'),
    input('三.png'),
    input('四.png'),
    input('五.png'),
  ];
  let added: Bookmark[] = [];
  const result = await migrateMarkdown(
    files,
    async (summary) => {
      assert.deepEqual([summary.added, summary.images, summary.skippedImages], [1, 4, 6]);
      const empty = summary.preview(new Set());
      assert.deepEqual([empty.images, empty.skippedImages], [0, 0]);
      return { tags: false };
    },
    undefined,
    (items) => {
      added = items;
    },
  );
  assert.deepEqual(result, { imported: 1, skipped: 0 });
  assert.equal(request.mock.callCount(), 0);
  assert.deepEqual(decoded, [
    'Vault/assets/a b.png',
    'Vault/notes/同じ.png',
    'Vault/broken.png',
    'Vault/三.png',
    'Vault/四.png',
  ]);
  const [saved] = await listPosts();
  assert.equal(saved.memo, memo);
  assert.deepEqual(
    saved.attachments?.images,
    ['../assets/a%20b.png', '同じ.png', '三.png', '四.png'].map((source) => ({ source, data: red })),
  );
  const { file } = await backupBlob();
  assert.equal(await undoMigration(added), 1);
  assert.deepEqual(await listPosts(), []);
  await fresh();
  assert.equal((await restoreBackup(file))?.imported, 1);
  assert.deepEqual(await listPosts(), [saved]);
});

test('Markdownを再選択しても同一原稿や削除済み原稿を戻さず、変更された本文だけを別メモにする', async () => {
  await fresh();
  const original = new File(['# 予定\n初稿'], '手帳.md', { lastModified: 1704067200000 });
  const copy = new File(['# 予定\r\n初稿'], '手帳.md', { lastModified: 1714067200000 });
  const edit = new File(['# 予定\n改訂稿'], '手帳.md');
  assert.deepEqual(await migrateMarkdown([original, copy], yes), { imported: 1, skipped: 1 });
  const [saved] = await listPosts();
  assert.deepEqual(await migrateMarkdown([copy, edit], yes), { imported: 1, skipped: 1 });
  const cards = await listPosts();
  assert.equal(cards.length, 2);
  assert.deepEqual(
    cards.find((p) => p.id === saved.id),
    saved,
  );
  const revised = cards.find((p) => p.id !== saved.id)!;
  assert.equal(revised.memo, '# 予定\n改訂稿');
  await updateTrash([saved], 'move');
  await removePosts([revised.id]);
  assert.equal(
    await migrateMarkdown([copy, edit], async (s) => {
      assert.deepEqual([s.existing, s.added, s.groups.length], [2, 0, 0]);
      return { tags: true };
    }),
    undefined,
  );
  assert.equal((await listPosts()).length, 0);
  assert.equal((await listRecords()).length, 2);
});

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
