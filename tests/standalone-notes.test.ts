import assert from 'node:assert/strict';
import test, { after, beforeEach, describe } from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { createLibraryFeatures } from '../src/integrations/features/library';
import { restoreBackup, verifyBackup, writeBackup } from '../src/lib/backup';
import { bookmarkId, relatedItems } from '../src/lib/bookmark';
import { domainTag } from '../src/lib/domain-tags';
import { planChecks } from '../src/lib/link-check';
import { checkLocalFileFormat } from '../src/lib/local-file-formats';
import { matchesMcpTag, sharedCard } from '../src/lib/mcp-scope';
import { createNote, isNoteUrl } from '../src/lib/note';
import { filterPosts, tagGroups } from '../src/lib/query';
import {
  addDomainTags,
  articleSnapshot,
  listPending,
  listPosts,
  listRecords,
  markSynced,
  mcpHistory,
  mergeRemote,
  resolveMemoConflict,
  saveBookmark,
  saveNote,
  setMeta,
  supportsArticle,
  updateAnnotations,
  updateMemo,
  updateTrash,
  type PendingMemoConflict,
} from '../src/lib/repository';
import { exportCSV, exportJSON, parseImport } from '../src/lib/transfer';
import { UserError } from '../src/lib/user-error';
import { deletionMarker, normalizePost, safeUrl } from '../src/lib/validation';

test('MCP受信ファイルのコピーをファイルとして登録しない', async () => {
  const header = { format: 'truefav-inbox', version: 1, tag: 'AI用', key: crypto.randomUUID() };
  const row = { op: 'note', memo: '承認前のメモ' };
  const renamed = new File([JSON.stringify(header), '\n', JSON.stringify(row), '\n'], '会議.txt');
  await assert.rejects(checkLocalFileFormat(renamed), UserError);
  await checkLocalFileFormat(new Blob([JSON.stringify({ example: header })]));
});

test('一覧の追加機能には内部キーやメモ本文を含まないカードを渡す', async () => {
  const note = await createNote({ title: '打ち合わせ', memo: '参加者の名前' });
  let received: unknown;
  const features = createLibraryFeatures(
    {
      example: () => ({
        icon: 'grid',
        title: () => '一覧',
        open() {},
        track(items) {
          received = items;
        },
      }),
    },
    {
      items: () => [note],
      selection: new Set(),
      dialog() {
        throw new Error('Unexpected dialog');
      },
      refresh() {},
      error: assert.fail,
    },
  );
  features.track();
  assert.deepEqual(received, [{ id: note.id, kind: note.kind, title: note.title, text: '', url: '' }]);
});

