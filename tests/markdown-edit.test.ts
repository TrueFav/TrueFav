import assert from 'node:assert/strict';
import test from 'node:test';
import {
  continueMarkdownList,
  formatMarkdown,
  type MarkdownEdit,
  type MarkdownFormat,
} from '../src/lib/markdown-edit';

function apply(source: string, edit?: MarkdownEdit) {
  assert.ok(edit);
  const text = source.slice(0, edit.start) + edit.text + source.slice(edit.end);
  assert.ok(edit.from >= 0 && edit.from <= edit.to && edit.to <= text.length);
  return [text, text.slice(edit.from, edit.to)];
}

function format(kind: MarkdownFormat, source: string, start = 0, end = source.length) {
  return apply(source, formatMarkdown(kind, source, start, end, 'リンク名'));
}

test('箇条書き・引用・チェック・番号の記号を引き継ぎ、空の項目ではリストを抜ける', () => {
  for (const [before, after] of [
    ['- 青', '- 青\n- '],
    ['* [x] 完了', '* [x] 完了\n* [ ] '],
    ['>   09) [X] 完了', '>   09) [X] 完了\n>   10) [ ] '],
    ['- 親\n    + 子', '- 親\n    + 子\n    + '],
    ['1. 甲\n2. ', '1. 甲\n'],
    ['- [ ] ', ''],
    ['> - [x] ', '> '],
    ['~~~/\n- 例\n~~~\n- 続き', '~~~/\n- 例\n~~~\n- 続き\n- '],
  ])
    assert.deepEqual(apply(before, continueMarkdownList(before, before.length)), [after, '']);
  assert.deepEqual(apply('3. 青空', continueMarkdownList('3. 青空', 4)), ['3. 青\n4. 空', '']);
});

test('コードの中・水平線・番号上限・本文中のハイフンは通常の改行に任せる', () => {
  for (const text of [
    '普通の - 文',
    '---',
    '* * *',
    '- - -',
    '999999999. 最後',
    '1000000000. 長い',
    '```txt\n- サンプル',
    '````\n```\n- 例',
    '> ~~~\n> - 例',
    '    - 字下げ',
    '本文\n\n    code\n    - 例',
  ])
    assert.equal(continueMarkdownList(text, text.length), undefined, text);
  assert.equal(continueMarkdownList('- 項目', 1), undefined);
});

test('行の書式は選択範囲の行だけを対象にし、チェック・番号・見出しを切り替えられる', () => {
  const source = '上\nひとつ\nふたつ\n下';
  const end = source.indexOf('下');
  assert.deepEqual(format('number', source, 2, end), [
    '上\n1. ひとつ\n2. ふたつ\n下',
    '1. ひとつ\n2. ふたつ',
  ]);
  assert.equal(format('check', '- 甲\n- 乙')[0], '- [ ] 甲\n- [ ] 乙');
  assert.equal(format('check', '- [x] 甲\n- [ ] 乙')[0], '甲\n乙');
  assert.equal(format('heading', '先頭\n次', 1, 1)[0], '# 先頭\n次');
  assert.equal(format('bullet', '甲\n\n乙')[0], '- 甲\n\n- 乙');
});

test('太字・斜体・コードは選択中の文字を残し、リンクでは次に入力する欄を選ぶ', () => {
  assert.deepEqual(format('bold', '  青空  '), ['  **青空**  ', '青空']);
  assert.deepEqual(format('bold', '**青空**', 2, 4), ['青空', '青空']);
  assert.deepEqual(format('italic', '**青空**', 2, 4), ['***青空***', '青空']);
  assert.deepEqual(format('code', 'a`b'), ['``a`b``', 'a`b']);
  assert.deepEqual(format('code', '例\n```'), ['````\n例\n```\n````', '例\n```']);
  assert.deepEqual(format('link', '散歩'), ['[散歩](https://)', 'https://']);
  assert.deepEqual(format('link', 'https://example.org'), ['[リンク名](https://example.org)', 'リンク名']);
  assert.equal(formatMarkdown('link', '別\n行', 0, 3, '名前'), undefined);
  assert.deepEqual(formatMarkdown('bold', '', 0, 0, '名前'), {
    start: 0,
    end: 0,
    text: '****',
    from: 2,
    to: 2,
  });
});
