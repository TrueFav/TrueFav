import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { runInNewContext } from 'node:vm';
import { Window } from 'happy-dom';
import { markdownReferences, markdownScript, renderMarkdown, type MarkdownTable } from '../src/lib/markdown';
import { parseTablePaste, serializeMarkdownTable } from '../src/lib/markdown-table';

function setup(t: TestContext) {
  const window = new Window();
  t.after(() => window.happyDOM.close());
  const document = window.document as unknown as Document;
  return (source: string) => {
    const tables: MarkdownTable[] = [];
    const view = renderMarkdown(source, {
      document,
      resolveLink: () => () => {},
      onTable(table, info) {
        assert.equal(table.tagName, 'TABLE');
        assert.equal(table.parentElement?.className, 'markdown-table');
        assert.equal(table.querySelectorAll('tr').length, info.rows.length);
        tables.push(info);
      },
    });
    return { document, tables, view };
  };
}

test('前後に他の本文と表があっても、編集する表の行頭から改行直前までだけを置換できる', (t) => {
  const render = setup(t);
  const before = '📚 記録\r\n\r\n';
  const first = [
    '  | 品名 | メモ | 個数 |',
    '  | :-- | :-: | --: |',
    '  |  **ペン** | [[文具|一覧]] | 2 |',
    '  | A\\|B | `x|y` |  |',
  ].join('\r\n');
  const second = '名前 | 補足\n---|---\n次 | 項目';
  const after = '\r\n> 表の外 | 引用\r\n\r\n' + second;
  const { tables, view } = render(before + first + after);
  assert.equal(tables.length, 2);
  assert.equal(view.querySelector('blockquote')?.textContent, '表の外 | 引用');
  assert.deepEqual(tables[0], {
    start: before.length,
    end: before.length + first.length,
    align: ['left', 'center', 'right'],
    rows: [
      ['品名', 'メモ', '個数'],
      ['**ペン**', '[[文具|一覧]]', '2'],
      ['A\\|B', '`x|y`', ''],
    ],
  });
  const original = before + first + after;
  assert.equal(original.slice(tables[1].start, tables[1].end), second);
  const info = tables[0];
  info.rows[2][2] = '4';
  const replacement = serializeMarkdownTable(info, original.slice(info.start, info.end));
  assert.equal(
    replacement,
    [
      '  | 品名 | メモ | 個数 |',
      '  | --- | :---: | ---: |',
      '  | **ペン** | [[文具|一覧]] | 2 |',
      '  | A\\|B | `x|y` | 4 |',
    ].join('\r\n'),
  );
  const next = original.slice(0, info.start) + replacement + original.slice(info.end);
  assert.equal(next, before + replacement + after);
  assert.deepEqual(render(next).tables[0].rows, info.rows);
});

test('セル内の縦線を一度だけ保護し、コード・内部リンク・元からあるエスケープを保つ', (t) => {
  const render = setup(t);
  const info: Pick<MarkdownTable, 'rows' | 'align'> = {
    align: ['left', 'center', 'right'],
    rows: [
      ['1', '2', '3'],
      [' A|B ', 'A\\|B', 'A\\\\|B'],
      ['`a|b`', '``a`|b``', '[[資料|別名]]'],
      ['[[図\\|名称]]', '![[画像.webp|55]]', '**太字**\r\n次'],
    ],
  };
  const source = serializeMarkdownTable(info);
  const { tables, view } = render(source);
  assert.equal(tables.length, 1);
  assert.deepEqual(tables[0].rows, [
    ['1', '2', '3'],
    ['A\\|B', 'A\\|B', 'A\\\\\\|B'],
    ['`a|b`', '``a`|b``', '[[資料|別名]]'],
    ['[[図\\|名称]]', '![[画像.webp|55]]', '**太字** 次'],
  ]);
  assert.equal(serializeMarkdownTable(tables[0]), source);
  assert.equal(view.querySelectorAll('td').length, 9);
  assert.deepEqual(
    [...view.querySelectorAll('code')].map((e) => e.textContent),
    ['a|b', 'a`|b'],
  );
  assert.deepEqual(
    [...view.querySelectorAll('button')].map((e) => e.textContent),
    ['別名', '名称'],
  );
  assert.deepEqual(
    markdownReferences(source).map((ref) => source.slice(ref.start, ref.end)),
    ['資料', '図', '画像.webp'],
  );
});

