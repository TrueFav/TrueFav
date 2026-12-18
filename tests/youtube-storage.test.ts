import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { readBackupSnapshot, writeBackup } from '../src/lib/backup';
import { sharedCard } from '../src/lib/mcp-scope';
import {
  commitReview,
  listPending,
  listRecords,
  markSynced,
  mergeRemote,
  removePosts,
  resolveMemoConflict,
  reviewYoutubeChannel,
  saveBookmark,
  updateAnnotations,
  updateMemo,
  updateTrash,
  type PendingMemoConflict,
} from '../src/lib/repository';
import { exportCSV, exportJSON, parseImport } from '../src/lib/transfer';
import { UserError } from '../src/lib/user-error';
import { normalizeBookmark, normalizePost } from '../src/lib/validation';

const channel = 'https://www.youtube.com/@example';
const byId = 'https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv';
const video = { url: 'https://www.youtube.com/watch?v=channel0001', title: '架空の動画', text: '説明' };

async function saved(id: string) {
  const item = (await listRecords()).find((row) => row.id === id);
  assert.ok(item?.kind === 'bookmark');
  return item;
}

test('チャンネル指定はYouTube動画だけで有効で、保存時に共有用パラメーターを取り除く', () => {
  assert.equal(
    normalizeBookmark({ ...video, youtubeChannel: channel + '?si=tracking' }).youtubeChannel,
    channel,
  );
  for (const url of [channel, 'https://example.org/watch?v=channel0001']) {
    assert.throws(() => normalizeBookmark({ ...video, url, youtubeChannel: channel }), UserError);
    assert.throws(() => normalizeBookmark({ ...video, url, youtubeChannel: '' }), UserError);
  }
  for (const youtubeChannel of [null, {}, video.url, 'https://example.org/@example']) {
    assert.throws(() => normalizeBookmark({ ...video, youtubeChannel }), UserError);
  }
});

test('右クリックの候補は確定した変更だけを反映し、再取得・再確認で手動登録と表示名を維持する', async (t) => {
  const preview = () => saveBookmark(video, 'capture', undefined, undefined, undefined, true);
  const draft = await preview();
  t.after(() => removePosts([draft.id]));
  draft.review!.youtubeChannel = channel;
  assert.ok(!(await listRecords()).some((row) => row.id === draft.id));
  await commitReview(draft, { authorOverride: '自分用の名前', youtubeChannel: '@example', memo: '見直す' });
  const first = await saved(draft.id);
  assert.equal(first.youtubeChannel, channel);
  assert.ok(!('review' in first));

  const again = await saveBookmark(video, 'capture', undefined, 'like', { network: 'youtube' });
  assert.equal(again.youtubeChannel, channel);
  assert.equal(again.authorOverride, '自分用の名前');
  assert.equal(again.memo, '見直す');
  assert.deepEqual(again.social?.actions, ['like']);

  const next = await preview();
  next.review!.youtubeChannel = byId;
  delete next.youtubeChannel;
  await commitReview(next, { authorOverride: '別名' });
  const edited = await saved(first.id);
  assert.equal(edited.youtubeChannel, channel);
  assert.equal(edited.authorOverride, '別名');
  await assert.rejects(commitReview(next, { youtubeChannel: byId }), UserError);
  await assert.rejects(updateAnnotations(first.id, { youtubeChannel: video.url, memo: '失敗' }), UserError);
  await updateAnnotations(first.id, { youtubeChannel: '@example' });
  assert.deepEqual(await saved(first.id), edited);
});

test('右クリックの確認では、開いているURLで手動保存した動画を重複させない', async (t) => {
  const url = video.url.replace('channel0001', 'channel0003');
  const pageUrl = url + '&list=original';
  const manual = await saveBookmark({ ...video, url: pageUrl, title: '手入力', memo: '残す' }, 'new');
  t.after(() => removePosts([manual.id]));
  const review = await reviewYoutubeChannel({ ...video, url }, pageUrl);
  assert.equal(review.id, manual.id);
  await commitReview(review, { youtubeChannel: byId });
  const item = await saved(manual.id);
  assert.equal(item.youtubeChannel, byId);
  assert.equal(item.title, '手入力');
  assert.equal(item.memo, '残す');
  assert.equal((await listRecords()).filter((row) => row.url.startsWith(url)).length, 1);
});

