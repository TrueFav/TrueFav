import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { commitWrites, request } from '../src/lib/indexed-db';
import { deletionMarker } from '../src/lib/validation';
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

test('別端末で外した共有タグはメモの選択を待つ間も、どちらを選んだ後も復活しない', async (t) => {
  for (const choice of ['local', 'remote'] as const) {
    const { id, current, pending, conflicts, receive } = await fixture(t, 'remove-' + choice);
    await updateTags([id], ['旅行', 'AI用']);
    const base = await current();
    await markSynced(id, base.updatedAt);
    await updateMemo(id, 'PCで変更');
    const remote = { ...base, tags: ['旅行'], memo: 'スマホで変更', updatedAt: next(base) };

    assert.equal(await receive(remote), true);
    const waiting = await current();
    assert.equal(waiting.memo, 'PCで変更');
    assert.deepEqual(waiting.tags, remote.tags);
    assert.deepEqual(await pending(), waiting);
    assert.equal(await receive(remote), false, '同じ解除を再度受信しても更新日時を進めない');
    assert.deepEqual(conflicts[1], conflicts[0]);

    await resolveMemoConflict(conflicts[0], choice);
    const selected = await current();
    assert.equal(selected.memo, choice === 'local' ? waiting.memo : remote.memo);
    assert.deepEqual(selected.tags, remote.tags);
    assert.equal(await receive(remote), false);
    assert.deepEqual(await pending(), selected);
  }
});

test('手元のタグ解除と別端末のタイトル変更が重なったら、メモの有無にかかわらず両方を残す', async (t) => {
  for (const withMemo of [false, true]) {
    const { id, current, conflicts, receive } = await fixture(t, 'tag-title-' + withMemo);
    await updateTags([id], ['AI用', '資料']);
    const base = await current();
    await markSynced(id, base.updatedAt);
    await updateTags([id], ['資料']);
    if (withMemo) await updateMemo(id, 'PCの追記');
    const local = await current();
    const remote = { ...base, title: 'スマホで改題', updatedAt: next(local) };
    assert.equal(await receive(remote), true);
    const merged = await current();
    assert.equal(merged.title, remote.title);
    assert.equal(merged.memo, local.memo);
    assert.deepEqual(merged.tags, local.tags);
    assert.equal(await receive(remote), false);
    assert.deepEqual(await current(), merged);
    assert.deepEqual(conflicts, []);
  }
});

test('遅れて届いたタグ解除や改題を統合しても、それより後の完全削除やゴミ箱移動を取り消さない', async (t) => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  for (const edit of ['both', 'tags', 'memo', 'title']) {
    const conflict = edit === 'both';
    for (const purge of [true, false]) {
      const { id, current, pending, conflicts, receive } = await fixture(t, `late-${edit}-${purge}`);
      await updateTags([id], ['旅行', 'AI用']);
      const base = await current();
      await markSynced(id, base.updatedAt);
      const stamp = (offset: number) => new Date(Date.parse(base.updatedAt) + offset).toISOString();
      now = Date.parse(stamp(edit === 'tags' ? 2 : 1));
      if (edit === 'tags') await updateTags([id], [...base.tags, 'PCで追加']);
      else await updateMemo(id, 'PCの下書き');
      const local = await current();
      const remote = {
        ...base,
        title: edit === 'title' ? '別端末で改題' : base.title,
        tags: edit === 'title' ? base.tags : ['旅行'],
        memo: conflict ? 'スマホで編集' : base.memo,
        updatedAt: stamp(edit === 'tags' ? 1 : 2),
      };

      // スマホは編集の直後に削除済み。編集時の通知が先に届く。
      const removedAt = stamp(3);
      now = Date.parse(stamp(10_000));
      await receive(remote);
      const repaired = await current();
      assert.equal(repaired.tags.includes('AI用'), edit === 'title');
      assert.equal(repaired.title, remote.title);
      assert.equal(conflicts.length, conflict ? 1 : 0);
      await markSynced(id, local.updatedAt);
      assert.deepEqual(await pending(), repaired, '前の送信確認を新しい版には適用しない');
      assert.equal(await receive(remote), false);

      const removed = purge
        ? deletionMarker('bookmark', id, removedAt)
        : { ...remote, updatedAt: removedAt, trashedAt: removedAt };
      assert.ok(removed.kind === 'bookmark');
      assert.equal(await receive(removed), true);
      assert.equal((await current()).deletedAt ?? (await current()).trashedAt, removedAt);
      assert.equal(await pending(), undefined);
      assert.equal(await receive(repaired), false, '逆順でも古いカードを復活させない');
      if (conflict) await assert.rejects(resolveMemoConflict(conflicts[0], 'local'), /変更/);
    }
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

test('比較元にタグのない旧版の同期待ちも引き継ぎ、送信済みの版と別端末の編集を区別する', async (t) => {
  const { id, first, current, pending, conflicts, receive } = await fixture(t, 'legacy-pending');
  await updateMemo(id, '更新前に送信');
  const sent = await current();
  await updateMemo(id, '送信確認前の下書き');
  const draft = await current();

  // 従来のWeb版とストア提出版が端末に残す形式を、試験用のメモリだけに再現する。
  assert.equal(indexedDB, memory);
  const db = await request(memory.open('truefav'));
  try {
    const tx = db.transaction('pending', 'readwrite');
    await commitWrites(tx, () => {
      tx.objectStore('pending').put({
        id,
        updatedAt: draft.updatedAt,
        memoBase: { memo: first.memo, updatedAt: first.updatedAt },
        unverifiedMemo: { memo: sent.memo, updatedAt: sent.updatedAt },
      });
    });
  } finally {
    db.close();
  }
  await markAllPending();
  assert.equal(await receive(sent), false);
  await markSynced(id, sent.updatedAt);
  assert.deepEqual(await pending(), draft);
  assert.equal(conflicts.length, 0);

  const remote = { ...sent, memo: '別端末の編集', updatedAt: next(draft) };
  assert.equal(await receive(remote), false);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].remoteMemo, remote.memo);
  await resolveMemoConflict(conflicts[0], 'local');
  assert.equal((await current()).memo, draft.memo);
  assert.deepEqual((await current()).tags, draft.tags);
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
