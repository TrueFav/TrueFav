import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { createBookmark } from '../src/lib/bookmark';
import { commitWrites, request } from '../src/lib/indexed-db';
import { listPending, listRecords, mergeRemote, unchangedRemoteIds, updateMemo } from '../src/lib/repository';
import { UserError } from '../src/lib/user-error';

test('large sync skips only identical settled cards, including when edit timestamps match', async (t) => {
  const reset = async () => {
    assert.equal(indexedDB, memory);
    await request(indexedDB.deleteDatabase('truefav'));
  };
  await reset();
  t.after(reset);
  const card = (i: number) => createBookmark({ url: `https://sample.example/${i}`, title: '記事', text: '' });
  for (let i = 0; i < 150; i++) await mergeRemote(await card(i));
  const [first] = await listRecords();
  await updateMemo(first.id, '送信の完了を待っているメモ');
  const local = await listRecords();
  const [pending, changed, removed, ...rest] = local;
  const extra = await card(151);
  const remote = new Map(local.map((row) => [row.id, row]));
  remote.set(extra.id, extra);
  remote.set(changed.id, { ...changed, memo: '同じ時刻の別の変更' });
  remote.delete(removed.id);
  assert.deepEqual(await unchangedRemoteIds(remote), new Set(rest.map((row) => row.id)));
  assert.deepEqual(await listPending(), [pending]);
  assert.deepEqual(await listRecords(), local);

  // 両方に同じ不整合があっても、URLとIDの検査を省略しない。
  const broken = { ...rest[0], url: 'https://other.example/' };
  const db = await request(indexedDB.open('truefav'));
  try {
    const tx = db.transaction('posts', 'readwrite');
    await commitWrites(tx, () => {
      tx.objectStore('posts').put(broken);
    });
  } finally {
    db.close();
  }
  remote.set(broken.id, broken);
  await assert.rejects(unchangedRemoteIds(remote), UserError);
});
