import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  listCardPins,
  listRecords,
  listPending,
  setCardPin,
  removePosts,
  saveNote,
  updateTrash,
  updateMemo,
  MemoConflictError,
  mergeRemote,
  markSynced,
} from '../src/lib/repository';
import { deletionMarker } from '../src/lib/validation';

test('カードの固定は端末内の順序だけを変え、ゴミ箱からの復元時も保つ。完全削除時に消える', async (t) => {
  const a = await saveNote({ memo: '資料' });
  const b = await saveNote({ memo: '行き先' });
  t.after(() => removePosts([a.id, b.id]));
  const original = await listPending();
  const current = async () => (await listRecords()).find((row) => row.id === a.id)!;
  await Promise.all([setCardPin(a.id, true), setCardPin(b.id, true)]);
  await setCardPin(a.id, true);
  assert.deepEqual(await listCardPins(), [b.id, a.id]);
  assert.deepEqual(await current(), a);
  assert.deepEqual(await listPending(), original);
  await updateTrash([a], 'move');
  await assert.rejects(setCardPin(a.id, true));
  await updateTrash([await current()], 'restore');
  assert.deepEqual(await listCardPins(), [b.id, a.id]);
  await updateTrash([await current()], 'move');
  await updateTrash([await current()], 'purge');
  assert.deepEqual(await listCardPins(), [b.id]);
  await markSynced(b.id, b.updatedAt);
  await mergeRemote(deletionMarker(b.kind, b.id, new Date(Date.parse(b.updatedAt) + 1000).toISOString()));
  assert.deepEqual(await listCardPins(), []);
});

test('チェックの変更ではピンを維持し、別の端末で更新されたメモを古い本文で上書きしない', async (t) => {
  const before = '旅の準備\r\n- [ ] 水筒\r\n- [X] 地図';
  const note = await saveNote({ memo: before, tags: ['旅'] });
  const { id } = note;
  t.after(() => removePosts([id]));
  await setCardPin(id, true);
  const after = before.replace('[ ]', '[x]');
  await updateMemo(id, after, before);
  await assert.rejects(updateMemo(id, before.replace('[X]', '[ ]'), before), MemoConflictError);
  const saved = (await listRecords()).find((row) => row.id === id)!;
  assert.equal(saved.memo, after);
  assert.deepEqual(saved.tags, note.tags);
  assert.ok((await listCardPins()).includes(id));
});
