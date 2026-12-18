import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { readBackupSnapshot, writeBackup } from '../src/lib/backup';
import { sharedCard } from '../src/lib/mcp-scope';
import {
  commitReview,
  listRecords,
  markSynced,
  mergeRemote,
  readArticleForSync,
  removePosts,
  resolveMemoConflict,
  saveBookmark,
  updateAnnotations,
  updateMemo,
  type PendingMemoConflict,
} from '../src/lib/repository';
import { exportCSV, exportJSON, parseImport } from '../src/lib/transfer';
import { UserError } from '../src/lib/user-error';
import { normalizeBookmark } from '../src/lib/validation';
import { attached } from './image-fixture';

const page = (name: string) => ({ url: 'https://example.org/article/' + name, title: '記事', text: '' });
const image = 'https://cdn.example.org/cover.png';
const after = (stamp: string) => new Date(Date.parse(stamp) + 1).toISOString();

async function saved(id: string) {
  const item = (await listRecords()).find((row) => row.id === id);
  assert.ok(item?.kind === 'bookmark');
  return item;
}

test('共有画像の対象外のリンクや不正な画像URLでもカードは保存できる', () => {
  for (const url of [
    'https://www.youtube.com/watch?v=abcdefghijk',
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
