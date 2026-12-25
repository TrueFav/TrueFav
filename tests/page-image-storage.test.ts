import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { readBackupSnapshot, writeBackup } from '../src/lib/backup';
import { createBookmark } from '../src/lib/bookmark';
import { SavedLinkError } from '../src/lib/saved-link';
import { sharedCard } from '../src/lib/mcp-scope';
import {
  commitReview,
  restoreBatch,
  listRecords,
  markSynced,
  mergeRemote,
  pendingIds,
  readArticleForSync,
  removePosts,
  resolveMemoConflict,
  saveBookmark,
  updateAnnotations,
  updateMemo,
  updateTrash,
  type PendingMemoConflict,
} from '../src/lib/repository';
import { fillSavedVideoThumbnail } from '../src/integrations/revisit/video';
import { exportCSV, exportJSON, parseImport } from '../src/lib/transfer';
import { UserError } from '../src/lib/user-error';
import { normalizeBookmark, normalizePost } from '../src/lib/validation';
import { attached } from './image-fixture';

const page = (name: string) => ({ url: 'https://example.org/article/' + name, title: '記事', text: '' });
const image = 'https://cdn.example.org/cover.png';
const after = (stamp: string) => new Date(Date.parse(stamp) + 1).toISOString();
const youtube = (id: string) => ({
  url: 'https://www.youtube.com/watch?v=' + id,
  title: '動画',
  text: '',
  pageImage: 'https://i.ytimg.com/vi/' + id + '/maxresdefault.jpg',
});
const nico = (id: number) => ({
  url: 'https://www.nicovideo.jp/watch/sm' + id,
  title: 'ニコニコ動画',
  text: '',
  pageImage: 'https://nicovideo.cdn.nimg.jp/thumbnails/' + id + '/' + id + '.12345678.L',
});

async function saved(id: string) {
  const item = (await listRecords()).find((row) => row.id === id);
  assert.ok(item?.kind === 'bookmark');
  return item;
}

test('共有画像の対象外のリンクや不正な画像URLでもカードは保存できる', () => {
  for (const url of [
    'https://www.youtube.com/@example',
    'https://seiga.nicovideo.jp/seiga/',
    'https://bsky.app/profile/example.org/post/abc',
    'https://drive.google.com/file/d/example/view',
    'https://www.dropbox.com/s/abc/file.pdf',
    'https://files.truefav.invalid/01234567-abcd-4abc-8123-0123456789ab',
  ]) {
    for (const pageImage of [image, '']) assert.ok(!('pageImage' in normalizeBookmark({ url, pageImage })));
  }
  for (const pageImage of ['javascript:alert(1)', 'https://localhost/x', image + '?token=private', {}])
    assert.deepEqual(normalizeBookmark({ ...page('url'), pageImage }), page('url'));
});

test('動画・静画の保存確認で照合済みのサムネイルだけを残し、明示解除を再保存や再訪で戻さない', async (t) => {
  for (const input of [
    youtube('clipA000001'),
    nico(68010001),
    {
      url: 'https://seiga.nicovideo.jp/seiga/im12345',
      title: '静画',
      text: '',
      pageImage: 'https://lohas.nicoseiga.jp/thumb/12345i',
    },
  ]) {
    const preview = () => saveBookmark(input, 'capture', undefined, 'like', undefined, true);
    const draft = await preview();
    t.after(() => removePosts([draft.id]));
    assert.ok(draft.social);
    assert.equal(draft.pageImage, input.pageImage);
    assert.ok(!(await listRecords()).some((p) => p.id === draft.id));
    await commitReview(draft, {});
    assert.equal((await saved(draft.id)).pageImage, input.pageImage);
    const omitted = await preview();
    delete omitted.pageImage;
    await commitReview(omitted, { memo: 'あとで見る' });
    assert.equal((await saved(draft.id)).pageImage, input.pageImage);
    const cleared = await saveBookmark({ ...input, pageImage: '' }, 'edit');
    assert.equal(cleared.pageImage, '');
    assert.deepEqual(await saveBookmark(input, 'capture', undefined, 'like'), cleared);
    await fillSavedVideoThumbnail(input.url, async () => assert.fail(), new AbortController().signal);
    assert.equal((await saved(draft.id)).pageImage, '');
    assert.equal((await saveBookmark(input, 'edit')).pageImage, input.pageImage);
    await commitReview({ ...(await preview()), pageImage: '' }, {});
    assert.equal((await saved(draft.id)).pageImage, '');
    for (const invalid of [image, youtube('clipA000002').pageImage, nico(68010002).pageImage]) {
      const restored = normalizePost({ ...draft, pageImage: invalid });
      assert.ok(!('pageImage' in restored));
    }
  }
  const ordinary = await saveBookmark({ ...page('extra-social'), pageImage: image });
  t.after(() => removePosts([ordinary.id]));
  const social = { network: 'additional', actions: ['like'] };
  const restored = normalizePost({ ...ordinary, social });
  assert.ok(restored.kind === 'bookmark' && restored.social?.network === social.network);
  assert.ok(!('pageImage' in restored));
});