test('Shortsの手動カードに投稿者、説明、高評価をまとめ、確認前やゴミ箱では新規保存しない', async (t) => {
  const watch = 'https://www.youtube.com/watch?v=shorts00001';
  const url = 'https://www.youtube.com/shorts/shorts00001';
  const draft = { ...video, url: watch };
  const manual = await saveBookmark({ ...video, url, title: '手入力', memo: '自分用' }, 'new');
  t.after(() => removePosts([manual.id]));
  const pageUrl = url + '?si=share';
  const preview = await reviewYoutubeChannel(draft, pageUrl);
  assert.equal(preview.id, manual.id);
  await commitReview(preview, { youtubeChannel: channel });
  const selection = await saveBookmark({ ...draft, text: '追記' }, 'append-description');
  assert.equal(selection.id, manual.id);
  const source = { network: 'youtube' as const, pageUrl };
  const like = () => saveBookmark(draft, 'capture', undefined, 'like', source, true);
  const confirm = await like();
  assert.equal(confirm.id, manual.id);
  assert.equal((await saved(manual.id)).social, undefined);
  await commitReview(confirm, {});
  const card = await saved(manual.id);
  assert.equal(card.url, url);
  assert.equal(card.title, '手入力');
  assert.equal(card.memo, '自分用');
  assert.equal(card.youtubeChannel, channel);
  assert.equal(card.text, '説明\n\n追記');
  assert.deepEqual(card.social, { network: 'youtube', actions: ['like'] });
  assert.deepEqual(normalizePost(card), card);
  assert.deepEqual(parseImport(exportCSV([card]), 'csv').posts, [card]);
  assert.ok(!JSON.stringify(card).includes('si=share'));

  await updateTrash([card], 'move');
  await assert.rejects(reviewYoutubeChannel(draft, pageUrl), /ゴミ箱/);
  await assert.rejects(like(), /ゴミ箱/);
  assert.equal(
    (await listRecords()).some((row) => row.url === watch),
    false,
  );
});

test('表示中の手動URLは同じ動画に限って使い、新規カードには再生リストを含めない', async (t) => {
  const url = 'https://www.youtube.com/watch?v=exact000001';
  const pageUrl = url + '&list=manual';
  const manual = await saveBookmark({ ...video, url: pageUrl, youtubeChannel: byId });
  t.after(() => removePosts([manual.id]));
  const source = { network: 'youtube' as const, pageUrl };
  const liked = await saveBookmark({ ...video, url }, 'capture', undefined, 'like', source);
  assert.equal(liked.id, manual.id);
  assert.equal(liked.youtubeChannel, byId);
  assert.deepEqual(liked.social?.actions, ['like']);
  const different = url.replace('000001', '000002');
  const another = await saveBookmark({ ...video, url: different }, 'capture', undefined, 'like', source);
  t.after(() => removePosts([another.id]));
  assert.equal(another.url, different);
  assert.equal(another.youtubeChannel, undefined);
  const next = { ...source, pageUrl: different + '&list=secret' };
  const again = await saveBookmark({ ...video, url: different }, 'capture', undefined, 'later', next);
  assert.equal(again.url, different);
  assert.deepEqual(again.social?.actions, ['like', 'later']);
});

