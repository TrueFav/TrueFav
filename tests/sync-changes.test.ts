import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { request } from '../src/lib/indexed-db';
import { SyncAccount } from '../src/lib/sync-account';
import { readSyncSummary, SyncChanges, SYNC_SUMMARY_KEY } from '../src/lib/sync-changes';
import {
  articleChangeStamp,
  commitSyncResult,
  getMeta,
  LAST_SYNC_KEY,
  markSynced,
  saveNote,
} from '../src/lib/repository';

test('送受信カードの集計は再試行で重複せず、完了した回の数値だけを日時と一緒に記録する', async (t) => {
  assert.equal(indexedDB, memory);
  await request(memory.deleteDatabase('truefav'));
  t.after(async () => {
    await request(memory.deleteDatabase('truefav'));
  });
  const one = await saveNote({ memo: '秘密のメモ' });
  const two = await saveNote({ memo: '別の秘密' });
  const three = await saveNote({ memo: '変更なし' });
  const changes = new SyncChanges();
  changes.sent([one.id, one.id, two.id]);
  changes.received([two.id, two.id, '別のID']);
  const completed = '2026-01-01T00:00:00.100Z';
  const summary = changes.summary([one, two, three], completed);
  assert(summary.elapsedMs >= 0);
  assert.deepEqual(summary, {
    sent: 2,
    received: 1,
    unchanged: 1,
    completedAt: completed,
    elapsedMs: summary.elapsedMs,
  });
  const stamp = await articleChangeStamp();
  assert.equal(await commitSyncResult(completed, new Map(), stamp, summary), false);
  assert.equal(await getMeta(SYNC_SUMMARY_KEY), undefined);
  for (const post of [one, two, three]) await markSynced(post.id, post.updatedAt);
  assert.equal(await commitSyncResult(completed, new Map(), stamp, summary), true);
  const value = await getMeta(SYNC_SUMMARY_KEY);
  assert.deepEqual(value, summary);
  assert.deepEqual(readSyncSummary(value, completed), summary);
  assert.equal(readSyncSummary(value, '別の日付'), undefined);
  assert.equal(readSyncSummary({ ...summary, received: -1 }, completed), undefined);
  assert.equal(readSyncSummary({ ...summary, sent: Infinity }, completed), undefined);
  const later = '2026-01-01T00:01:00.100Z';
  await saveNote({ memo: '未送信' });
  assert.equal(await commitSyncResult(later, new Map(), stamp, { ...summary, completedAt: later }), false);
  assert.equal(await getMeta(LAST_SYNC_KEY), completed);
  assert.deepEqual(await getMeta(SYNC_SUMMARY_KEY), summary);
  await new SyncAccount().disconnect();
  assert.equal(await getMeta(SYNC_SUMMARY_KEY), undefined);
});
