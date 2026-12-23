import assert from 'node:assert/strict';
import test from 'node:test';
import { createNote } from '../src/lib/note';
import { noteBacklinks } from '../src/lib/note-backlinks';

test('同じメモの複数の参照と別名を一つにまとめ、コード、画像、自己参照は含めない', async () => {
  const target = await createNote({ title: '喫茶店', memo: '[[喫茶店]]' });
  target.noteAliases = ['行きたい店'];
  target.notePath = '旅/喫茶店.md';
  const trip = await createNote({
    title: '京都旅行',
    memo: '[[喫茶店]] と [[行きたい店|候補]] と [地図](旅/喫茶店.md#地図)',
  });
  const code = await createNote({
    title: '注釈',
    memo: '`[[喫茶店]]`\n![[喫茶店]]\n<!-- [[喫茶店]] -->\n~~~\n[[喫茶店]]\n~~~',
  });
  const page = await createNote({ title: '街歩き', memo: '[朝](../旅/喫茶店.md)' });
  page.notePath = '散策/街歩き.md';
  const links = noteBacklinks([target, trip, page, code]);
  assert.equal(links.size, 1);
  assert.deepEqual(links.get(target.id), [trip, page]);
});

test('別の一覧や同名のメモには参照元を表示しない。変更後の本文を使って再計算する', async () => {
  const a = await createNote({ title: '喫茶店', memo: '朝' });
  const b = await createNote({ title: '喫茶店', memo: '夜' });
  const x = await createNote({ title: '候補', memo: '[[喫茶店]]' });
  assert.equal(noteBacklinks([x, a, b]).size, 0);
  assert.equal(noteBacklinks([b]).size, 0);
  assert.deepEqual(noteBacklinks([x, a]).get(a.id), [x]);
  assert.equal(noteBacklinks([{ ...x, memo: '今度決める' }, a]).size, 0);
});