test('セル内の未完の記法が隣のセルまで飲み込まず、単独で問題のない記号はそのまま残す', (t) => {
  const render = setup(t);
  const rows = [
    ['名前', '値'],
    ['`', '`a|b`'],
    ['[[', '続き]]'],
    ['`未完', '本文'],
  ];
  const text = serializeMarkdownTable({ rows, align: ['left', 'right'] });
  const { tables, view } = render(text);
  assert.deepEqual(tables[0].rows, [rows[0], ['\\`', '`a|b`'], ['\\[[', '続き]]'], rows[3]]);
  assert.equal(view.querySelector('td code')?.textContent, 'a|b');
  assert.equal(serializeMarkdownTable(tables[0]), text);
});

test('見出しだけの表、最後の空セル、列数が異なる行はデータを落とさず扱う', (t) => {
  const render = setup(t);
  const { tables } = render('|見出し|\n|:--:|\n\n|A|B|\n|---|---:|\n|短い|\n|a|b|c|\n|a||');
  assert.deepEqual(tables[0].rows, [['見出し']]);
  assert.deepEqual(tables[0].align, ['center']);
  assert.deepEqual(tables[1].rows, [
    ['A', 'B', ''],
    ['短い', '', ''],
    ['a', 'b', 'c'],
    ['a', '', ''],
  ]);
  assert.deepEqual(tables[1].align, ['left', 'right', 'left']);
  assert.deepEqual(render(serializeMarkdownTable(tables[1])).tables[0].rows, tables[1].rows);
  assert.equal(serializeMarkdownTable({ rows: [], align: [] }), '');
});

test('表計算の引用付きTSVは、セル内改行だけを空白にし、ゼロ・タブ・空欄・入力した式を残す', () => {
  const text =
    '商品\tメモ\t数量\t備考\r\n001\t"先頭\r\n次の行"\t=1+2\t\r\n"タブ\t入り"\t"二重""引用"\t\t末尾\r\n';
  assert.deepEqual(parseTablePaste(text), [
    ['商品', 'メモ', '数量', '備考'],
    ['001', '先頭 次の行', '=1+2', ''],
    ['タブ\t入り', '二重"引用', '', '末尾'],
  ]);
  assert.deepEqual(parseTablePaste('A\rB\r\rC\r'), [['A'], ['B'], [''], ['C']]);
  assert.deepEqual(parseTablePaste('a,b\t\n'), [['a,b', '']]);
  assert.deepEqual(parseTablePaste('\t\t'), [['', '', '']]);
  assert.deepEqual(parseTablePaste(''), []);
  assert.deepEqual(parseTablePaste('"閉じ忘れ\t隣のセル'), [['"閉じ忘れ', '隣のセル']]);
});

test('コード例・引用・描画上限に達した表は編集対象にしない', (t) => {
  const render = setup(t);
  const table = '|A|B|\n|---|---|\n|値|項目|';
  const quoted = table
    .split('\n')
    .map((line) => '> ' + line)
    .join('\n');
  const source = ['```md', table, '```', '', quoted, '', '    |A|B|', '    |---|---|', '', table].join('\n');
  assert.equal(render(source).tables.length, 1);
  const partial = table + '\n|x|y|'.repeat(3500);
  assert.equal(render(partial).tables.length, 0);
  const uneven = table + '\n|' + '値|'.repeat(200) + '\n|1|'.repeat(40);
  assert.equal(render(uneven).tables.length, 0);
});

test('貼り付けた HTML や外部画像を実行・取得せず、オフラインと通常表示で編集用UIを作らない', (t) => {
  const render = setup(t);
  const rows = parseTablePaste(
    '項目\t本文\n画像\t![画像](https://example.test/img)\n記号\t<script>0</script> | 値',
  );
  const source = serializeMarkdownTable({ rows, align: ['left', 'right'] });
  const { document, view } = render(source);
  assert.equal(view.querySelector('script,img,[src],button,input,[contenteditable]'), null);
  assert.match(view.textContent, /<script>0<\/script> \| 値/);
  const offline: typeof renderMarkdown = runInNewContext(markdownScript + '\nrenderMarkdown', {
    document,
    URL,
  });
  const normal = renderMarkdown(source, { document });
  assert.equal(view.outerHTML, normal.outerHTML);
  assert.equal(offline(source).outerHTML, normal.outerHTML);
});
