import assert from 'node:assert/strict';
import { after, beforeEach, describe, test } from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { createBookmark } from '../src/lib/bookmark';
import { commitWrites, request } from '../src/lib/indexed-db';
import { createNote } from '../src/lib/note';
import {
  getMeta,
  handoffTransaction,
  insertMissingRemote,
  listRecords,
  markAllPending,
  markBatchSynced,
  markSynced,
  mergeRemote,
  pendingIds,
  rememberOutgoingMemos,
  saveBookmark,
  saveNote,
  subscribe,
  updateMemo,
} from '../src/lib/repository';
import { SavedLinkError } from '../src/lib/saved-link';
import { memoBase } from '../src/lib/sync-merge';
import type { PendingChange } from '../src/lib/sync-queue';
import { deletionMarker } from '../src/lib/validation';

async function reset() {
  assert.equal(indexedDB, memory);
  await request(memory.deleteDatabase('truefav'));
}

async function pending(id: string) {
  const tx = await handoffTransaction('readonly');
  return request<PendingChange | undefined>(tx.objectStore('pending').get(id));
}

describe('メインの一括同期', () => {
  beforeEach(reset);
  after(reset);

  test('初回受信で複数の組を保存し、一度だけ知らせる。再受信でも未送信の編集は消さない', async () => {
    const notes = await Promise.all(Array.from({ length: 517 }, (_, i) => createNote({ memo: String(i) })));
    const events: (boolean | undefined)[] = [];
    const stop = subscribe((_, received) => events.push(received));
    try {
      assert.deepEqual(await insertMissingRemote(notes), new Set(notes.map((item) => item.id)));
      assert.deepEqual(await insertMissingRemote(notes), new Set());
      assert.deepEqual(events, [true]);
      assert.equal((await pendingIds()).size, 0);
    } finally {
      stop();
    }
    await markAllPending();
    await updateMemo(notes[300].id, '再編集');
    await rememberOutgoingMemos(notes);
    await markBatchSynced(notes);
    assert.deepEqual(await pendingIds(), new Set([notes[300].id]));
    const saved = (await listRecords()).find((note) => note.id === notes[300].id)!;
    assert.equal(saved.memo, '再編集');
    await markBatchSynced([saved]);
    assert.equal((await pendingIds()).size, 0);
    await markAllPending();
    await markBatchSynced(await listRecords());
    assert.equal((await pendingIds()).size, 0);
  });

  test('削除記録、ゴミ箱、未送信の変更に重なるカードは新規挿入しない', async () => {
    const [removed, trashed, orphan, incomingTrash, incomingDelete, live] = await Promise.all(
      Array.from({ length: 6 }, (_, i) => createNote({ memo: '保存先' + i })),
    );
    const marker = deletionMarker(removed.kind, removed.id, removed.updatedAt);
    const trash = { ...trashed, trashedAt: trashed.updatedAt };
    await mergeRemote(marker);
    await mergeRemote(trash);
    const tx = await handoffTransaction('readwrite');
    await commitWrites(tx, () => {
      tx.objectStore('pending').put({ id: orphan.id, updatedAt: orphan.updatedAt });
    });
    const local = await saveNote({ memo: '端末の変更' });
    const added = await insertMissingRemote([
      { ...local, memo: '競合' },
      removed,
      trashed,
      orphan,
      { ...incomingTrash, trashedAt: incomingTrash.updatedAt },
      deletionMarker(incomingDelete.kind, incomingDelete.id, incomingDelete.updatedAt),
      live,
    ]);
    assert.deepEqual(added, new Set([live.id]));
    const saved = new Map((await listRecords()).map((post) => [post.id, post]));
    assert.equal(saved.size, 4);
    assert.deepEqual(saved.get(removed.id), marker);
    assert.deepEqual(saved.get(trashed.id), trash);
    assert.deepEqual(saved.get(local.id), local);
    assert.deepEqual(await pendingIds(), new Set([orphan.id, local.id]));
  });

  test('途中で容量不足なら未確定の組を取り消し、再試行で不足分だけ補う', async (t) => {
    const notes = await Promise.all(Array.from({ length: 300 }, (_, i) => createNote({ memo: String(i) })));
    const add = IDBObjectStore.prototype.add;
    let writes = 0;
    t.mock.method(
      IDBObjectStore.prototype,
      'add',
      function (this: IDBObjectStore, ...args: Parameters<typeof add>) {
        if (this.name === 'posts' && ++writes === 260)
          throw new DOMException('容量不足', 'QuotaExceededError');
        return add.apply(this, args);
      },
    );
    const events: (boolean | undefined)[] = [];
    const stop = subscribe((_, received) => events.push(received));
    try {
      await assert.rejects(insertMissingRemote(notes), { name: 'QuotaExceededError' });
      const saved = new Set((await listRecords()).map((post) => post.id));
      assert.equal(saved.size, 256);
      assert.deepEqual(events, [true]);
      const next = await insertMissingRemote(notes);
      assert.deepEqual(next, new Set(notes.filter((item) => !saved.has(item.id)).map((item) => item.id)));
      assert.equal((await listRecords()).length, notes.length);
      assert.deepEqual(events, [true, true]);
    } finally {
      stop();
    }
  });

  test('URLに対応するIDと重複を検証し、受信したカードから保存済みリンク・ファイルを引ける', async () => {
    const draft = { url: 'https://bulk.example/read', title: '記事', text: '' };
    const link = await createBookmark({ ...draft, url: draft.url + '?utm_source=news' });
    const sha256 = 'a'.repeat(64);
    const file = await createBookmark({
      url: 'https://files.truefav.invalid/' + crypto.randomUUID(),
      file: { name: '資料.txt', size: 12, modified: 1, sha256 },
      title: '資料',
      text: '',
    });
    await assert.rejects(insertMissingRemote([link, { ...file, id: link.id }]));
    await assert.rejects(insertMissingRemote([link, { ...link, memo: '別の内容' }]));
    assert.deepEqual(await listRecords(), []);
    await insertMissingRemote([link, file]);
    await assert.rejects(saveBookmark(draft, 'new'), SavedLinkError);
    assert.deepEqual(await getMeta('local-file-digest:' + file.id), { id: file.id, sha256 });
  });

  test('同じ更新日時でも手元と保存先の内容が違えば確認待ちを残す', async () => {
    const first = await saveNote({ memo: '最初' });
    const second = await saveNote({ memo: '別のメモ' });
    await markBatchSynced([{ ...first, memo: '違う本文' }, second]);
    assert.deepEqual(await pendingIds(), new Set([first.id]));
    await markBatchSynced([first]);
    assert.equal((await pendingIds()).size, 0);
  });

  test('送信確認中に再編集したら比較元だけを実際に送った版まで進める', async () => {
    const original = await saveNote({ memo: '変更前' });
    await markSynced(original.id, original.updatedAt);
    await updateMemo(original.id, '送信');
    const [sent] = await listRecords();
    await rememberOutgoingMemos([sent]);
    await updateMemo(sent.id, '次の編集');
    const [current] = await listRecords();
    const before = await pending(sent.id);
    assert.deepEqual(before?.unverifiedMemo, memoBase(sent));
    await markBatchSynced([{ ...sent, memo: '保存先で別の編集' }]);
    assert.deepEqual(await pending(sent.id), before);
    await markBatchSynced([sent]);
    assert.deepEqual(await pending(sent.id), {
      id: sent.id,
      updatedAt: current.updatedAt,
      memoBase: memoBase(sent),
    });
  });
});
