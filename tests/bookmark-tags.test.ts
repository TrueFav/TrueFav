import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import { createBookmark } from '../src/lib/bookmark';
import { saveBookmarkForm } from '../src/lib/client';
import { filterPosts } from '../src/lib/query';
import { listPending, listPosts, removePosts, saveBookmark } from '../src/lib/repository';
import { UserError } from '../src/lib/user-error';

const page = (name: string) => ({ url: 'https://example.org/' + name, title: '記事', text: '' });

test('URL登録時のマイタグは表記をそろえ、最初の保存から検索と同期の対象にする', async (t) => {
  const draft = { ...page('article'), tags: [' カ\u3099イド ', 'ガイド', '', 'あとで読む'], memo: '参考' };
  assert.deepEqual((await createBookmark(draft)).tags, ['ガイド', 'あとで読む']);
  const saved = await saveBookmarkForm(draft, false, undefined);
  t.after(() => removePosts([saved.id]));
  assert.deepEqual(saved.tags, ['ガイド', 'あとで読む']);
  assert.equal(saved.memo, '参考');
  assert.deepEqual(filterPosts(await listPosts(), { tags: ['ガイド'] }), [saved]);
  assert.deepEqual(
    (await listPending()).find((row) => row.id === saved.id),
    saved,
  );
});

test('ファイル登録時も指定したマイタグだけを保存し、URLで保存元を絞れる', async (t) => {
  const draft = { url: 'https://drive.google.com/file/d/fixture-tags/view', title: '資料.pdf', text: '' };
  const file = await saveBookmark({ ...draft, tags: ['資料', '共有'] }, 'new');
  t.after(() => removePosts([file.id]));
  assert.deepEqual(file.tags, ['資料', '共有']);
  assert.deepEqual(filterPosts([file], { sourceSite: 'drive.google.com' }), [file]);
  assert.deepEqual(filterPosts(await listPosts(), { kind: 'files', tags: ['共有'] }), [file]);
});

test('マイタグ32個を優先し、不正なタグや上限超過はカードの書き込み前に拒否する', async (t) => {
  const input = page('limit');
  const tags = Array.from({ length: 32 }, (_, i) => 'タグ' + i);
  for (const invalid of [[...tags, '超過'], ['長'.repeat(81)]]) {
    await assert.rejects(saveBookmark({ ...input, tags: invalid }, 'new'), UserError);
    assert.ok(!(await listPending()).some((row) => row.url === input.url));
    assert.ok(!(await listPosts()).some((row) => row.url === input.url));
  }
  const saved = await saveBookmark({ ...input, tags: [...tags, 'タグ0'] }, 'new');
  t.after(() => removePosts([saved.id]));
  assert.deepEqual(saved.tags, tags);
  assert.deepEqual(filterPosts([saved], { sourceSite: 'example.org' }), [saved]);
});

test('ページからの取得はマイタグを指定せず、重複登録や内容編集でも既存タグを維持する', async (t) => {
  const capture = await saveBookmark({ ...page('capture'), tags: ['外部指定'] });
  t.after(() => removePosts([capture.id]));
  assert.deepEqual(capture.tags, []);

  const input = page('existing');
  const saved = await saveBookmark({ ...input, tags: ['保持'] }, 'new');
  t.after(() => removePosts([saved.id]));
  const changed = { ...input, text: '更新', tags: ['別のタグ'] };
  await assert.rejects(saveBookmark(changed, 'new'), UserError);
  assert.deepEqual((await saveBookmarkForm(changed, false, '')).tags, saved.tags);
  assert.deepEqual((await saveBookmark(changed)).tags, saved.tags);
});
