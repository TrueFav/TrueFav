import assert from 'node:assert/strict';
import test from 'node:test';
import { parseMarkdownFiles } from '../src/lib/markdown-import';
import { UserError } from '../src/lib/user-error';

const note = (name: string, body = '本文') => new File([body], name, { lastModified: 0 });

test('MarkdownのBOMと改行だけを整え、タグや内部リンク、HTMLを原文のまま残す', async () => {
  const body = [
    '---',
    'tags: [読書, 旅]',
    '---',
    '# 見出し',
    '\t[[書棚|参考]] ![[写真.jpg]] #本  ',
    '<img src="https://example.org/image"><script>1</script>',
    '',
  ].join('\n');
  const updated = '2025-04-12T12:34:56.789Z';
  const file = new File(['\uFEFF', body.replaceAll('\n', '\r\n')], '読書.記録.MD', {
    lastModified: Date.parse(updated),
  });
  const other = note('別のメモ.Markdown', '1行目\r2行目');
  assert.deepEqual(await parseMarkdownFiles([file, other]), {
    notes: [
      { title: '読書.記録', fileName: '読書.記録.MD', body, updated },
      { title: '別のメモ', fileName: '別のメモ.Markdown', body: '1行目\n2行目' },
    ],
    skipped: 0,
    oversized: 0,
  });
});

test('読めないファイル、パス、対象外の形式、改名した同期用データは件数だけを返す', async () => {
  const broken = note('途中.md');
  Object.defineProperty(broken, 'arrayBuffer', {
    value: async () => {
      throw new Error('/private/read-error');
    },
  });
  const invalid = [
    broken,
    note('../外.md'),
    note('dir\\外.md'),
    note('\u202E外.md'),
    note('.md'),
    note('空.md', '\uFEFF \n\t'),
    note('文書.md.txt'),
    note('保存.zip'),
    note('バイナリ.md', 'x\u0000z'),
    new File([Uint8Array.of(0xc3, 0x28)], '非UTF8.md'),
    note('改名.md', '{"app":"TrueFav","version":1,"format":"library"}\n'),
  ];
  const valid = note('正常.md');
  Object.defineProperty(valid, 'lastModified', { value: Number.MAX_VALUE });
  assert.deepEqual(await parseMarkdownFiles([...invalid, valid]), {
    notes: [{ title: '正常', fileName: '正常.md', body: '本文' }],
    skipped: invalid.length,
    oversized: 0,
  });
});

test('文字数の上限はUTF-8のバイト数と区別し、超えたノートは切り詰めずに除外する', async () => {
  const title = '文'.repeat(2048);
  const body = '雪'.repeat(100_000);
  const result = await parseMarkdownFiles([
    note(title + '.md', '\uFEFF' + body),
    note(title + '字.md'),
    note('超過.md', 'a'.repeat(100_001)),
    note('大きすぎる.md', body + '雪雪'),
    note('改行.md', 'a'.repeat(99_999) + '\r\n'),
  ]);
  assert.deepEqual([result.notes.length, result.skipped, result.oversized], [2, 0, 3]);
  assert.equal(result.notes[0].title, title);
  assert.equal(result.notes[0].body, body);
  assert.equal(result.notes[1].body.length, 100_000);
});

test('件数と合計サイズの上限はファイルを読み始める前に検査する', async (t) => {
  const first = note('最初.md', 'A');
  const read = t.mock.method(first, 'arrayBuffer');
  const huge = Object.defineProperty(note('大容量.md'), 'size', { value: 50_000_000 });
  await assert.rejects(parseMarkdownFiles(Array(1001).fill(first)), UserError);
  await assert.rejects(parseMarkdownFiles([first, huge]), UserError);
  assert.equal(read.mock.callCount(), 0);
  assert.deepEqual(await parseMarkdownFiles([huge]), { notes: [], skipped: 0, oversized: 1 });
  assert.deepEqual(await parseMarkdownFiles(Array(1000).fill(note('対象外.txt'))), {
    notes: [],
    skipped: 1000,
    oversized: 0,
  });
});