test('再訪した動画の標準URLとShortsに一度の読み取りで補完し、未保存・別動画・二度目は書き込まない', async (t) => {
  const { url, pageImage, ...fields } = youtube('clipB000001');
  const shorts = url.replace('watch?v=', 'shorts/');
  const signal = new AbortController().signal;
  const visit = (read: () => Promise<string>) =>
    fillSavedVideoThumbnail(shorts + '?feature=test', read, signal);
  await visit(async () => assert.fail());
  const first = await saveBookmark({ ...fields, url, memo: '手動のメモ' }, 'capture', undefined, 'like');
  const draft = { ...fields, url: shorts, title: '手動のタイトル' };
  await assert.rejects(saveBookmark(draft, 'new'), SavedLinkError);
  // 旧版で既に別々に保存されていた2枚は統合せず、両方の画像を補う。
  const second = await createBookmark(draft, true);
  assert.equal((await restoreBatch([{ post: second }])).imported, 1);
  t.after(() => removePosts([first.id, second.id]));
  await markSynced(first.id, first.updatedAt);
  await markSynced(second.id, second.updatedAt);
  await visit(async () => youtube('clipB000002').pageImage);
  assert.deepEqual(await saved(first.id), first);
  assert.deepEqual(await saved(second.id), second);
  let reads = 0;
  await visit(async () => {
    reads++;
    return pageImage;
  });
  assert.equal(reads, 1);
  const pending = await pendingIds();
  for (const card of [first, second]) {
    const updated = await saved(card.id);
    assert.ok(pending.has(card.id));
    assert.ok(updated.updatedAt > card.updatedAt);
    assert.deepEqual(updated, { ...card, pageImage, updatedAt: updated.updatedAt });
  }
  await visit(async () => assert.fail());
});

test('動画の再訪中に行った変更と中断を優先し、ゴミ箱と手動添付のあるカードは読まない', async (t) => {
  const { pageImage, ...input } = nico(68010003);
  const first = await saveBookmark(input, 'capture', undefined, 'like');
  t.after(() => removePosts([first.id]));
  const controller = new AbortController();
  await fillSavedVideoThumbnail(
    input.url,
    async () => {
      controller.abort();
      return pageImage;
    },
    controller.signal,
  );
  assert.deepEqual(await saved(first.id), first);
  const visit = (read: () => Promise<string>) =>
    fillSavedVideoThumbnail(input.url + '?ref=home', read, new AbortController().signal);
  await visit(async () => {
    await updateMemo(first.id, '再訪中の編集');
    return pageImage;
  });
  const edited = await saved(first.id);
  assert.equal(edited.memo, '再訪中の編集');
  assert.equal(edited.pageImage, undefined);
  await updateTrash([edited], 'move');
  await visit(async () => assert.fail());
  await updateTrash([await saved(first.id)], 'restore');
  await updateAnnotations(first.id, { attachments: attached() });
  await visit(async () => assert.fail());
  assert.equal(
    (await saveBookmark({ ...input, pageImage }, 'capture', undefined, 'like')).pageImage,
    undefined,
  );
  await updateAnnotations(first.id, { attachments: { images: [] } });
  await visit(async () => assert.fail());
  assert.equal((await saved(first.id)).pageImage, '');
  await removePosts([first.id]);
  await visit(async () => assert.fail());
});

test('動画を再保存すると不足した画像だけが補われ、旧版との同期でもチャンネルと一緒に残る', async (t) => {
  const { pageImage, ...input } = youtube('clipC000001');
  const youtubeChannel = 'https://www.youtube.com/@example';
  const first = await saveBookmark({ ...input, youtubeChannel, title: '手動のタイトル' }, 'new');
  t.after(() => removePosts([first.id]));
  const filled = await saveBookmark({ ...input, pageImage }, 'capture', undefined, 'like');
  assert.equal(filled.pageImage, pageImage);
  assert.equal(filled.title, first.title);
  assert.equal(filled.youtubeChannel, youtubeChannel);
  await markSynced(first.id, filled.updatedAt);
  const remote = { ...filled, memo: '旧版で変更', updatedAt: after(filled.updatedAt) };
  delete remote.pageImage;
  delete remote.youtubeChannel;
  assert.ok(await mergeRemote(remote));
  const repaired = await saved(first.id);
  assert.equal(repaired.memo, remote.memo);
  assert.equal(repaired.pageImage, pageImage);
  assert.equal(repaired.youtubeChannel, youtubeChannel);
  assert.equal(await mergeRemote(remote), false);
  await markSynced(first.id, repaired.updatedAt);
  const cleared = await saveBookmark({ ...input, pageImage: '', youtubeChannel: '' }, 'edit');
  assert.ok(
    await mergeRemote(
      {
        ...repaired,
        tags: ['別端末'],
        youtubeChannel: 'https://www.youtube.com/@another',
        updatedAt: after(cleared.updatedAt),
      },
      { onConflict: () => assert.fail() },
    ),
  );
  const merged = await saved(first.id);
  assert.deepEqual(merged.tags, ['別端末']);
  assert.equal(merged.pageImage, '');
  assert.equal(merged.youtubeChannel, 'https://www.youtube.com/@another');
});

