import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setSelectedPins } from '../src/lib/pins';
import {
  listCardPins,
  listRecords,
  saveNote,
  updateMemo,
  updateTrash,
  removePosts,
  undoMigration,
} from '../src/lib/repository';
import { highlightRanges, matchedExcerpt } from '../src/lib/search-context';

test('複数のカードをまとめて固定。再作成されたカードが含まれる場合は全件を中止する', async (t) => {
  const first = await saveNote({ memo: '地図' });
  const next = await saveNote({ memo: '経路' });
  const last = await saveNote({ memo: '時刻' });
  const ids = [first.id, next.id, last.id];
  const own = async () => (await listCardPins()).filter((id) => ids.includes(id));
  t.after(() => removePosts(ids));
  assert.equal(await setSelectedPins([first, first], true), 1);
  assert.equal(await setSelectedPins([first, next, next], true), 1);
  assert.deepEqual(await own(), [next.id, first.id]);
  assert.equal(await setSelectedPins([first, next], true), 0);
  assert.deepEqual(await own(), [next.id, first.id]);
  await assert.rejects(setSelectedPins([last, { ...next, savedAt: '2000-01-01T00:00:00Z' }], true));
  assert.deepEqual(await own(), [next.id, first.id]);
  await updateTrash([last], 'move');
  await assert.rejects(setSelectedPins([first, last], false));
  assert.equal(await setSelectedPins([next, first], false), 2);
  assert.deepEqual(await own(), []);
});

test('保存直後の取り消しは新しく保存したままのカードに限定される', async (t) => {
  const card = await saveNote({ memo: 'draft' });
  const changed = await saveNote({ memo: 'original' });
  t.after(() => removePosts([card.id, changed.id]));
  await updateMemo(changed.id, 'edited elsewhere', 'original');
  assert.equal(await undoMigration([changed]), 0);
  assert.equal(await undoMigration([card]), 1);
  assert.equal(await undoMigration([card]), 0);
  const records = await listRecords();
  assert.ok(records.find((item) => item.id === card.id)?.trashedAt);
  assert.equal(records.find((item) => item.id === changed.id)?.memo, 'edited elsewhere');
});

test('検索抜粋は一致した箇所を中心にし、正規化前の文字や除外語の指定を保つ', () => {
  const source = '🌸'.repeat(250) + 'Ｌａｔｔｅと㌔の店' + '🌳'.repeat(300);
  assert.equal(matchedExcerpt(source, '-店'), undefined);
  assert.equal(
    matchedExcerpt(source, '-Latte "キロ"'),
    '…' + '🌸'.repeat(12) + 'Ｌａｔｔｅと㌔の店' + '🌳'.repeat(110) + '…',
  );
  assert.deepEqual(highlightRanges('㌔とＬａｔｔｅ', 'キロ latte -と'), [
    { start: 0, end: 1 },
    { start: 2, end: 7 },
  ]);
  assert.equal(matchedExcerpt('読書', '散歩'), undefined);
});
