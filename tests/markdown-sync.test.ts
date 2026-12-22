import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import 'fake-indexeddb/auto';
import { createNote } from '../src/lib/note';
import {
  listRecords,
  mergeRemote,
  removePosts,
  resolveMemoConflict,
  saveNote,
  type PendingMemoConflict,
} from '../src/lib/repository';
import type { Bookmark } from '../src/lib/types';
import { normalizePost } from '../src/lib/validation';
import { red } from './image-fixture';

const next = (item: Bookmark) => new Date(Date.parse(item.updatedAt) + 1).toISOString();
const markdown = { memo: '    sample\n\n![[図.png]]  \n' };

async function fixture(t: TestContext) {
  const base = {
    ...(await createNote({
      title: '例',
      memo: '**例**',
      tags: ['資料', 'AI用'],
    })),
    notePath: '文書/例.md',
    noteAliases: ['作例'],
    attachments: { images: [{ data: red, source: '図.png' }] },
  };
  await mergeRemote(base);
  t.after(() => removePosts([base.id]));
  const conflicts: PendingMemoConflict[] = [];
  const receive = (remote: Bookmark) => mergeRemote(remote, { onConflict: (c) => conflicts.push(c) });
  const current = async () => {
    const item = (await listRecords()).find((post) => post.id === base.id);
    assert.ok(item?.kind === 'bookmark');
    assert.equal(item.notePath, base.notePath);
    assert.deepEqual(item.noteAliases, base.noteAliases);
    assert.deepEqual(item.attachments, base.attachments);
    assert.equal(normalizePost(item).memo, item.memo);
    return item;
  };
  return { base, conflicts, receive, current };
}

test('字下げと末尾改行を含む本文を採用し、もう一方の改題を残す', async (t) => {
  for (const editHere of [true, false]) {
    const { base, receive, current, conflicts } = await fixture(t);
    const rename = { title: '改題', memo: base.memo! };
    const local = await saveNote(editHere ? markdown : rename, base);
    const remote = { ...base, ...(editHere ? rename : markdown), updatedAt: next(local) };
    assert.equal(await receive(remote), true);
    const merged = await current();
    assert.equal(merged.title, rename.title);
    assert.equal(merged.memo, markdown.memo);
    assert.equal(await receive(remote), false);
    assert.deepEqual(await current(), merged);
    assert.deepEqual(conflicts, []);
  }
});

test('字下げだけの変更と行末だけの変更を異なる編集として比較する', async (t) => {
  const { base, receive, current, conflicts } = await fixture(t);
  const local = await saveNote({ memo: '    ' + base.memo }, base);
  const remote = { ...base, memo: base.memo + '  \n', updatedAt: next(local) };
  assert.equal(await receive(remote), false);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].localMemo, local.memo);
  assert.equal(conflicts[0].remoteMemo, remote.memo);
  await resolveMemoConflict(conflicts[0], 'remote');
  assert.equal((await current()).memo, remote.memo);
});

test('競合で選んだ本文を原文のまま保持し、解除した共有タグを復活させない', async (t) => {
  for (const markdownHere of [true, false]) {
    for (const choice of ['local', 'remote'] as const) {
      const { base, receive, current, conflicts } = await fixture(t);
      const plain = { memo: '文章' };
      const local = await saveNote(markdownHere ? markdown : plain, base);
      const remote = {
        ...base,
        ...(markdownHere ? plain : markdown),
        tags: ['資料'],
        updatedAt: next(local),
      };
      await receive(remote);
      assert.equal(conflicts.length, 1);
      await resolveMemoConflict(conflicts[0], choice);
      const selected = choice === 'local' ? local : remote;
      const merged = await current();
      assert.equal(merged.memo, selected.memo);
      assert.deepEqual(merged.tags, ['資料']);
      assert.equal(await receive(remote), false);
      assert.deepEqual(await current(), merged);
      assert.equal(conflicts.length, 1);
    }
  }
});
