import { test } from 'node:test';
import assert from 'node:assert/strict';
import { panelPresets, presetName } from '../src/lib/panel-presets';
const row = {
  id: 'a',
  name: '仕事',
  query: '開発 -旧版',
  filters: { mode: 'social', network: 'x', tag: '資料', tags: ['資料', '日本語'] },
};
test('サイドバーの条件は種類・SNS・複数タグと明示的な検索語を復元し、他の値は持ち込まない', () => {
  assert.deepEqual(panelPresets(undefined), []);
  assert.deepEqual(
    panelPresets([{ ...row, url: 'https://example.org', filters: { ...row.filters, private: 'hidden' } }]),
    [row],
  );
  assert.equal(presetName(' ＳＮＳ   写真 '), 'SNS 写真');
});
test('破損した条件・重複・上限超過で検索対象を広げたり保存内容を上書きしない', () => {
  for (const invalid of [
    {},
    [row, row],
    [{ ...row, id: 'b' }, row],
    [{ ...row, query: 'a'.repeat(513) }],
    [{ ...row, name: '' }],
    [{ ...row, filters: { ...row.filters, network: '***' } }],
    [{ ...row, filters: { ...row.filters, tags: ['資料', ''] } }],
    Array(31).fill(row),
  ])
    assert.throws(() => panelPresets(invalid));
});
