import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { attachmentSummary, hasDeferredImages, libraryRow } from '../src/lib/attachment-summary';
import { filterPosts } from '../src/lib/query';
import {
  listLibraryPosts,
  listLibraryRecords,
  listPosts,
  loadAttachments,
  removePosts,
  saveBookmark,
  subscribe,
  updateAnnotations,
  updateMemo,
  updateTags,
  updateTrash,
} from '../src/lib/repository';
import { attached, red, blue } from './image-fixture';
import type { Favorite } from '../src/lib/types';

test('一覧の画像を省いても、表示、検索、復元用の画像、表紙、共有範囲は変わらない', async (t) => {
  const original = await saveBookmark(
    {
      url: 'https://example.org/large-library/preview',
      title: '写真日記',
      text: '旅行',
      attachments: attached(),
    },
    'new',
  );
  t.after(() => removePosts([original.id]));
  const row = (await listLibraryPosts()).find((p) => p.id === original.id)!;
  assert.ok(hasDeferredImages(row));
  assert.ok(!('attachments' in row));
  assert.ok(!JSON.stringify(row).includes(red));
  assert.deepEqual(attachmentSummary(row), { count: 2, cover: 1, bytes: red.length + blue.length });
  assert.equal(filterPosts([row], { kind: 'image' }).length, 1);
  assert.equal(filterPosts([row], { kind: 'text' }).length, 0);
  assert.deepEqual(await loadAttachments(row), attached());
  assert.deepEqual(await loadAttachments(original), attached());
  assert.deepEqual((await listPosts()).find((p) => p.id === original.id)?.attachments, attached());
  assert.equal(libraryRow(row), row);

  await updateTrash([row], 'move');
  await assert.rejects(loadAttachments(row));
  const trashed = (await listLibraryRecords()).find((p) => p.id === original.id)!;
  assert.ok(trashed.trashedAt);
  assert.ok(!trashed.attachments);
  await updateTrash([trashed], 'restore');
  const restored = (await listLibraryPosts()).find((p) => p.id === original.id)!;
  assert.deepEqual(await loadAttachments(restored), attached());
});

test('メモやタグの部分更新では画像を保持せず、別の版や削除後の画像を返さない', async (t) => {
  const item = await saveBookmark(
    {
      url: 'https://example.org/large-library/changes',
      title: '記録',
      text: '散歩',
      attachments: attached(),
    },
    'new',
  );
  const changes: Favorite[] = [];
  const stop = subscribe((edits) => {
    const change = edits?.get(item.id);
    if (change) changes.push(change.item);
  });
  t.after(async () => {
    stop();
    await removePosts([item.id]);
  });
  await updateTags([item.id], ['春']);
  const tagged = changes[0];
  assert.ok(hasDeferredImages(tagged));
  assert.equal(tagged.attachments, undefined);
  await updateMemo(item.id, '残しておく');
  const memo = changes[1];
  await assert.rejects(loadAttachments(tagged));
  assert.deepEqual(await loadAttachments(memo), attached());
  assert.ok(hasDeferredImages(memo));

  await updateAnnotations(item.id, { attachments: { images: [{ data: red }] } });
  await assert.rejects(loadAttachments(memo));
  assert.deepEqual(await loadAttachments(changes[2]), { images: [{ data: red }] });
  await updateAnnotations(item.id, { attachments: { images: [] } });
  await assert.rejects(loadAttachments(changes[2]));
  assert.equal(attachmentSummary(changes[3]), undefined);
  assert.equal(filterPosts([changes[3]], { kind: 'image' }).length, 0);
});