test('チャンネル単独の編集と明示解除を同期し、完全削除後はリンクを残さない', async (t) => {
  const draft = { ...video, url: 'https://youtu.be/channel0002', authorOverride: '@old' };
  const first = await saveBookmark(draft, 'new');
  t.after(() => removePosts([first.id]));
  const linked = await saveBookmark({ ...draft, youtubeChannel: byId }, 'edit');
  assert.ok(linked.updatedAt > first.updatedAt);
  assert.equal(linked.youtubeChannel, byId);
  assert.deepEqual(await saveBookmark(draft, 'edit'), linked);
  assert.deepEqual(
    (await listPending()).find((p) => p.id === first.id),
    linked,
  );

  await updateAnnotations(first.id, { youtubeChannel: '' });
  const cleared = await saved(first.id);
  assert.ok(cleared.updatedAt > linked.updatedAt);
  assert.equal(cleared.authorOverride, '@old');
  assert.equal(cleared.youtubeChannel, '');
  assert.deepEqual(await saveBookmark(draft), cleared);
  assert.deepEqual(
    (await listPending()).find((p) => p.id === first.id),
    cleared,
  );

  const updatedAt = new Date(Date.parse(cleared.updatedAt) + 1).toISOString();
  await assert.rejects(
    mergeRemote({ ...linked, updatedAt, youtubeChannel: 'https://example.org' }),
    UserError,
  );
  const remote = { ...linked, updatedAt };
  assert.equal(await mergeRemote(remote), true);
  assert.equal(await mergeRemote(remote), false);
  assert.deepEqual(await saved(first.id), remote);
  await updateTrash([remote], 'move');
  const trashed = await saved(first.id);
  assert.equal(trashed.youtubeChannel, byId);
  await updateTrash([trashed], 'purge');
  assert.ok(!('youtubeChannel' in (await saved(first.id))));
  assert.ok(!('youtubeChannel' in normalizePost({ ...remote, deletedAt: updatedAt })));
  assert.equal((await saveBookmark(draft)).youtubeChannel, undefined);
});

const after = (stamp: string) => new Date(Date.parse(stamp) + 1).toISOString();
const pending = async (id: string) => (await listPending()).find((row) => row.id === id);

test('旧版でメモを編集したとき、投稿者リンクと明示解除を補い、同じ版では再送を増やさない', async (t) => {
  for (const youtubeChannel of [channel, '']) {
    const url = 'https://youtu.be/' + (youtubeChannel ? 'older000001' : 'older000002');
    const first = await saveBookmark({ ...video, url, youtubeChannel, authorOverride: '@old' }, 'new');
    t.after(() => removePosts([first.id]));
    await markSynced(first.id, first.updatedAt);
    const remote = { ...first, memo: '旧版のメモ', updatedAt: after(first.updatedAt) };
    delete remote.youtubeChannel;

    assert.equal(await mergeRemote(remote), true);
    const repaired = await saved(first.id);
    assert.ok(repaired.updatedAt > remote.updatedAt);
    assert.deepEqual(repaired, { ...remote, youtubeChannel, updatedAt: repaired.updatedAt });
    assert.equal(await mergeRemote(remote), false);
    await markSynced(first.id, remote.updatedAt);
    assert.deepEqual(await pending(first.id), repaired);
    await markSynced(first.id, repaired.updatedAt);
    assert.equal(await mergeRemote(remote), false);
    assert.equal(await pending(first.id), undefined);

    // ほかの対応端末が明示的に変更した値を元に戻さない。
    const next = {
      ...remote,
      youtubeChannel: youtubeChannel ? '' : byId,
      updatedAt: after(repaired.updatedAt),
    };
    assert.equal(await mergeRemote(next), true);
    assert.deepEqual(await saved(first.id), next);
    assert.equal(await pending(first.id), undefined);
  }
});

test('手元のメモと旧版のタイトルを統合しても、チャンネルと次回のメモ競合の比較元が残る', async (t) => {
  const first = await saveBookmark({ ...video, url: 'https://youtu.be/older000003', youtubeChannel: byId });
  t.after(() => removePosts([first.id]));
  await markSynced(first.id, first.updatedAt);
  await updateMemo(first.id, '手元の編集');
  const remote = { ...first, title: '別端末の題名', updatedAt: after((await saved(first.id)).updatedAt) };
  delete remote.youtubeChannel;
  const conflicts: string[] = [];
  const receive = (item: typeof remote) =>
    mergeRemote(item, { onConflict: (conflict) => conflicts.push(conflict.remoteMemo) });
  assert.equal(await receive(remote), true);
  const merged = await saved(first.id);
  assert.equal(merged.youtubeChannel, byId);
  assert.equal(merged.title, remote.title);
  assert.equal(merged.memo, '手元の編集');
  assert.equal(await receive(remote), false);
  assert.equal(await receive({ ...remote, memo: '別端末の編集', updatedAt: after(merged.updatedAt) }), false);
  assert.deepEqual(conflicts, ['別端末の編集']);
  assert.deepEqual(await pending(first.id), merged);
});

