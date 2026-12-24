import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { attached } from './image-fixture';
import { unpack } from '../src/lib/article-search';
import { articleVersionKey, readBackupArticle } from '../src/lib/article-store';
import { libraryRow } from '../src/lib/attachment-summary';
import { bookmarkId } from '../src/lib/bookmark';
import { changeMemoDraft } from '../src/lib/card-local';
import { commitWrites, request } from '../src/lib/indexed-db';
import { memoRevisionPrefix, memoRevisions } from '../src/lib/memo-revisions';
import { mainDatabase, openLibrary } from '../src/lib/profile-context';
import { transferProfileCards } from '../src/lib/profile-transfer';
import {
  addCopies,
  transferEntries,
  trashCopiedCards,
  verifyCopies,
} from '../src/lib/profile-transfer-store';
import { openVault } from '../src/lib/profile-vault';
import { createProfile, setProfileSync, unlockProfile, type Profile } from '../src/lib/profiles';
import { removePosts, saveBookmark, saveNote, updateAnnotations, updateTrash } from '../src/lib/repository';
import type { Favorite } from '../src/lib/types';

const check = () => {};
const password = 'test profile transfer only';
const draft = (path: string) => ({ url: 'https://transfer.example/' + path, title: path, text: '' });
const read = (db: IDBDatabase, id: string) =>
  request<Favorite | undefined>(db.transaction('posts').objectStore('posts').get(id));

async function setup(t: TestContext, cards: Favorite[]) {
  const db = await mainDatabase();
  t.after(async () => {
    await removePosts(cards.map((item) => item.id));
    const tx = db.transaction('meta', 'readwrite');
    await commitWrites(tx, () => {
      tx.objectStore('meta').delete('truefav:profiles:1');
    });
  });
  const send = (destination: Profile, move = true, key?: CryptoKey) =>
    transferProfileCards({ source: 'main', destination, selection: cards.map(libraryRow), check, move, key });
  return { db, send };
}

test('保護先の鍵を検証し、再度開いて確認したカードだけ元のゴミ箱へ移す。本文と添付を引き継ぎ接続情報は渡さない', async (t) => {
  const text = '日帰りで行ける美術館'.repeat(1100);
  const page = await saveBookmark(draft('museum'), 'new', { text, truncated: false });
  await updateAnnotations(page.id, { attachments: attached() });
  const previous = await saveNote({ memo: '元の一覧でだけ見える履歴' });
  const note = await saveNote({ memo: '行きたい場所', tags: ['旅行'] }, previous);
  const main = await mainDatabase();
  const full = (await read(main, page.id))!;
  const { db, send } = await setup(t, [full, note]);
  const tx = db.transaction('meta', 'readwrite');
  const meta = tx.objectStore('meta');
  const version = await request(meta.get(articleVersionKey(page.id)));
  await commitWrites(tx, () => {
    meta.put(
      { ...version, confirmed: { account: 'privateAccount', etag: 'example' } },
      articleVersionKey(page.id),
    );
  });
  const p = await createProfile('自分用', password);
  const bad = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
  await assert.rejects(send(p));
  await assert.rejects(send(p, true, bad));
  assert.equal((await read(db, page.id))?.trashedAt, undefined);
  const key = await unlockProfile(p.descriptor, password);
  assert.deepEqual(await send(p, true, key), {
    added: [page.id, note.id],
    moved: 2,
    duplicates: 0,
    unavailable: 0,
  });
  const saved = await openVault(p.descriptor.id, key);
  const historyKey = memoRevisionPrefix + note.id;
  assert.equal(await request(saved.transaction('meta').objectStore('meta').get(historyKey)), undefined);
  assert.deepEqual(await memoRevisions(note), []);
  assert.ok(await request(db.transaction('meta').objectStore('meta').getKey(historyKey)));
  const trashed = [];
  for (const original of [full, note]) {
    const source = await read(db, original.id);
    assert.ok(source?.trashedAt);
    trashed.push(source);
    assert.deepEqual(await read(saved, original.id), original);
  }
  const article = await readBackupArticle(saved.transaction('meta').objectStore('meta'), page.id);
  assert.deepEqual(article.version, { id: page.id, updatedAt: version.updatedAt, digest: version.digest });
  assert.equal(await unpack(article.body!), text);
  assert.equal(await request(saved.transaction('pending').objectStore('pending').count()), 2);
  saved.close();
  assert.deepEqual(
    await indexedDB
      .databases()
      .then((rows) => rows.filter((r) => r.name === 'truefav-profile-' + p.descriptor.id)),
    [],
  );
  assert.equal(await updateTrash(trashed, 'restore'), 2);
  assert.equal((await memoRevisions(note))[0].memo, previous.memo);
  assert.equal((await send(p, true, key)).unavailable, 2); // 復元をまたいだ古い選択
  const refreshed = [(await read(db, page.id))!, (await read(db, note.id))!];
  const retry = await transferProfileCards({
    source: 'main',
    destination: p,
    selection: refreshed,
    key,
    move: true,
    check,
  });
  assert.equal(retry.duplicates, 2);
  assert.equal((await read(db, note.id))?.trashedAt, undefined);
  await updateTrash([refreshed[1]], 'move');
  await updateTrash([(await read(db, note.id))!], 'purge');
  assert.equal(await request(db.transaction('meta').objectStore('meta').getKey(historyKey)), undefined);
});

