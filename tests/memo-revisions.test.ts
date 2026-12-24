import assert from 'node:assert/strict';
import { after, beforeEach, describe, test } from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { writeBackup } from '../src/lib/backup';
import { request, commitWrites } from '../src/lib/indexed-db';
import {
  canRestoreRevision,
  clearMemoRevisions,
  memoRevisionPrefix,
  memoRevisions,
  rememberMemo,
} from '../src/lib/memo-revisions';
import { openVault } from '../src/lib/profile-vault';
import {
  getMeta,
  listPosts,
  listRecords,
  listPending,
  mergeRemote,
  resolveMemoConflict,
  saveBookmark,
  saveNote,
  updateMemo,
  updateTrash,
  type PendingMemoConflict,
} from '../src/lib/repository';
import { deletionMarker } from '../src/lib/validation';

function fresh() {
  assert.equal(indexedDB, memory);
  return request(memory.deleteDatabase('truefav'));
}
describe('この一覧だけのメモ変更履歴', () => {
  beforeEach(fresh);
  after(fresh);

  test('比較中にカードを更新した場合や履歴を消去した場合は復元しない', async () => {
    const first = await saveNote({ memo: '最初' });
    const second = await saveNote({ memo: '途中' }, first);
    const [version] = await memoRevisions(second);
    assert(await canRestoreRevision(second, version));
    const latest = await saveNote({ memo: '最新' }, second);
    assert.equal(await canRestoreRevision(second, version), false);
    assert(await canRestoreRevision(latest, version));
    assert(await clearMemoRevisions(latest, await memoRevisions(latest)));
    assert.equal(await canRestoreRevision(latest, version), false);
  });

  test('本文だけを戻し、改題した参照先を維持する。タグ編集・失敗した編集は数えず、保存中の版も後から開ける', async () => {
    const destination = await saveNote({ title: '計画', memo: '行き先' });
    const first = await saveNote({ title: '準備', memo: '[[計画]] を確認' });
    const second = await saveNote({ title: '旅行', memo: '持ち物', tags: ['旅'] }, first);
    const current = await saveNote({ title: '旅行', memo: second.memo!, tags: ['春'] }, second);
    await assert.rejects(saveNote({ memo: '古い画面' }, first));
    await saveNote({ title: '新しい計画', memo: '行き先' }, destination);
    await saveNote({ title: '計画', memo: '無関係' });
    const versions = await memoRevisions(current);
    assert.deepEqual(
      versions.map((v) => v.memo),
      [first.memo],
    );
    const restored = await saveNote({ memo: versions[0].memo }, current, versions[0]);
    assert.equal(restored.memo, first.memo);
    assert.equal(restored.title, current.title);
    assert.deepEqual(restored.tags, ['春']);
    assert.equal(restored.noteLinks?.[0].id, destination.id);
    assert.deepEqual(
      (await memoRevisions(restored)).map((v) => v.memo),
      [second.memo, first.memo],
    );
    assert.equal(await clearMemoRevisions(restored, versions), false);
    assert.equal(await clearMemoRevisions(restored, await memoRevisions(restored)), true);
    assert.deepEqual(await memoRevisions(restored), []);
    assert.equal((await listPosts()).find((p) => p.id === current.id)?.memo, first.memo);
  });

  test('復元後に追記しても同じ名前の別メモに結び直さず、削除・追加した参照だけ入れ替える', async () => {
    const plan = await saveNote({ title: '計画', memo: '当初の予定' });
    await saveNote({ title: '地図', memo: '行き先' });
    const first = await saveNote({ title: '準備', memo: '[[計画]] と [[地図]]' });
    const second = await saveNote({ memo: 'リンクを除去' }, first);
    await saveNote({ title: '別の題名', memo: plan.memo! }, plan);
    const other = await saveNote({ title: '計画', memo: '無関係' });
    const current = await saveNote({ memo: '[[計画]] を参照' }, second);
    assert.equal(current.noteLinks?.[0].id, other.id);
    const added = await saveNote({ title: '旅費', memo: '経路' });
    const revision = (await memoRevisions(current))[1];
    const edited = revision.memo.replace(' と [[地図]]', '\n\n追加した [[旅費]]');
    const restored = await saveNote({ memo: edited }, current, revision);
    assert.deepEqual(
      restored.noteLinks?.map((link) => link.id),
      [plan.id, added.id],
    );
    assert.equal((await memoRevisions(restored))[0].noteLinks?.[0].id, other.id);
  });

  test('通常ページのメモを空欄にした後も戻せる。同期用カードとバックアップに古い本文は入らない', async () => {
    const page = await saveBookmark(
      { title: 'ページ', url: 'https://example.org/item', memo: '以前の本文', text: '' },
      'new',
    );
    await updateMemo(page.id, '', page.memo);
    const history = await memoRevisions(page);
    assert.deepEqual(
      history.map((v) => v.memo),
      ['以前の本文'],
    );
    assert(!JSON.stringify(await listPending()).includes('以前の本文'));
    const fragments: Blob[] = [];
    await writeBackup(async (part) => {
      fragments.push(part);
    });
    assert(!(await new Blob(fragments).text()).includes('以前の本文'));
    await updateMemo(page.id, history[0].memo, '');
    assert.equal((await listPosts())[0].memo, '以前の本文');
    assert.equal(await updateTrash(await listPosts(), 'move'), 1);
    assert.deepEqual(await memoRevisions(page), []);
    assert.equal(await updateTrash(await listRecords(), 'restore'), 1);
    assert.equal((await memoRevisions(page)).length, 1);
    await updateTrash(await listPosts(), 'move');
    await updateTrash(await listRecords(), 'purge');
    assert.equal(await getMeta(memoRevisionPrefix + page.id), undefined);
  });

  test('競合の解決と同期受信で上書きされた版は戻せる。別端末の完全削除で履歴も消える', async () => {
    const first = await saveNote({ memo: '最初' });
    const edited = await saveNote({ memo: '手元' }, first);
    const stamp = (n: number) => new Date(Date.parse(edited.updatedAt) + n * 10000).toISOString();
    const conflicts: PendingMemoConflict[] = [];
    const remote = { ...first, memo: '別端末', updatedAt: stamp(1) };
    await mergeRemote(remote, { onConflict: (c) => conflicts.push(c) });
    assert.equal(conflicts.length, 1);
    await resolveMemoConflict(conflicts[0], 'remote');
    await mergeRemote({ ...remote, memo: '新しい受信', updatedAt: stamp(2) });
    assert.deepEqual(
      (await memoRevisions(first)).map((v) => v.memo),
      ['別端末', '手元', '最初'],
    );
    await mergeRemote(deletionMarker('bookmark', first.id, stamp(3)));
    assert.equal(await getMeta(memoRevisionPrefix + first.id), undefined);
  });

  test('短いメモは20版、長文は切り詰めず合計20万文字まで。別の保存日時では履歴を読めない', async () => {
    let note = await saveNote({ memo: '0' });
    for (let i = 1; i <= 22; i++) note = await saveNote({ memo: String(i) }, note);
    const history = await memoRevisions(note);
    assert.equal(history.length, 20);
    assert.equal(history.at(-1)?.memo, '2');
    assert.deepEqual(await memoRevisions({ ...note, savedAt: '2001-01-01T03:00:00.000Z' }), []);
    for (const text of ['春', '夏', '秋']) note = await saveNote({ memo: text.repeat(100000) }, note);
    assert.deepEqual(
      (await memoRevisions(note)).map((v) => v.memo),
      ['夏'.repeat(100000), '春'.repeat(100000)],
    );
  });

  test('保護された一覧では履歴も同じ保管領域で暗号化し、メインには入れない', async () => {
    const id = crypto.randomUUID();
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ]);
    const db = await openVault(id, key);
    const note = await saveNote({ memo: '現在' });
    const tx = db.transaction('meta', 'readwrite');
    const prior = { updatedAt: note.updatedAt, memo: 'この一覧にのみ残る本文' };
    await commitWrites(tx, () => rememberMemo(tx, note, prior));
    db.close();
    assert.deepEqual(await memoRevisions(note), []);
    const reopened = await openVault(id, key);
    const stored = await request(
      reopened
        .transaction('meta')
        .objectStore('meta')
        .get(memoRevisionPrefix + note.id),
    );
    assert.deepEqual(stored.versions, [prior]);
    reopened.close();
    const raw = await request(memory.open('truefav-profile-vaults'));
    assert(
      !JSON.stringify(await request(raw.transaction('vaults').objectStore('vaults').get(id))).includes(
        prior.memo,
      ),
    );
    raw.close();
  });
});
