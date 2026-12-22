import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import { bookmarkSearchText } from '../src/lib/query';
import { markdownLinks } from '../src/lib/markdown-links';
import { normalizePost } from '../src/lib/validation';
import { createNote } from '../src/lib/note';
import {
  saveNote,
  saveBookmark,
  listPosts,
  updateMemo,
  updateAnnotations,
  MemoConflictError,
} from '../src/lib/repository';
import { backupBlob, restoreBackup } from '../src/lib/backup';

async function fresh() {
  assert.equal(indexedDB, memory);
  await new Promise<void>((done, fail) => {
    const req = memory.deleteDatabase('truefav');
    req.onsuccess = () => done();
    req.onerror = () => fail(req.error);
  });
}

test('単独メモの先頭のインデント、行末の空白、相対パス、別名を保持する', async () => {
  await fresh();
  const input = { title: '作例', memo: '    hello\n\n- [ ] 準備  \n' };
  const post = await saveNote(input);
  assert.equal(post.memo, input.memo);
  const hydrated = normalizePost({ ...post, notePath: '週末/作例.md', noteAliases: ['予定', '予定'] });
  assert.equal(hydrated.notePath, '週末/作例.md');
  assert.deepEqual(hydrated.noteAliases, ['予定']);
  for (const bad of ['../outside.md', '/outside.md', 'C:/secret.md', 'a//b.md', 'a/../b.md', 'a\\b.md'])
    assert.throws(() => normalizePost({ ...post, notePath: bad }));
  assert.deepEqual(await saveNote(input, post), post);
  const changed = await saveNote({ ...input, memo: input.memo.trim() }, post);
  assert.equal(changed.memo, input.memo.trim());
  assert.notEqual(changed.updatedAt, post.updatedAt);
  await saveNote(input, changed);
  await assert.rejects(saveNote({ memo: '   \n' }));
  const { file } = await backupBlob();
  const before = await listPosts();
  await fresh();
  await restoreBackup(file);
  assert.deepEqual(await listPosts(), before);
  await fresh();
});

test('カードのメモの字下げや改行を再保存・競合時にも維持し、空白だけなら消去する', async () => {
  await fresh();
  const input = { url: 'https://example.org/guide', text: '', title: '記事', memo: '    **test**  \n' };
  await saveBookmark(input, 'new');
  const get = async () => (await listPosts())[0];
  const post = await get();
  assert.equal(post.memo, input.memo);
  await saveBookmark({ ...input, memo: undefined }, 'capture');
  assert.equal((await get()).memo, input.memo);
  await updateAnnotations(post.id, { tags: ['check'] });
  assert.equal((await get()).memo, input.memo);
  await updateMemo(post.id, '**new**', input.memo);
  await assert.rejects(updateMemo(post.id, '**wrong**', input.memo), MemoConflictError);
  assert.equal((await get()).memo, '**new**');
  const code = '    sample  \n';
  await updateMemo(post.id, code, '**new**');
  await saveBookmark({ ...input, title: '改題' }, 'edit', undefined, undefined, undefined, false, input.memo);
  assert.equal((await get()).memo, code);
  await assert.rejects(updateMemo(post.id, '変更', code.trim()), MemoConflictError);
  await updateMemo(post.id, '変更', code);
  assert.equal((await get()).memo, '変更');
  await updateMemo(post.id, ' \n\t', '変更');
  assert.equal((await get()).memo, undefined);
  await fresh();
});

test('内部リンクは相対パスと別名で解決し、同名の候補や外部URLへ勝手に移動しない', async () => {
  const a = {
    ...(await createNote({ memo: 'a', title: '予定' })),
    notePath: '京都/予定.md',
    noteAliases: ['散歩'],
  };
  const b = { ...(await createNote({ memo: 'b', title: '予定' })), notePath: '東京/予定.md' };
  const here = { ...(await createNote({ memo: 'c', title: '候補' })), notePath: '京都/候補.md' };
  const other = await createNote({ memo: 'd', title: '他' });
  assert.match(bookmarkSearchText(a), /京都\/予定/);
  assert.match(bookmarkSearchText(a), /散歩/);
  const lookup = markdownLinks([a, b, here, other]);
  assert.equal(lookup(here, '予定#朝', 'wiki'), a);
  assert.equal(lookup(here, '../東京/予定.md', 'markdown'), b);
  assert.equal(lookup(here, encodeURIComponent('予定') + '.md', 'markdown'), a);
  assert.equal(lookup(b, '候補.md', 'markdown'), undefined);
  assert.equal(lookup(b, '候補', 'wiki'), here);
  assert.equal(lookup(other, '散歩', 'wiki'), a);
  assert.equal(lookup(other, '予定', 'wiki'), undefined);
  assert.equal(lookup(other, '../京都/予定', 'wiki'), undefined);
  assert.equal(lookup(other, 'file:///京都/予定', 'markdown'), undefined);
  assert.equal(lookup(other, 'https://example.org/予定', 'markdown'), undefined);
});
