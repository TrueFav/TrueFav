import assert from 'node:assert/strict';
import test from 'node:test';
import { createBookmark } from '../src/lib/bookmark';
import { createNote } from '../src/lib/note';
import { noteDirectory } from '../src/lib/note-directory';

test('参照はメモの組ごとに一件。別名・相対パス・カードのメモを数え、自己参照・外部URL・コード・画像は除く', async () => {
  const a = await createNote({
    title: '旅行',
    memo: '[[旅行]] [[東京]] [[旅先]] [駅](東京.md) [[東京#カフェ]]',
  });
  const b = await createNote({
    title: '東京',
    memo: '[外部](https://example.com/) `[[旅行]]` ![[東京.jpg]] [目次](#見出し)',
  });
  b.noteAliases = ['旅先'];
  b.notePath = '旅/東京.md';
  a.notePath = '旅/旅行.md';
  const c = await createNote({ title: '日記', memo: '内容' });
  const card = await createBookmark({
    url: 'https://example.org/',
    title: '記事',
    memo: '[[旅行]]',
    text: '',
  });
  const result = noteDirectory([a, b, c, card]);
  assert.deepEqual(
    result.linked.map((r) => [r.source.id, r.destination?.id]),
    [
      [a.id, b.id],
      [card.id, a.id],
    ],
  );
  assert.deepEqual(result.missing, []);
  assert.deepEqual(
    result.noIncoming.map((r) => r.source.id),
    [c.id],
  );
  assert.deepEqual(
    result.noOutgoing.map((r) => r.source.id),
    [b.id, c.id],
  );
});

test('同名、欠落、削除済みのIDを区別する。ゴミ箱や他の一覧にある情報は表示しない', async () => {
  const source = await createNote({ title: '地図', memo: '[[本屋]] [[未作成]] [[写真]]' });
  const hidden = await createNote({ title: '写真', memo: '[[本屋]]' });
  source.noteLinks = [{ kind: 'wiki', target: '写真', id: hidden.id }];
  const destinations = await Promise.all(
    ['本屋', '本屋', '写真'].map((title) => createNote({ title, memo: '別の内容' })),
  );
  const groups = noteDirectory([source, ...destinations, { ...hidden, trashedAt: hidden.updatedAt }]);
  assert.equal(groups.linked.length, 0);
  assert.deepEqual(
    groups.missing.map((r) => [r.reference, r.missing]),
    [
      ['本屋', 'ambiguous'],
      ['未作成', 'unknown'],
      ['写真', 'unavailable'],
    ],
  );
  assert.equal(groups.noIncoming.length, 4);
  assert.equal(noteDirectory([source, hidden]).linked[0].destination?.id, hidden.id);
});
