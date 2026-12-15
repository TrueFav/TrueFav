import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import {
  addDomainTags,
  listPending,
  listRecords,
  markAllPending,
  markSynced,
  rememberOutgoingMemos,
  mergeRemote,
  removePosts,
  resolveMemoConflict,
  saveBookmark,
  updateMemo,
  updateTags,
  type PendingMemoConflict,
} from '../src/lib/repository';
import type { Bookmark } from '../src/lib/types';

const next = (item: Bookmark) => new Date(Date.parse(item.updatedAt) + 1).toISOString();

async function fixture(t: TestContext, name: string, memo = '元のメモ') {
  const first = await saveBookmark({ url: 'https://memo.example/' + name, title: '資料', text: '', memo });
  const { id } = first;
  await markSynced(id, first.updatedAt);
  t.after(() => removePosts([id]));

  const current = async () => {
    const item = (await listRecords()).find((p) => p.id === id);
    assert.ok(item?.kind === 'bookmark');
    return item;
  };
  const pending = async () => (await listPending()).find((p) => p.id === id);
  const conflicts: PendingMemoConflict[] = [];
  const receive = (remote: Bookmark) =>
    mergeRemote(remote, { onConflict: (conflict) => conflicts.push(conflict) });

  return { first, id, current, pending, conflicts, receive };
}

test('再編集、タグ変更、再接続を繰り返しても最初の比較元を保持し、両方の変更を保留する', async (t) => {
  const { first, id, current, pending, conflicts, receive } = await fixture(t, 'both', '');
  const remote = { ...first, memo: 'スマホ', updatedAt: next(first) };
  await updateMemo(id, 'PC初稿', '');
  await updateMemo(id, 'PC修正', 'PC初稿');
  await updateTags([id], ['資料']);
  await addDomainTags();
  await markAllPending();
  const local = await current();
  assert.ok(local.updatedAt > remote.updatedAt);

  // 編集開始時点のままの保存先に対しては、再編集を競合とみなさない。
  assert.equal(await receive(first), false);
  assert.equal(conflicts.length, 0);
  assert.equal(await receive(remote), false);
  assert.deepEqual(conflicts, [
    {
      id,
      localMemo: 'PC修正',
      remoteMemo: 'スマホ',
      localUpdatedAt: local.updatedAt,
      remoteUpdatedAt: remote.updatedAt,
    },
  ]);
  assert.deepEqual(await current(), local);
  assert.deepEqual(await pending(), local);
  assert.ok(!Object.hasOwn(local, 'memoBase'));

  // 比較中の再編集を古い確認画面で上書きしない。
  await updateMemo(id, 'さらに修正');
  await assert.rejects(resolveMemoConflict(conflicts[0], 'remote'), /変更/);
  assert.equal((await current()).memo, 'さらに修正');
  assert.equal(await receive(remote), false);
  assert.equal(conflicts.length, 2);

  // PC の内容を選んだ場合も版を更新し、同じ相手の版で再び保留しない。
  await resolveMemoConflict(conflicts[1], 'local');
  const selected = await current();
  assert.ok(selected.updatedAt > conflicts[1].localUpdatedAt);
  assert.equal(selected.memo, 'さらに修正');
  assert.equal(await receive(remote), false);
  assert.deepEqual(await pending(), selected);
  assert.equal(conflicts.length, 2);

  // 選択後に相手も再編集した場合は、もう一度選べる。削除したメモも一つの選択肢。
  const cleared = { ...remote, memo: undefined, updatedAt: next(selected) };
  assert.equal(await receive(cleared), false);
  assert.equal(conflicts[2].remoteMemo, '');
  await resolveMemoConflict(conflicts[2], 'remote');
  const restored = await current();
  assert.ok(restored.updatedAt > cleared.updatedAt);
  assert.equal(restored.memo, undefined);
  assert.deepEqual(restored.tags, selected.tags);
  assert.deepEqual(await pending(), restored);
  await assert.rejects(resolveMemoConflict(conflicts[2], 'local'), /変更/);
});

