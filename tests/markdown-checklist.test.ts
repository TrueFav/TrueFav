import assert from 'node:assert/strict';
import test from 'node:test';
import { onlyChecklistChanges, uncheckedTasks } from '../src/lib/markdown';

test('元のチェック欄だけをまとめて完了・未完了にできる。改行、絵文字、引用と字下げを保持する', () => {
  const before = '🧭\r\n- [ ] 準備\r\n  * [X] 出発\n> 10) [x] 帰宅\r+ [ ] 未変更';
  const after = '🧭\r\n- [x] 準備\r\n  * [ ] 出発\n> 10) [ ] 帰宅\r+ [ ] 未変更';
  assert.equal(onlyChecklistChanges(before, after), true);
  assert.equal(onlyChecklistChanges(after, before), true);
  assert.equal(onlyChecklistChanges('- [ ] 項目', '- [X] 項目'), true);
  assert.deepEqual(uncheckedTasks(after), [
    { label: '出発', offset: after.indexOf('[ ] 出発') + 1 },
    { label: '帰宅', offset: after.indexOf('[ ] 帰宅') + 1 },
    { label: '未変更', offset: after.indexOf('[ ] 未変更') + 1 },
  ]);
});

test('本文や書式の編集が一文字でも混ざる場合と、変更のない場合を除外する', () => {
  const before = '- [ ] 温泉\n- [x] 地図';
  for (const after of [
    before,
    '- [x] 温泉\n- [X] 地図',
    '- [x] 温泉\n- [x] 地名',
    '- [x] 温泉\r- [x] 地図',
    '- [x] 温泉\r\n- [x] 地図',
    '* [x] 温泉\n- [x] 地図',
    '- [x] 温泉\n- [x] 地図 ',
    '- [✓] 温泉\n- [x] 地図',
    '- [x] 温泉',
  ])
    assert.equal(onlyChecklistChanges(before, after), false);
  assert.equal(onlyChecklistChanges('', ''), false);
});

test('コード・コメント・メタデータ・通常の文字や不正な記法はチェック欄として扱わない', () => {
  for (const sample of [
    '```md\n- [ ] 項目\n```',
    '> ~~~\n> + [ ] 項目\n> ~~~',
    '    - [ ] 項目',
    '<!--\n- [ ] 項目\n-->',
    '---\ntags:\n- [ ] 項目\n---',
    '- 動作例 `- [ ] 項目`',
    '- [x] 項目 [ ] 例',
    '-[ ] 項目',
    '- [ ]項目',
    '[ ] 項目',
  ]) {
    const before = sample + '\n- [ ] 本物';
    const after = before.replaceAll('[ ]', '[x]');
    assert.equal(onlyChecklistChanges(before, after), false, sample);
    assert.equal(onlyChecklistChanges(after, before), false, sample);
  }
});
