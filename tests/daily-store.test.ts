import assert from 'node:assert/strict';
import { after, beforeEach, describe, test } from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { libraryRow } from '../src/lib/attachment-summary';
import { restoreBackup, writeBackup } from '../src/lib/backup';
import { appendJournal, changeDaily } from '../src/lib/daily-store';
import { memoRevisions } from '../src/lib/memo-revisions';
import { dailyText } from '../src/lib/daily-text';
import { journalScope, journalTag } from '../src/lib/journal-filter';
import { matchesMcpTag, sharedCard } from '../src/lib/mcp-scope';
import { prepareCapture } from '../src/lib/profile-capture-draft';
import {
  listPending,
  commitReview,
  listPosts,
  listRecords,
  markSynced,
  mergeRemote,
  resolveMemoConflict,
  saveBookmark,
  saveNote,
  savePost,
  updateTrash,
  type PendingMemoConflict,
} from '../src/lib/repository';
import { comparePendingMemo, memoBase } from '../src/lib/sync-merge';
import { exportCSV, exportJSON, parseImport } from '../src/lib/transfer';
import { UserError } from '../src/lib/user-error';
import { normalizePost } from '../src/lib/validation';
import { attached } from './image-fixture';

function fresh() {
  assert.equal(indexedDB, memory);
  return new Promise<void>((resolve, reject) => {
    const req = memory.deleteDatabase('truefav');
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

describe('日誌とカードの指定', () => {
  const day = '2028-02-29';
  beforeEach(fresh);
  after(fresh);

  test('初回の同時追記も一日一件。古い編集画面の内容で上書きしない', async () => {
    const pair = await Promise.all([appendJournal(day, '朝'), appendJournal(day, '昼')]);
    const posts = await listPosts();
    assert.equal(posts.length, 1);
    const [note] = posts;
    assert.equal(note.kind, 'bookmark');
    assert.equal(note.title, '');
    assert.equal(note.daily?.journal, day);
    assert.deepEqual(note.memo?.split('\n\n').sort(), ['朝', '昼'].sort());
    assert.equal(pair[0].id, pair[1].id);
    const old = pair.find((p) => p.updatedAt !== note.updatedAt)!;
    await assert.rejects(changeDaily(old, { later: true }), UserError);
    await appendJournal('2028-03-01', '次の日');
    assert.equal((await listPending()).length, 2);
  });

  test('固定タグは同名のマイタグの絞り込みやAI共有を増やさない', async () => {
    const personal = dailyText('journal');
    assert.equal(journalTag(), '#' + personal);
    const ordinary = await saveNote({ memo: '普通のメモ', tags: [personal] });
    const journal = await appendJournal(day, '同じ日のメモ');
    assert.deepEqual(journal.tags, []);
    assert.equal(matchesMcpTag(journal, personal, false, true), false);
    assert.equal(matchesMcpTag(ordinary, personal, false, true), true);
    assert.deepEqual(journalScope([ordinary, journal], undefined), [ordinary]);
    assert.deepEqual(journalScope([ordinary, journal], 'only'), [journal]);
    assert.equal((await listPending()).length, 2);
  });

  test('追記時に改題・タグ・画像・内部リンク・履歴を維持し、ゴミ箱のメモへ追記しない', async () => {
    const target = await saveNote({ title: '地図', memo: '北口' });
    const start = await appendJournal(day, '旅の記録');
    assert.equal(start.kind, 'bookmark');
    const edit = await saveNote(
      { title: '散歩', memo: '[[地図]]', tags: ['日記'], attachments: attached() },
      start,
    );
    const saved = await changeDaily(libraryRow(edit), { later: true, remind: day, resume: true });
    const updated = await appendJournal(day, '  追記  ');
    assert.equal(updated.kind, 'bookmark');
    assert.equal(updated.title, '散歩');
    assert.equal(updated.memo, '[[地図]]\n\n  追記  ');
    assert.deepEqual(updated.tags, edit.tags);
    assert.deepEqual(updated.attachments, attached());
    assert.equal(updated.noteLinks?.[0].id, target.id);
    assert.equal((await memoRevisions(updated))[0].memo, edit.memo);
    assert.deepEqual(updated.daily, { journal: day, later: true, remind: day, resume: saved.updatedAt });
    assert.equal(sharedCard(updated, { images: true, memos: true })?.daily, undefined);
    assert.equal(sharedCard(updated, { images: true, memos: false }), undefined);
    await updateTrash([updated], 'move');
    await assert.rejects(appendJournal(day, '追記しない'), UserError);
    await assert.rejects(changeDaily(updated, { later: false }), UserError);
    const trashed = (await listRecords()).find((n) => n.id === start.id)!;
    assert.ok(trashed.trashedAt);
    await updateTrash([trashed], 'restore');
    assert.equal((await appendJournal(day, '夜')).id, start.id);
  });

  test('空白や壊れた日付、追記後の本文上限超過は同期対象も書き換えない', async () => {
    await assert.rejects(appendJournal(day, '  '), UserError);
    await assert.rejects(appendJournal('2027-02-29', '本文'), UserError);
    const note = await appendJournal(day, '本文');
    await markSynced(note.id, note.updatedAt);
    await assert.rejects(appendJournal(day, '長'.repeat(99999)), UserError);
    await assert.rejects(changeDaily(note, { remind: '2028-01-01T00:00:00Z' }), UserError);
    await changeDaily(note, { later: false });
    assert.deepEqual(await listPending(), []);
    assert.deepEqual(await listPosts(), [note]);
  });

  test('再保存・移行・バックアップからの復元後も指定を維持。解除情報を再度適用しても復活しない', async () => {
    const page = { url: 'https://example.org/travel', title: '案内', text: '' };
    const first = await saveBookmark(page);
    const bad = { journal: day, later: 1, remind: '2028-02-30', resume: 'local time' };
    assert.equal(normalizePost({ ...first, daily: bad }).daily, undefined);
    const posted = await changeDaily(first, { later: true, remind: day, resume: true });
    const again = await saveBookmark(page);
    assert.deepEqual(again.daily, posted.daily);
    const note = await appendJournal(day, '案内');
    for (const post of [again, note]) {
      assert.deepEqual(parseImport(exportCSV([post]), 'csv').posts[0]?.daily, post.daily);
      assert.deepEqual(parseImport(exportJSON([post]), 'json').posts[0]?.daily, post.daily);
    }
    const chunks: Blob[] = [];
    await writeBackup(async (part) => {
      chunks.push(part);
    });
    await fresh();
    assert.equal((await restoreBackup(new Blob(chunks)))?.imported, 2);
    const restored = (await listPosts()).find((p) => p.id === first.id)!;
    assert.deepEqual(restored.daily, posted.daily);
    assert.equal((await appendJournal(day, '続き')).memo, '案内\n\n続き');
    const cleared = await changeDaily(restored, { later: false, remind: null, resume: false });
    assert.equal(cleared.daily, undefined);
    assert.equal(await mergeRemote(again), false);
    assert.equal((await listPosts()).find((p) => p.id === first.id)?.daily, undefined);
  });

  test('別端末で同じ日誌を同時に作った場合は通常のメモ競合として選び直す', async () => {
    const local = await appendJournal(day, '山');
    const when = new Date(Date.parse(local.updatedAt) + 10).toISOString();
    const remote = {
      ...local,
      savedAt: when,
      updatedAt: when,
      memo: '海',
      daily: { journal: day, remind: day },
    };
    const conflicts: PendingMemoConflict[] = [];
    await mergeRemote(remote, { onConflict: (c) => conflicts.push(c) });
    assert.equal(conflicts.length, 1);
    assert.deepEqual(await listPosts(), [local]);
    await resolveMemoConflict(conflicts[0], 'remote');
    const [merged] = await listPending();
    assert.equal(merged.memo, '海');
    assert.deepEqual(merged.daily, remote.daily);
  });

  test('端末をまたいだあとで読むの解除とリマインダー・本文変更は別々に反映する', async () => {
    const original = await changeDaily(await saveNote({ memo: '予定' }), { later: true });
    const removed = { ...original, daily: undefined, updatedAt: '2080-03-02T00:00:00.000Z' };
    const changed = {
      ...original,
      daily: { ...original.daily, remind: day },
      updatedAt: '2080-03-01T00:00:00.000Z',
    };
    for (const other of [changed, { ...changed, memo: '夕方' }]) {
      for (const [local, remote] of [
        [removed, other],
        [other, removed],
      ]) {
        const result = comparePendingMemo(local, remote, memoBase(original));
        assert.equal(result.kind, 'merge');
        assert.deepEqual(result.merged.daily, { remind: day });
        assert.equal(result.merged.memo, other.memo);
      }
    }
  });

  test('右クリックの確認は保存を確定せず、確定後は同一URLの別表記でも元の1件だけを更新する', async () => {
    const draft = { url: 'https://example.org/books', title: '図書館', text: '概要' };
    const input = { kind: 'bookmark', mode: 'later', draft } as const;
    const candidate = await prepareCapture(input, true);
    assert.equal(candidate.daily?.later, true);
    assert.deepEqual(await listPending(), []);
    await commitReview(candidate, { memo: '窓際', tags: ['読書'] });
    const [old] = await listPosts();
    const removed = await changeDaily(old, { later: false, remind: day });
    const alt = { ...input, draft: { ...draft, url: draft.url + '?utm_source=one', text: '別の概要' } };
    const edit = await prepareCapture(alt, true);
    assert.equal(edit.id, old.id);
    assert.deepEqual(await listPosts(), [removed]);
    await commitReview(edit, {});
    const [saved] = await listPosts();
    assert.deepEqual(saved.daily, { later: true, remind: day });
    assert.equal(saved.text, draft.text);
    assert.equal(saved.memo, '窓際');
    assert.deepEqual(saved.tags, ['読書']);
    assert.deepEqual(await prepareCapture(input, false), saved);
    assert.deepEqual(await listPosts(), [saved]);
    await updateTrash([saved], 'move');
    await assert.rejects(prepareCapture(alt, false), UserError);
    assert.deepEqual(await listPosts(), []);
  });

  test('右クリックで既存のX投稿を指定しても別カードを作らず、再取得でも指定を維持する', async () => {
    const url = 'https://x.com/example/status/987655';
    const post = await savePost({
      kind: 'post',
      id: '987655',
      text: '投稿',
      author: { name: '例', handle: 'example' },
      url,
      source: 'like',
      links: [],
      media: [],
      postedAt: null,
    });
    const saved = await prepareCapture(
      { kind: 'bookmark', mode: 'later', draft: { title: '投稿', url, text: '' } },
      false,
    );
    assert.equal(saved.kind, 'post');
    assert.deepEqual(saved.daily, { later: true });
    const preview = await savePost(post, true);
    delete preview.daily;
    await commitReview(preview, {});
    const [updated] = await listPosts();
    assert.equal(updated.id, post.id);
    assert.deepEqual(updated.daily, saved.daily);
  });
});