test('片方のメモともう片方のタイトルを両方残し、同じ受信で版を進め続けない', async (t) => {
  for (const editMemo of [false, true]) {
    const { first, id, current, pending, conflicts, receive } = await fixture(t, 'one-' + editMemo);
    const title = '更新後の資料';
    const memo = '修正後のメモ';
    if (editMemo) await updateMemo(id, memo);
    else await saveBookmark({ ...first, title }, 'edit');
    const local = await current();
    const remote = { ...first, ...(editMemo ? { title } : { memo }), updatedAt: next(local) };

    assert.equal(await receive(remote), true);
    const merged = await current();
    assert.equal(merged.title, title);
    assert.equal(merged.memo, memo);
    assert.ok(merged.updatedAt > remote.updatedAt);
    assert.deepEqual(await pending(), merged);
    assert.equal(await receive(remote), false);
    assert.deepEqual(await current(), merged);
    assert.equal(conflicts.length, 0);
  }
});

test('自分が送った版の確認中に再編集しても、送信した内容との競合を起こさない', async (t) => {
  const { id, current, pending, conflicts, receive } = await fixture(t, 'own-write');
  await updateMemo(id, '1回目');
  const sent = await current();
  await rememberOutgoingMemos([sent]);
  await updateMemo(id, '2回目');
  const second = await current();

  assert.equal(await receive(sent), false);
  await markSynced(id, sent.updatedAt);
  assert.equal(await receive(sent), false);
  assert.equal(conflicts.length, 0);
  assert.deepEqual(await pending(), second);

  const another = { ...sent, memo: '相手側で再編集', updatedAt: next(second) };
  assert.equal(await receive(another), false);
  assert.equal(conflicts.length, 1);
  assert.deepEqual(await current(), second);
});

test('同じ版を受信した後で送信確認だけ失敗しても、復旧時に自分の送信内容と競合しない', async (t) => {
  const { id, current, pending, conflicts, receive } = await fixture(t, 'verification-failed');
  await updateMemo(id, '送信済み');
  const sent = await current();
  await rememberOutgoingMemos([sent]);
  assert.equal(await receive(sent), false);
  assert.deepEqual(await pending(), sent);

  // 最終確認が失敗して markSynced に辿り着く前に再編集、再接続した場合。
  await updateMemo(id, '再試行前の変更');
  await markAllPending();
  assert.equal(await receive(sent), false);
  assert.equal(conflicts.length, 0);
  assert.equal((await pending())?.memo, '再試行前の変更');
});

test('送信確認に失敗し、再接続時に送信分と同時刻の別のメモが届いても上書きしない', async (t) => {
  const { id, current, pending, conflicts, receive } = await fixture(t, 'unverified');
  await updateMemo(id, 'PCのメモ');
  const sent = await current();
  await rememberOutgoingMemos([sent]);
  assert.equal(await receive(sent), false);
  await markAllPending();

  const remote = { ...sent, memo: '同時刻の別端末のメモ' };
  assert.equal(await receive(remote), false);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].remoteMemo, remote.memo);
  assert.deepEqual(await current(), sent);
  assert.deepEqual(await pending(), sent);
});

test('メモが同じ場合、比較元のない場合、削除の場合は従来の同期規則を使う', async (t) => {
  const { id, current, pending, conflicts, receive } = await fixture(t, 'normal');
  await markAllPending();
  const previous = await current();
  const newRemote = { ...previous, memo: '相手側', updatedAt: next(previous) };
  assert.equal(await receive(newRemote), true);
  await updateMemo(id, '同じ変更');
  const local = await current();
  assert.equal(await receive({ ...local, updatedAt: next(local) }), true);
  assert.equal(await pending(), undefined);

  await updateMemo(id, '編集中');
  const latest = await current();
  const deletedAt = next(latest);
  assert.equal(await receive({ ...latest, memo: undefined, deletedAt, updatedAt: deletedAt }), true);
  assert.equal((await current()).deletedAt, deletedAt);
  assert.equal(await pending(), undefined);
  assert.equal(conflicts.length, 0);
});

test('確認用のコールバックがない従来の読み込みでは、保留せず新しい版を受け入れる', async (t) => {
  const { first, id, current, pending } = await fixture(t, 'without-callback');
  await updateMemo(id, '下書き');
  assert.equal(await mergeRemote({ ...first, memo: '別端末', updatedAt: next(await current()) }), true);
  assert.equal((await current()).memo, '別端末');
  assert.equal(await pending(), undefined);
});
