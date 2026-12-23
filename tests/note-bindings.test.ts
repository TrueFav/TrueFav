import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markdownLinks } from '../src/lib/markdown-links';
import { sharedCard } from '../src/lib/mcp-scope';
import { createNote } from '../src/lib/note';
import { readNoteLinks } from '../src/lib/note-bindings';
import { decodePack, encodePack, groupOf } from '../src/lib/packed-format';
import {
  listPending,
  listRecords,
  mergeRemote,
  removePosts,
  saveBookmark,
  saveNote,
  updateMemo,
  updateTrash,
  validatedRecord,
} from '../src/lib/repository';

const current = async (id: string) => (await listRecords()).find((post) => post.id === id)!;

test('改題、追記、旧名の再利用、ゴミ箱、復元を経ても同じメモを指す。リンクを消すと記録も外れる', async (t) => {
  const original = await saveNote({ title: '朝の散歩道', memo: '川沿い' });
  const memo = '[[朝の散歩道]] と [[朝の散歩道|出発地]] [[朝の散歩道#春]]';
  const source = await saveNote({ title: '地図', memo });
  const renamed = await saveNote({ title: '桜並木', memo: '川沿い' }, original);
  const another = await saveNote({ title: '朝の散歩道', memo: '住宅街' });
  t.after(() => removePosts([source.id, original.id, another.id]));
  assert.equal(source.noteLinks?.length, 2);
  assert.deepEqual(await current(source.id), source);
  const resolve = markdownLinks(await listRecords());
  assert.equal(resolve.details(source, original.title, 'wiki').label, renamed.title);
  assert.equal(resolve.details(source, original.title + '#春', 'wiki').label, renamed.title + '#春');
  await updateTrash([renamed], 'move');
  await updateMemo(source.id, memo + 'と追記');
  const edited = await current(source.id);
  assert.deepEqual(edited.noteLinks, source.noteLinks);
  assert.equal(markdownLinks(await listRecords())(edited, original.title, 'wiki'), undefined);
  await updateTrash([await current(renamed.id)], 'restore');
  assert.equal(markdownLinks(await listRecords())(edited, original.title, 'wiki')?.id, original.id);
  await updateMemo(source.id, '一旦解除');
  assert.equal((await current(source.id)).noteLinks, undefined);
  await updateMemo(source.id, memo);
  assert.equal((await current(source.id)).noteLinks?.[0].id, another.id);
});

test('IDがなかった従来のメモも改題前に補う。関係のないメモは更新せず、古い画面の編集から守る', async (t) => {
  const target = await saveNote({ title: '資料集A', memo: '原稿' });
  const before = await createNote({ title: '参照元', memo: '[[資料集A]] [索引](資料集A.md) [[未作成]]' });
  const unrelated = await createNote({ memo: '[[未作成]] ![[資料集A]] `[[資料集A]]`' });
  t.after(() => removePosts([target.id, before.id, unrelated.id]));
  await mergeRemote(before);
  await mergeRemote(unrelated);
  const renamed = await saveNote({ title: '資料集B', memo: '原稿' }, target);
  const fixed = await current(before.id);
  assert.equal(fixed.memo, before.memo);
  assert.deepEqual(
    fixed.noteLinks?.map((x) => x.id),
    [target.id, target.id],
  );
  assert.deepEqual(await current(unrelated.id), unrelated);
  assert.ok((await listPending()).some((post) => post.id === fixed.id));
  await assert.rejects(saveNote({ memo: '古い画面から変更' }, before));
  const again = await saveNote({ title: '資料集C', memo: '更新' }, renamed);
  assert.deepEqual(await current(before.id), fixed);
  assert.equal(markdownLinks([again])(fixed, '資料集A.md', 'markdown')?.id, target.id);
});

test('同名が複数のときはIDを推測しない。旧メモの改題前に確認できない参照も記録しない', async (t) => {
  const a = await saveNote({ title: '複数の計画案', memo: '第一案' });
  const b = await saveNote({ title: a.title, memo: '第二案' });
  const source = await saveNote({ title: '案の一覧', memo: '[[複数の計画案]] [[まだない計画案]]' });
  t.after(() => removePosts([a.id, b.id, source.id]));
  assert.equal(source.noteLinks, undefined);
  await saveNote({ title: '案の変更後', memo: a.memo! }, a);
  assert.deepEqual(await current(source.id), source);
});

test('ブックマークのメモは再取得、復元用データの検証、グループへの保存と読み込みでも参照先を保つ', async (t) => {
  const note = await saveNote({ title: '手紙の下書き', memo: '初稿' });
  const draft = { url: 'https://example.org/letter-binding', title: '手紙', text: '' };
  const card = await saveBookmark({ ...draft, memo: '[[手紙の下書き]]' }, 'new');
  t.after(() => removePosts([note.id, card.id]));
  const updated = await saveBookmark({ ...draft, text: '更新' });
  assert.deepEqual(updated.noteLinks, [{ kind: 'wiki', target: note.title, id: note.id, followTitle: true }]);
  const normalized = await validatedRecord(updated);
  assert.deepEqual(normalized.noteLinks, updated.noteLinks);
  for (const memos of [false, true]) {
    const shared = sharedCard(normalized, { memos, images: false });
    assert.ok(shared);
    assert.equal(shared.memo, memos ? updated.memo : undefined);
    assert.equal(shared.noteLinks, undefined);
    assert.ok(!JSON.stringify(shared).includes(note.id));
  }
  const name = groupOf(card.id);
  const pack = await encodePack(name, [normalized], new Map());
  assert.deepEqual((await decodePack(name, pack.text)).records.get(card.id)?.noteLinks, updated.noteLinks);
});

test('復元時に画像やコード、外部URL、無関係な名前と不正なIDを除く', () => {
  const item = { kind: 'wiki', target: '本文', id: 'web-' + '1'.repeat(64) };
  const raw = [
    item,
    { ...item, id: 'https://example.com' },
    { ...item, target: '画像' },
    { ...item, target: '例' },
    { ...item, target: '想定外' },
    { ...item, kind: 'markdown', target: 'https://example.com' },
  ];
  assert.deepEqual(readNoteLinks(raw, '[[本文]] ![[画像]] `[[例]]` [リンク](https://example.com)'), [item]);
});