// 同期先やブラウザの保存領域には触れず、テスト専用のメモリ内DBを使う。
function fresh() {
  assert.equal(indexedDB, memory);
  return new Promise<void>((resolve, reject) => {
    const request = memory.deleteDatabase('truefav');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}
// このプロジェクトの単体試験は同一プロセスで走るため、初期化はこのグループだけに限定する。
describe('独立メモ', () => {
  beforeEach(fresh);
  after(fresh);

  const draft = {
    title: '読書会の相談',
    memo: '次回は短編を持ち寄る。\n日曜の午前中に集まる。',
    tags: ['読書', 'AI用'],
  };

  test('独立メモは同じ本文でも別カードになり、内部キーは検索・保存元やリンクに現れない', async () => {
    const note = await saveNote({ ...draft, tags: [' 読書 ', 'AI用', '読書'] });
    const other = await saveNote({ memo: draft.memo });
    assert.ok(isNoteUrl(note.url));
    assert.notEqual(note.id, other.id);
    assert.equal(await bookmarkId(note.url), note.id);
    assert.equal(other.text, '');
    assert.equal(other.title, '');
    assert.equal(await addDomainTags(), 0);
    assert.equal(domainTag(note.url), '');
    assert.deepEqual(note.tags, draft.tags);
    const cards = await listPosts();
    assert.deepEqual(tagGroups(cards).sites, []);
    assert.deepEqual(filterPosts(cards, { text: '読書会 短編', kind: 'text', tags: ['読書'] }), [note]);
    assert.deepEqual(filterPosts(cards, { text: 'notes.truefav.invalid' }), []);
    assert.deepEqual(filterPosts(cards, { kind: 'links' }), []);
    assert.equal(planChecks(cards).size, 0);
    assert.equal(relatedItems(cards).size, 0);
    assert.equal(supportsArticle(note), false);
    assert.equal(safeUrl(note.url), '');
    await assert.rejects(saveBookmark({ title: '', url: note.url, text: '' }), UserError);
  });

  test('無題のまま作成・編集でき、明示した「メモ」は本人が消すまで維持する', async () => {
    const first = await saveNote({ ...draft, title: ' \t　' });
    assert.equal(first.title, '');
    assert.equal(first.memo, draft.memo);
    assert.deepEqual(normalizePost({ ...first, title: undefined }), first);
    assert.deepEqual(filterPosts([first], { text: 'メモ' }), []);
    assert.deepEqual(filterPosts([first], { text: '短編' }), [first]);

    const named = await saveNote({ title: 'メモ', memo: draft.memo }, first);
    assert.equal(named.title, 'メモ');
    const edited = await saveNote({ memo: '編集した内容' }, named);
    assert.equal(edited.title, 'メモ');
    const cleared = await saveNote({ title: '', memo: edited.memo! }, edited);
    assert.equal(cleared.id, first.id);
    assert.equal(cleared.title, '');
    assert.equal(cleared.text, '');
    assert.ok(cleared.updatedAt > edited.updatedAt);
    assert.deepEqual(await saveNote({ memo: edited.memo! }, cleared), cleared);
    assert.deepEqual(await listPending(), [cleared]);
    assert.deepEqual(await listPosts(), [cleared]);
  });

  test('別の端末がタイトルを消したら空のまま受信し、JSON・CSV・バックアップからも同じカードを復元する', async () => {
    const note = await saveNote(draft);
    await markSynced(note.id, note.updatedAt);
    const remote = { ...note, title: '', updatedAt: new Date(Date.parse(note.updatedAt) + 1).toISOString() };
    assert.equal(await mergeRemote(remote), true);
    assert.deepEqual(await listPosts(), [remote]);
    assert.deepEqual(await listPending(), []);
    assert.deepEqual(parseImport(exportJSON([remote]), 'json'), { posts: [remote], skipped: 0 });
    assert.deepEqual(parseImport(exportCSV([remote]), 'csv'), { posts: [remote], skipped: 0 });
    const parts: Blob[] = [];
    await writeBackup(async (part) => {
      parts.push(part);
    });
    await fresh();
    assert.equal((await restoreBackup(new Blob(parts)))?.imported, 1);
    assert.deepEqual(await listPosts(), [remote]);
  });

  test('本文の未入力・上限超過と内部キーへの不正な入力を保存前に拒否する', async () => {
    await assert.rejects(saveNote({ memo: '  \n  ' }), UserError);
    await assert.rejects(saveNote({ memo: 'あ'.repeat(100001) }), UserError);
    await assert.rejects(saveNote({ ...draft, title: 'あ'.repeat(2049) }), UserError);
    await assert.rejects(saveNote({ ...draft, tags: ['あ'.repeat(81)] }), UserError);
    const note = await createNote(draft);
    for (const url of [note.url + '?q=1', note.url + '#hash', 'https://notes.truefav.invalid/not-a-note']) {
      assert.throws(() => normalizePost({ ...note, url }), UserError);
    }
    await assert.rejects(mergeRemote({ ...note, url: (await createNote(draft)).url }), UserError);
    assert.deepEqual(await listPending(), []);
    const saved = await saveNote(draft);
    await assert.rejects(updateMemo(saved.id, ''), UserError);
    await assert.rejects(updateAnnotations(saved.id, { text: '概要には残さない' }), UserError);
    assert.deepEqual(await listPosts(), [saved]);
  });

  test('メモを更新してもIDは固定し、別タブ・同期との競合時に勝手に上書きしない', async () => {
    const first = await saveNote(draft);
    await markSynced(first.id, first.updatedAt);
    const edited = await saveNote({ title: '次回の日程', memo: '日曜の午後' }, first);
    assert.equal(edited.id, first.id);
    assert.equal(edited.savedAt, first.savedAt);
    assert.deepEqual(edited.tags, first.tags);
    assert.ok(edited.updatedAt > first.updatedAt);
    await assert.rejects(saveNote({ memo: '古い画面の入力' }, first), UserError);
    assert.deepEqual(await listPending(), [edited]);

    const remote = {
      ...first,
      memo: '土曜の朝',
      updatedAt: new Date(Date.parse(edited.updatedAt) + 1).toISOString(),
    };
    const conflicts: PendingMemoConflict[] = [];
    assert.equal(await mergeRemote(remote, { onConflict: (c) => conflicts.push(c) }), false);
    assert.equal(conflicts.length, 1);
    assert.deepEqual(await listPosts(), [edited]);
    await resolveMemoConflict(conflicts[0], 'remote');
    const [merged] = await listPending();
    assert.equal(merged.memo, remote.memo);
    assert.equal(merged.id, edited.id);
  });

  test('独立メモは共有タグに加えメモの許可があるときだけMCPの件数と出力に含まれる', async () => {
    const note = await saveNote(draft);
    const options = { memos: false, images: true, files: true };
    assert.equal(matchesMcpTag(note, 'AI用', true), false);
    assert.equal(sharedCard(note, options), undefined);
    assert.equal(matchesMcpTag(note, 'AI用', false, true), true);
    assert.equal(matchesMcpTag(note, '別のタグ', false, true), false);
    assert.deepEqual(sharedCard(note, { ...options, memos: true }), note);
  });

  test('独立メモをURLなしでJSON・CSVに書き出し、JSONL復元後もゴミ箱と削除記録を守る', async () => {
    const note = await saveNote(draft);
    for (const [format, text] of [
      ['json', exportJSON([note])],
      ['csv', exportCSV([note])],
    ]) {
      assert.ok(!text.includes('notes.truefav.invalid'));
      assert.deepEqual(parseImport(text, format), { posts: [note], skipped: 0 });
    }
    const blobs: Blob[] = [];
    await writeBackup(async (part) => {
      blobs.push(part);
    });
    const backup = new Blob(blobs);
    const verified = await verifyBackup(backup);
    assert.equal(verified.count, 1);
    assert.equal(verified.articles, 0);
    await fresh();
    assert.equal((await restoreBackup(backup))?.imported, 1);
    assert.deepEqual(await listPending(), [note]);
    assert.equal(await updateTrash([note], 'move'), 1);
    await assert.rejects(saveNote({ memo: '再作成しない' }, note), UserError);
    assert.equal(await updateTrash(await listRecords(), 'restore'), 1);
    assert.equal((await listPosts())[0].memo, note.memo);
    assert.equal(await updateTrash(await listPosts(), 'move'), 1);
    assert.equal(await updateTrash(await listRecords(), 'purge'), 1);
    assert.equal((await articleSnapshot()).size, 0);
    assert.equal((await restoreBackup(backup))?.skipped, 1);
    assert.equal(await mergeRemote(note), false);
    assert.equal((await listRecords())[0].purged, true);
  });

  test('完全削除を行った側と同期で受け取った側の両方で、該当メモのAI変更履歴だけを消す', async () => {
    const local = await saveNote(draft);
    const remote = await saveNote(draft);
    const other = await saveNote(draft);
    const history = [local, remote, other].map((entry) => ({
      id: entry.id,
      op: 'replace',
      requestId: crypto.randomUUID(),
      revision: entry.updatedAt,
      applied: entry.updatedAt,
      memo: '差し替える前のメモ',
    }));
    await setMeta('truefav-mcp-history', history);
    await updateTrash([local], 'move');
    assert.deepEqual(await mcpHistory(), history);
    await updateTrash(await listRecords(), 'purge');
    assert.deepEqual(await mcpHistory(), history.slice(1));
    const stamp = new Date(Date.parse(remote.updatedAt) + 1).toISOString();
    assert.equal(await mergeRemote(deletionMarker('bookmark', remote.id, stamp)), true);
    assert.deepEqual(await mcpHistory(), history.slice(2));
  });
});