test('別端末でほぼ同時に自動補完されても、動画のサムネイルを外した操作が残る', async (t) => {
  const { pageImage, ...input } = nico(68010005);
  const first = await saveBookmark(input, 'capture', undefined, 'like');
  t.after(() => removePosts([first.id]));
  await markSynced(first.id, first.updatedAt);
  await fillSavedVideoThumbnail(input.url + '?ref=home', async () => pageImage, new AbortController().signal);
  const filled = await saved(first.id);
  assert.equal(filled.pageImage, pageImage);
  const remote = { ...first, pageImage: '', updatedAt: after(first.updatedAt) };
  assert.ok(await mergeRemote(remote, { onConflict: () => assert.fail() }));
  const merged = await saved(first.id);
  assert.equal(merged.pageImage, '');
  assert.equal(await mergeRemote(remote, { onConflict: () => assert.fail() }), false);
  await markSynced(first.id, merged.updatedAt);
  assert.ok(await mergeRemote({ ...merged, pageImage, updatedAt: after(merged.updatedAt) }));
  assert.equal((await saved(first.id)).pageImage, pageImage);
});

test('画像だけの追加・解除も保存し、メモ編集や再取得では元の指定を保つ', async (t) => {
  const input = page('capture');
  const first = await saveBookmark(input, 'new');
  t.after(() => removePosts([first.id]));
  const filled = await saveBookmark({ ...input, pageImage: image });
  assert.equal(filled.pageImage, image);
  assert.ok(filled.updatedAt > first.updatedAt);
  assert.deepEqual(await saveBookmark({ ...input, pageImage: image + '?size=2' }), filled);
  assert.equal((await saveBookmark({ ...input, memo: '読む' }, 'edit')).pageImage, image);
  const cleared = await saveBookmark({ ...input, memo: '読む', pageImage: '' }, 'edit');
  assert.equal(cleared.pageImage, '');
  assert.deepEqual(await saveBookmark({ ...input, pageImage: image }), cleared);
  assert.equal((await saved(first.id)).pageImage, '');
  assert.equal((await saveBookmark({ ...input, pageImage: image }, 'edit')).pageImage, image);
});

test('添付の表紙や最後の画像を外すと共有画像に戻らない', async (t) => {
  for (const keep of [true, false]) {
    const input = page('attachments-' + keep);
    const first = await saveBookmark({ ...input, pageImage: image, attachments: attached() }, 'new');
    t.after(() => removePosts([first.id]));
    await updateAnnotations(first.id, { attachments: { images: keep ? attached().images : [] } });
    assert.equal((await saved(first.id)).pageImage, '');
    assert.equal((await saveBookmark({ ...input, pageImage: image })).pageImage, '');
  }
});

test('最後の添付を外した同じ編集で、新たに選んだページの画像は残す', async (t) => {
  const input = page('replace-manual');
  const first = await saveBookmark({ ...input, attachments: attached() }, 'new');
  t.after(() => removePosts([first.id]));
  const edited = await saveBookmark({ ...input, attachments: { images: [] }, pageImage: image }, 'edit');
  assert.equal(edited.attachments, undefined);
  assert.equal((await saved(first.id)).pageImage, image);
});