test('旧版を更新した直後に手元の版が新しくても、同期先に残る解除指定を保つ', async (t) => {
  const first = await saveBookmark({ ...video, url: 'https://youtu.be/older000005', authorOverride: '@old' });
  t.after(() => removePosts([first.id]));
  await markSynced(first.id, first.updatedAt);
  await updateMemo(first.id, '手元が新しい');
  const local = await saved(first.id);
  const remote = { ...first, youtubeChannel: '' };
  const receive = () => mergeRemote(remote, { onConflict: () => assert.fail('unexpected conflict') });
  assert.equal(await receive(), true);
  const repaired = await saved(first.id);
  assert.ok(repaired.updatedAt > local.updatedAt);
  assert.equal(repaired.memo, local.memo);
  assert.equal(repaired.youtubeChannel, '');
  assert.deepEqual(await pending(first.id), repaired);
  assert.equal(await receive(), false);
});

test('片方の端末が投稿者を解除・変更したとき、もう片方のメモやタグの変更で元に戻さない', async (t) => {
  const memo = '確認したメモ';
  const tags = ['保存したタグ'];
  const edits = [
    [{ tags }, { memo, youtubeChannel: '' }],
    [{ memo, youtubeChannel: '' }, { tags }],
    [{ memo }, { youtubeChannel: byId }],
    [{ youtubeChannel: byId }, { memo }],
    [{ youtubeChannel: '' }, { tags }],
    [{ tags }, { youtubeChannel: byId }],
  ] as const;
  for (const [index, [here, there]] of edits.entries()) {
    const url = 'https://www.youtube.com/shorts/merge00000' + index;
    const first = await saveBookmark({ ...video, url, youtubeChannel: channel });
    t.after(() => removePosts([first.id]));
    await markSynced(first.id, first.updatedAt);
    await updateAnnotations(first.id, here);
    const local = await saved(first.id);
    const remote = { ...first, ...there, updatedAt: after(local.updatedAt) };
    const receive = () => mergeRemote(remote, { onConflict: () => assert.fail('unexpected conflict') });

    await receive();
    const merged = await saved(first.id);
    const expected = { ...first, ...here, ...there };
    assert.equal(merged.youtubeChannel, expected.youtubeChannel, url);
    assert.equal(merged.memo, expected.memo, url);
    assert.deepEqual(merged.tags, expected.tags, url);
    assert.equal(await receive(), false);
    assert.deepEqual(await saved(first.id), merged);
  }
});

test('手元のタグが未送信でも、別端末で再作成した動画に古いチャンネルやタイトルを戻さない', async (t) => {
  const url = 'https://www.youtube.com/shorts/merge000006';
  const first = await saveBookmark({ ...video, url, youtubeChannel: channel, memo: '削除前' });
  t.after(() => removePosts([first.id]));
  await markSynced(first.id, first.updatedAt);
  await updateAnnotations(first.id, { tags: ['削除前のタグ'] });

  // 同じURLを完全削除後に登録し直すと、カードのIDは同一でも初回保存日時が変わる。
  const savedAt = after((await saved(first.id)).updatedAt);
  const fresh = { ...first, savedAt, updatedAt: savedAt, title: '新しいタイトル', memo: '再作成後' };
  delete fresh.youtubeChannel;
  const receive = () => mergeRemote(fresh, { onConflict: () => assert.fail('unexpected conflict') });
  assert.equal(await receive(), true);
  assert.deepEqual(await saved(first.id), fresh);
  assert.equal(await pending(first.id), undefined);
  assert.equal(await receive(), false);
});