test('同じURLの別表記、同じIDの削除記録や下書きは維持し、重複と変更を除いた新規分だけをコピー', async (t) => {
  const alias = await saveBookmark(draft('links?utm_source=one'));
  const trash = await saveNote({ memo: '同じID' });
  const note = await saveNote({ memo: '残すカード' });
  const changed = await saveNote({ memo: '変更されるカード' });
  const fresh = await saveNote({ memo: '新しいカード' });
  const { db, send } = await setup(t, [alias, trash, note, changed, fresh]);
  const p = await createProfile('読書');
  const saved = await openLibrary('truefav-profile-' + p.descriptor.id);
  const url = draft('links').url;
  const original = { ...alias, id: await bookmarkId(url), url };
  const tx = saved.transaction('posts', 'readwrite');
  await commitWrites(tx, () => {
    tx.objectStore('posts').add(original);
    tx.objectStore('posts').add({ ...trash, deletedAt: trash.updatedAt });
  });
  await changeMemoDraft(`card:${note.id}`, undefined, { revision: '1', memo: '編集中' });
  await saveNote({ memo: '変更済み' }, changed);
  assert.deepEqual(await send(p, false), { added: [fresh.id], moved: 0, duplicates: 2, unavailable: 2 });
  assert.equal((await read(db, fresh.id))?.trashedAt, undefined);
  assert.deepEqual(await read(saved, original.id), original);
  assert.ok((await read(saved, trash.id))?.deletedAt);
  assert.equal(await read(saved, alias.id), undefined);
  assert.equal(await read(saved, changed.id), undefined);
  assert.equal(await read(saved, note.id), undefined);
  saved.close();
});

test('転送途中の保存失敗・照合失敗や元の本文だけの変更で、元のカードを失わない', async (t) => {
  const page = await saveBookmark(draft('concurrent'), 'new', { text: '初版', truncated: false });
  const note = await saveNote({ memo: '初版' });
  const { db } = await setup(t, [page, note]);
  const saved = await openLibrary('test-transfer-' + crypto.randomUUID());
  const entries = await transferEntries(db, [page, note]);
  let calls = 0;
  await assert.rejects(
    addCopies(saved, entries, () => {
      if (++calls === 2) throw new Error('locked');
    }),
    /locked/,
  );
  assert.equal(await read(saved, page.id), undefined);
  const added = await addCopies(saved, entries, check);
  await verifyCopies(saved, added);
  const tx = saved.transaction('posts', 'readwrite');
  await commitWrites(tx, () => {
    tx.objectStore('posts').put({ ...note, memo: '不一致' });
  });
  await assert.rejects(verifyCopies(saved, added), /Unverified/);
  const revised = await saveBookmark(draft('concurrent'), 'capture', { text: '第二版', truncated: false });
  assert.equal(page.updatedAt, revised.updatedAt);
  await changeMemoDraft(`card:${note.id}`, undefined, { revision: '1', memo: '編集中' });
  assert.equal(await trashCopiedCards(added, check), 0);
  assert.equal((await read(db, page.id))?.trashedAt, undefined);
  assert.equal((await read(db, note.id))?.trashedAt, undefined);
  saved.close();
});

test('同一の一覧、初回同期前、確認後に同期設定が変わった転送先には送らない', async (t) => {
  const note = await saveNote({ memo: '転送しない' });
  const { db, send } = await setup(t, [note]);
  const account = 'a'.repeat(64);
  const p = await createProfile('クラウド', undefined, account);
  await assert.rejects(
    transferProfileCards({ source: 'main', destination: 'main', selection: [note], check, move: true }),
  );
  await assert.rejects(send(p), /同期|sync/);
  await setProfileSync(p.descriptor.id, account, false);
  await assert.rejects(send(p), /設定|Settings/);
  assert.equal((await read(db, note.id))?.trashedAt, undefined);
});

test('異なるタブから同時にコピーしても一方だけを追加。保存後に中断した移動の再試行でも元を消さない', async (t) => {
  const note = await saveNote({ memo: '中断時の原本' });
  const { db, send } = await setup(t, [note]);
  const p = await createProfile('別の一覧');
  const name = 'truefav-profile-' + p.descriptor.id;
  const entries = await transferEntries(db, [note]);
  const first = await openLibrary(name);
  const second = await openLibrary(name);
  const results = await Promise.all([addCopies(first, entries, check), addCopies(second, entries, check)]);
  first.close();
  second.close();
  assert.deepEqual(results.map((result) => result.size).sort(), [0, 1]);
  // 照合前にブラウザを閉じてしまった場合と同じ状態からやり直す。
  assert.deepEqual(await send(p), { added: [], moved: 0, duplicates: 1, unavailable: 0 });
  assert.deepEqual(await read(db, note.id), note);
  const saved = await openLibrary(name);
  assert.deepEqual(await read(saved, note.id), note);
  saved.close();
});