test('確認を確定した時だけ共有画像と記事本文を保存し、古い下書きではどちらも上書きしない', async (t) => {
  const article = { text: '架空の記事本文', truncated: false };
  const input = { ...page('review'), pageImage: image };
  const preview = () => saveBookmark(input, 'capture', article, undefined, undefined, true);
  const draft = await preview();
  t.after(() => removePosts([draft.id]));
  assert.equal(await readArticleForSync(draft.id), undefined);
  assert.ok(!(await listRecords()).some((p) => p.id === draft.id));
  await commitReview(draft, {}, article);
  assert.equal((await saved(draft.id)).pageImage, image);
  assert.equal((await readArticleForSync(draft.id))?.body, article.text);
  const next = await preview();
  delete next.pageImage;
  await commitReview(next, { memo: 'あとで読む' });
  assert.equal((await saved(draft.id)).pageImage, image);
  await assert.rejects(
    commitReview({ ...next, pageImage: '' }, {}, { ...article, text: '別の本文' }),
    UserError,
  );
  assert.equal((await saved(draft.id)).pageImage, image);
  await commitReview({ ...(await preview()), pageImage: '' }, {});
  assert.equal((await saved(draft.id)).pageImage, '');
  assert.equal((await readArticleForSync(draft.id))?.body, article.text);
});

test('旧版から届くメモ更新で画像や解除指定を失わず、同じURLの新規登録には引き継がない', async (t) => {
  for (const pageImage of [image, '']) {
    const first = await saveBookmark({ ...page('sync-' + !!pageImage), pageImage });
    t.after(() => removePosts([first.id]));
    await markSynced(first.id, first.updatedAt);
    const remote = { ...first, memo: '旧版から追記', updatedAt: after(first.updatedAt) };
    delete remote.pageImage;
    assert.ok(await mergeRemote(remote));
    const repaired = await saved(first.id);
    assert.equal(repaired.pageImage, pageImage);
    assert.equal(repaired.memo, remote.memo);
    assert.equal(await mergeRemote(remote), false);
    const stamp = after(repaired.updatedAt);
    assert.ok(await mergeRemote({ ...remote, savedAt: stamp, updatedAt: stamp }));
    assert.equal((await saved(first.id)).pageImage, undefined);
  }
});

test('手元で画像を外し、別端末でタグを追加した場合はどちらも反映する', async (t) => {
  const input = page('merge');
  const first = await saveBookmark({ ...input, pageImage: image });
  t.after(() => removePosts([first.id]));
  await markSynced(first.id, first.updatedAt);
  const local = await saveBookmark({ ...input, pageImage: '' }, 'edit');
  const remote = { ...first, tags: ['あとで読む'], updatedAt: after(local.updatedAt) };
  assert.ok(await mergeRemote(remote, { onConflict: () => assert.fail() }));
  const card = await saved(first.id);
  assert.deepEqual(card.tags, remote.tags);
  assert.equal(card.pageImage, '');
});

test('メモの競合で手元を選んでも別端末で画像を外した操作を保つ', async (t) => {
  const first = await saveBookmark({ ...page('conflict'), pageImage: image });
  t.after(() => removePosts([first.id]));
  await markSynced(first.id, first.updatedAt);
  await updateMemo(first.id, '手元のメモ');
  const conflicts: PendingMemoConflict[] = [];
  const remote = { ...first, pageImage: '', memo: '別端末のメモ', updatedAt: after(first.updatedAt) };
  await mergeRemote(remote, { onConflict: (c) => conflicts.push(c) });
  assert.equal(conflicts.length, 1);
  await resolveMemoConflict(conflicts[0], 'local');
  const card = await saved(first.id);
  assert.equal(card.memo, '手元のメモ');
  assert.equal(card.pageImage, '');
});

test('共有画像の指定・解除・未設定をCSV、JSON、バックアップで区別し、MCPには渡さない', async (t) => {
  const cards = [];
  for (const pageImage of [image, '', undefined]) {
    const card = await saveBookmark({ ...page('export-' + cards.length), pageImage }, 'new');
    t.after(() => removePosts([card.id]));
    const shared = sharedCard(card, { images: true, memos: true, files: true });
    assert.ok(shared && !('pageImage' in shared));
    assert.equal(card.pageImage, pageImage);
    cards.push(card);
  }
  for (const video of [youtube('clipD000001'), { ...nico(68010004), pageImage: '' }]) {
    const card = await saveBookmark(video, 'capture', undefined, 'like');
    t.after(() => removePosts([card.id]));
    assert.equal(card.pageImage, video.pageImage);
    const shared = sharedCard(card, { images: true, memos: true, files: true });
    assert.ok(shared && !('pageImage' in shared));
    cards.push(card);
  }
  cards.sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(parseImport(exportJSON(cards), 'json').posts, cards);
  assert.deepEqual(parseImport(exportCSV(cards), 'csv').posts, cards);
  const ids = new Set(cards.map((card) => card.id));
  const parts: Blob[] = [];
  await writeBackup(
    async (part) => {
      parts.push(part);
    },
    undefined,
    undefined,
    { articles: false, project: (p) => (ids.has(p.id) ? p : undefined) },
  );
  const entries = await readBackupSnapshot(new Blob(parts), () => true, false);
  assert.deepEqual(
    entries.map(({ post }) => post),
    cards,
  );
});
