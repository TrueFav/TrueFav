import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { commitWrites, request } from '../src/lib/indexed-db';
import {
  batchRechecks,
  finishRechecks,
  handoffTransaction,
  markAllPending,
  markSynced,
  pendingIds,
  pendingKind,
  readRecheck,
  saveNote,
} from '../src/lib/repository';

test('全件照合で確認できる行を、診断・単独照合・一括照合・完了処理で揃える', async (t) => {
  assert.equal(indexedDB, memory);
  await request(memory.deleteDatabase('truefav'));
  t.after(async () => {
    await request(memory.deleteDatabase('truefav'));
  });

  const notes = [];
  for (const memo of ['通常', '手元で編集', '送信を確認中', '自動削除を確認中']) {
    const note = await saveNote({ memo });
    await markSynced(note.id, note.updatedAt);
    notes.push(note);
  }
  await markAllPending();
  assert.equal(await pendingKind(), 'recheck');

  // 同じ時刻のまま比較に必要な情報が加わった場合にも、未送信の変更を消さない。
  const [plain, edited, sent, expired] = notes;
  const tx = await handoffTransaction('readwrite');
  await commitWrites(tx, () => {
    const pending = tx.objectStore('pending');
    const base = { memo: '元のメモ', updatedAt: plain.updatedAt };
    pending.put({ id: edited.id, updatedAt: edited.updatedAt, recheck: true, memoBase: base });
    pending.put({ id: sent.id, updatedAt: sent.updatedAt, recheck: true, unverifiedMemo: base });
    pending.put({
      id: expired.id,
      updatedAt: expired.updatedAt,
      recheck: true,
      expired: { from: plain.updatedAt },
    });
  });

  const all = new Map(notes.map(({ id, updatedAt }) => [id, updatedAt]));
  assert.equal(await pendingKind(), 'mixed');
  assert.deepEqual(await readRecheck(plain.id), plain);
  for (const note of [edited, sent, expired]) assert.equal(await readRecheck(note.id), undefined);
  assert.deepEqual(await batchRechecks(all), [plain]);
  await finishRechecks(all);
  assert.equal(await pendingKind(), 'changes');
  assert.deepEqual(await pendingIds(), new Set([edited.id, sent.id, expired.id]));
});
