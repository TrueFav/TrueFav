import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { recentCards, saveListPosition, changeRecentCards, recordRecentCard } from '../src/lib/recent-cards';
import { pendingIds, saveNote, updateTrash } from '../src/lib/repository';
import { resumePage } from '../src/ui/library-position';
import type { Favorite } from '../src/lib/types';

test('通常一覧は記録を開始した世代の1件だけを端末に残し、詳細履歴と混同しない', async () => {
  const a = await saveNote({ title: 'A', memo: '非記録の本文', tags: ['tag'] });
  const b = await saveNote({ title: 'B', memo: 'B', tags: [] });
  const pending = await pendingIds();
  const anchor = { ...a, top: -5.6, count: 120 };
  await saveListPosition('off', anchor);
  assert.equal(await recentCards(), undefined);

  await changeRecentCards('start');
  const { generation } = (await recentCards())!;
  await saveListPosition(generation, anchor);
  const saved = { id: a.id, savedAt: a.savedAt, top: -6, count: 120 };
  assert.deepEqual((await recentCards())!.position, saved);
  assert.deepEqual((await recentCards())!.entries, []);
  await recordRecentCard(b);
  await saveListPosition(generation, { ...anchor, savedAt: 'stale' });
  assert.deepEqual((await recentCards())!.position, saved);
  await saveListPosition(generation);
  assert.equal((await recentCards())!.position, undefined);
  assert.deepEqual((await recentCards())!.entries, [{ id: b.id, savedAt: b.savedAt }]);
  assert.deepEqual(await pendingIds(), pending);

  await saveListPosition(generation, anchor);
  await updateTrash([a], 'move');
  await saveListPosition(generation, anchor);
  assert.equal((await recentCards())!.position, undefined);
  await saveListPosition(generation, { ...b, top: 120, count: 800 });
  assert.equal((await recentCards())!.position?.count, 600);
  await changeRecentCards('clear');
  await saveListPosition(generation, { ...b, top: 130, count: 30 });
  assert.equal((await recentCards())!.position, undefined);
  const next = (await recentCards())!.generation;
  await changeRecentCards('stop');
  await saveListPosition(next, { ...b, top: 130, count: 30 });
  assert.equal(await recentCards(), undefined);
});

test('直近の位置は新着やピンによる順序変更に追従し、削除・同じIDの再登録・過大な展開を除外する', () => {
  const cards = Array.from({ length: 700 }, (_, i) => ({ id: String(i), savedAt: 'd' }) as Favorite);
  const saved = { id: '59', savedAt: 'd', top: -10, count: 60 };
  assert.equal(resumePage(cards, saved, 60), 60);
  assert.equal(resumePage(cards, saved, 40), 80);
  assert.equal(resumePage(cards, { ...saved, count: 120 }, 60), 120);
  assert.equal(resumePage(cards, { ...saved, count: Infinity }, 60), undefined);
  assert.equal(resumePage([cards[660], ...cards], saved, 60), 120);
  assert.equal(resumePage(cards, { ...saved, id: '600' }, 40), undefined);
  assert.equal(resumePage(cards, { ...saved, top: NaN }, 60), undefined);
  assert.equal(resumePage(cards, { ...saved, savedAt: 'c' }, 60), undefined);
  assert.equal(resumePage(cards.slice(60), saved, 60), undefined);
  cards[59].trashedAt = 'now';
  assert.equal(resumePage(cards, saved, 60), undefined);
});