test('メモの競合でどちらを選んでも、別端末だけで行ったチャンネルの登録・解除を保持する', async (t) => {
  for (const choice of ['local', 'remote'] as const) {
    const url = 'https://youtu.be/' + (choice === 'local' ? 'merge000007' : 'merge000008');
    const first = await saveBookmark({
      ...video,
      url,
      memo: '編集前',
      youtubeChannel: choice === 'local' ? undefined : channel,
    });
    t.after(() => removePosts([first.id]));
    await markSynced(first.id, first.updatedAt);
    await updateMemo(first.id, '手元のメモ');
    const local = await saved(first.id);
    const remote = {
      ...first,
      memo: '別端末のメモ',
      youtubeChannel: choice === 'local' ? byId : '',
      updatedAt: after(local.updatedAt),
    };
    const conflicts: PendingMemoConflict[] = [];
    const receive = () => mergeRemote(remote, { onConflict: (conflict) => conflicts.push(conflict) });
    assert.equal(await receive(), false);
    assert.equal(conflicts.length, 1);
    assert.deepEqual(await saved(first.id), local);

    await resolveMemoConflict(conflicts[0], choice);
    const selected = await saved(first.id);
    assert.equal(selected.memo, choice === 'local' ? local.memo : remote.memo);
    assert.equal(selected.youtubeChannel, remote.youtubeChannel);
    assert.deepEqual(await pending(first.id), selected);
    assert.equal(await receive(), false);
    assert.equal(conflicts.length, 1);
  }
});

test('ゴミ箱からの復元では投稿者リンクを保ち、完全削除と同じURLの新規保存では引き継がない', async (t) => {
  const first = await saveBookmark({
    ...video,
    url: 'https://youtu.be/older000004',
    youtubeChannel: channel,
  });
  t.after(() => removePosts([first.id]));
  const trashedAt = after(first.updatedAt);
  const older = { ...first, updatedAt: trashedAt, trashedAt };
  delete older.youtubeChannel;
  await mergeRemote(older);
  const trash = await saved(first.id);
  assert.equal(trash.trashedAt, trashedAt);
  assert.equal(trash.youtubeChannel, channel);
  await updateTrash([trash], 'restore');
  const restored = await saved(first.id);
  assert.equal(restored.youtubeChannel, channel);

  const savedAt = after(restored.updatedAt);
  const fresh = { ...older, savedAt, updatedAt: savedAt, trashedAt: undefined };
  await mergeRemote(fresh);
  assert.equal((await saved(first.id)).youtubeChannel, undefined);
  await updateAnnotations(first.id, { youtubeChannel: byId });
  const deletedAt = after((await saved(first.id)).updatedAt);
  await mergeRemote({ ...fresh, deletedAt, updatedAt: deletedAt });
  const removed = await saved(first.id);
  assert.equal(removed.deletedAt, deletedAt);
  assert.equal(removed.youtubeChannel, undefined);
  assert.equal(await pending(first.id), undefined);
});

test('JSON・CSV・JSONLで登録済み、解除済み、未設定を区別し、MCPにはチャンネルを渡さない', async (t) => {
  const cards = [];
  for (const youtubeChannel of [byId, '', undefined]) {
    const url = 'https://youtu.be/export0000' + cards.length;
    const card = await saveBookmark({ ...video, url, authorOverride: '@old', youtubeChannel }, 'new');
    t.after(() => removePosts([card.id]));
    assert.equal(card.youtubeChannel, youtubeChannel);
    const shared = sharedCard(card, { images: true, memos: true, files: true });
    assert.ok(shared && !('youtubeChannel' in shared));
    assert.equal(shared.authorOverride, '@old');
    cards.push(card);
  }
  cards.sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(parseImport(exportJSON(cards), 'json').posts, cards);
  assert.deepEqual(parseImport(exportCSV(cards), 'csv').posts, cards);

  const ids = new Set(cards.map((card) => card.id));
  const chunks: Blob[] = [];
  await writeBackup(
    async (part) => {
      chunks.push(part);
    },
    undefined,
    undefined,
    {
      articles: false,
      project: (item) => (ids.has(item.id) ? item : undefined),
    },
  );
  const entries = await readBackupSnapshot(new Blob(chunks), () => true, false);
  assert.deepEqual(
    entries.map(({ post }) => post),
    cards,
  );
});
