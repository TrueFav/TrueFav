import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { attached } from './image-fixture';
import { currentLanguage, setLanguage, uiText } from '../src/lib/i18n';
import { filterPosts } from '../src/lib/query';
import { normalizePost } from '../src/lib/validation';
import { exportJSON, exportCSV } from '../src/lib/transfer';
import { writeBackup } from '../src/lib/backup';
import {
  articleSnapshot,
  expiredInTrash,
  listPending,
  listPosts,
  listRecords,
  markSynced,
  mergeRemote,
  readArticleBodies,
  saveBookmark,
  savePost,
  TRASH_TTL,
  updateMemo,
  updateTags,
  updateTrash,
} from '../src/lib/repository';
import type { Favorite } from '../src/lib/types';

async function get(id: string) {
  const item = (await listRecords()).find((p) => p.id === id);
  assert.ok(item);
  return item;
}

test('trash hides a card from queries and exports, and restores its memo, tags, images and article', async () => {
  const draft = {
    url: 'https://trash.example/secret',
    title: '秘密の資料',
    text: '概要',
    attachments: attached(),
  };
  const { id } = await saveBookmark(draft, 'capture', { text: '検索用の本文', truncated: false });
  await updateMemo(id, '個人メモ');
  await updateTags([id], ['資料']);
  const saved = await get(id);
  const now = Date.now();
  await markSynced(id, saved.updatedAt);
  assert.equal(await updateTrash([saved, saved], 'move', now), 1);
  const removed = await get(id);
  assert.ok(!removed.deletedAt && removed.trashedAt);
  assert.equal(normalizePost(removed).trashedAt, removed.trashedAt);
  assert.ok((await listPending()).some((p) => p.id === id && p.trashedAt));
  assert.ok(!(await listPosts()).some((p) => p.id === id));
  assert.deepEqual(filterPosts([removed], {}), []);
  assert.ok(!exportJSON([removed]).includes('秘密の資料'));
  assert.ok(!exportCSV([removed]).includes('秘密の資料'));
  const chunks: Blob[] = [];
  await writeBackup(async (blob) => {
    chunks.push(blob);
  });
  assert.ok(!(await new Blob(chunks).text()).includes(id));
  await assert.rejects(saveBookmark(draft), /ゴミ箱|trash/i);
  assert.equal(await mergeRemote(saved), false);
  const deadline = now + TRASH_TTL;
  assert.equal(expiredInTrash(removed, deadline - 1), false);
  assert.equal(await updateTrash([removed], 'expire', deadline - 1), 0);
  assert.equal(await updateTrash([removed], 'restore', deadline - 1), 1);
  const restored = await get(id);
  assert.equal(restored.trashedAt, undefined);
  assert.equal(restored.savedAt, saved.savedAt);
  assert.equal(restored.memo, saved.memo);
  assert.deepEqual(restored.tags, saved.tags);
  assert.deepEqual(restored.attachments, draft.attachments);
  assert.ok((await readArticleBodies([id]))[0]);
  assert.equal(await updateTrash([removed], 'purge'), 0);
  await updateTrash([restored], 'move', now);
  const refetched = await get(id);
  assert.equal(await updateTrash([removed], 'purge'), 0);
  assert.equal(expiredInTrash(refetched, deadline), true);
  assert.equal(await updateTrash([refetched], 'restore', deadline), 0);
  assert.equal(await updateTrash([refetched], 'expire', deadline), 1);
  const marker = await get(id);
  assert.ok(marker.purged && marker.deletedAt);
  assert.deepEqual(normalizePost(marker), marker);
  assert.doesNotMatch(JSON.stringify(marker), /資料|個人メモ|trash.example|attachments|概要/);
  assert.equal((await readArticleBodies([id]))[0], undefined);
  assert.equal(await mergeRemote(refetched), false);
  assert.equal(
    await mergeRemote({
      ...marker,
      deletedAt: '2099-01-01T00:00:00.000Z',
      updatedAt: '2099-01-01T00:00:00.000Z',
    }),
    true,
  );
});
test('古い端末での期限切れを取り消すのは、同期前に新しい版を確認できた場合だけ', async (t) => {
  const start = Date.now() - TRASH_TTL * 2;
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const draft = { url: 'https://trash.example/no-body', title: '資料', text: '' };
  const page = await saveBookmark(draft, 'capture', { text: '消した本文', truncated: false });
  await saveBookmark(draft, 'capture', null);
  const removed = (await articleSnapshot()).get(page.id);
  assert.equal(removed?.digest, null);
  const manual = await saveBookmark({ ...draft, url: 'https://trash.example/manual' });
  const confirmed = await saveBookmark({ ...draft, url: 'https://trash.example/confirmed' });
  assert.equal(await updateTrash([page, manual, confirmed], 'move'), 3);
  const trash = await get(page.id);
  t.mock.timers.reset();

  const restored = (item: Favorite) => ({ ...item, updatedAt: new Date(start + 10_000).toISOString() });
  await updateTrash([trash, await get(confirmed.id)], 'expire');
  await updateTrash([await get(manual.id)], 'purge');
  const marker = await get(confirmed.id);
  await markSynced(marker.id, marker.updatedAt);
  assert.equal(await mergeRemote({ ...page, updatedAt: trash.updatedAt }), false, '同時刻なら削除を優先');
  assert.equal(await mergeRemote(restored(manual)), false, '手動の完全削除を取り消さない');
  assert.equal(await mergeRemote(restored(confirmed)), false, '同期済みの完全削除を取り消さない');
  assert.equal(await mergeRemote(restored(page)), true);
  assert.deepEqual((await articleSnapshot()).get(page.id), removed, '個別に削除した本文を復元しない');
});
test('remote trash and manual permanent removal of an X post preserve only a deletion marker', async () => {
  const post = await savePost({
    kind: 'post',
    id: '311888674094235',
    source: 'like',
    text: '隠す本文',
    links: [],
    media: [],
    url: 'https://x.com/hidden/status/311888674094235',
    author: { name: '隠す名前', handle: 'hidden' },
    postedAt: null,
  });
  const future = new Date(Date.now() + 10000).toISOString();
  assert.equal(await mergeRemote({ ...post, trashedAt: future, updatedAt: future }), true);
  const item = await get(post.id);
  assert.equal(item.trashedAt, future);
  assert.equal(await updateTrash([item], 'purge'), 1);
  const marker = await get(post.id);
  assert.ok(marker.purged && marker.updatedAt > future);
  assert.doesNotMatch(JSON.stringify(marker), /隠す|hidden/);
  assert.equal(await mergeRemote(item), false);
});
test('the repeated search cache follows item revisions', async () => {
  const page = await saveBookmark({ url: 'https://cache.example/a', title: 'Example', text: '概要' });
  const cache = new WeakMap<Favorite, string>();
  const find = (p: Favorite) => filterPosts([p], { text: 'NewMemo' }, undefined, undefined, cache);
  assert.equal(find(page).length, 0);
  await updateMemo(page.id, 'newMEMO');
  assert.equal(find(await get(page.id)).length, 1);
});
test('display languages preserve literal user input and can reorder placeholders', () => {
  const saved = currentLanguage();
  try {
    setLanguage('en');
    setLanguage('invalid');
    assert.equal(uiText('{0}の{1}', '{1} by {0}', '{1}さん', 'Photo'), 'Photo by {1}さん');
    setLanguage('ja');
    assert.equal(uiText('{0}の{1}', '{1} by {0}', 'A', '写真'), 'Aの写真');
  } finally {
    setLanguage(saved);
  }
});
