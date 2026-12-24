import assert from 'node:assert/strict';
import test from 'node:test';
import { markdownProperties, parseMarkdownFiles } from '../src/lib/markdown-import';
import { UserError } from '../src/lib/user-error';

const note = (name: string, body = '本文') => new File([body], name, { lastModified: 0 });

const pageId = 'a1b2c3d4e5f64789abcdef1234567890';

test('先頭のプロパティからタグと別名だけを拾い、コメントや参照、制御文字、壊れた配列は読まない', () => {
  const body = [
    '---',
    'tags: [旅, "#旅/山", 旅, "New York"] # 行末',
    'aliases:',
    '  - "風, 空"',
    "  - 'It''s blue'",
    '  - "風, 空"',
    '  - "\\u202e反転"',
    '  - ' + '長'.repeat(257),
    'alias: [未完',
    'tag: *別名',
    'tags: #AI',
    'alias: [#注記]',
    'tags:',
    '  - #共有',
    'description:',
    '  tags: [対象外]',
    '...',
    'tags: [本文]',
  ].join('\n');
  assert.deepEqual(markdownProperties(body), {
    aliases: ['風, 空', "It's blue"],
    tags: ['旅', '旅/山', 'New York'],
  });
  const block = '---\ntag:\n - 休み\n - "#外出"\nalias: [ひとつ, ふたつ]\n---\n本文';
  assert.deepEqual(markdownProperties(block), { tags: ['休み', '外出'], aliases: ['ひとつ', 'ふたつ'] });
  for (const invalid of ['本文\n' + body, '---\ntags: [非公開]\n', '---\nalias: !!set x\ntags: {a: b}\n---'])
    assert.deepEqual(markdownProperties(invalid), { aliases: [], tags: [] });
  const many = Array.from({ length: 33 }, (_, i) => '別名' + i);
  assert.deepEqual(
    markdownProperties('---\naliases: ' + JSON.stringify(many) + '\n---').aliases,
    many.slice(0, 32),
  );
});

test('保管庫名を残さず相対パスを区別し、隠しフォルダーや不正なパスを読まない', async (t) => {
  const file = (value: string) => Object.defineProperty(note('同名.md'), 'webkitRelativePath', { value });
  const invalid = [
    'Vault/.obsidian/同名.md',
    'Vault/.trash/同名.md',
    'Vault/../同名.md',
    'Vault/他.md',
    '/同名.md',
    'C:/同名.md',
  ].map(file);
  const read = invalid.map((f) => t.mock.method(f, 'arrayBuffer'));
  const { notes, skipped } = await parseMarkdownFiles([
    file('Vault/日記/同名.md'),
    file('Vault/同名.md'),
    ...invalid,
  ]);
  assert.equal(skipped, invalid.length);
  assert.ok(read.every((call) => !call.mock.callCount()));
  assert.deepEqual(
    notes.map((item) => [item.title, item.fileName]),
    [
      ['同名', '日記/同名.md'],
      ['同名', '同名.md'],
    ],
  );
});

test('Notionのページ名と見出しが一致したときだけ表示用のタイトルからIDを外す', async () => {
  const title = '喫茶店 2026.冬';
  const originalTitle = title + ' ' + pageId;
  const fileName = originalTitle + '.md';
  const body = [
    '# ' + title,
    '',
    '最終更新: 2026年12月21日',
    '[旅の記録](旅の記録%20' + pageId + '.md)',
    '<aside>![写真](画像.jpg)</aside>',
    '',
  ].join('\n');
  const updated = '2026-12-21T01:23:45.000Z';
  const file = new File(['\uFEFF' + body.replaceAll('\n', '\r\n')], fileName, {
    lastModified: Date.parse(updated),
  });
  const second = title + ' ' + 'C'.repeat(32);
  assert.deepEqual(await parseMarkdownFiles([file, note(second + '.MD', body), note('一覧.csv')]), {
    notes: [
      { title, originalTitle, fileName, body, updated },
      { title, originalTitle: second, fileName: second + '.MD', body },
    ],
    skipped: 1,
    oversized: 0,
  });
});

test('通常のMarkdownやNotionと識別できないファイルのタイトル、見出し、本文はそのまま', async () => {
  const stem = '記録 ' + pageId;
  const files = [
    note(stem + '.md', '# 別のページ'),
    note(stem + '.md', '# ' + stem),
    note(stem + '.md', '## 記録'),
    note(stem + '.md', '本文\n# 記録'),
    note(stem + '.markdown', '# 記録'),
    note('記録' + pageId + '.md', '# 記録'),
    note('記録 ' + pageId.slice(1) + '.md', '# 記録'),
    note(stem + '0.md', '# 記録'),
    note('記録 x' + pageId.slice(1) + '.md', '# 記録'),
    note(pageId + '.md', '# 記録'),
    note('.. ' + pageId + '.md', '# ..'),
  ];
  const result = await parseMarkdownFiles(files);
  assert.equal(result.notes.length, files.length);
  for (const [index, file] of files.entries()) {
    assert.deepEqual(result.notes[index], {
      title: file.name.slice(0, file.name.lastIndexOf('.')),
      fileName: file.name,
      body: await file.text(),
    });
  }
});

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

test('TrueFav以外の無題らしいファイル名や本文はそのまま取り込み、書き出し用の空タイトルだけを扱う', async () => {
  const name = '2026-12-24 03-04-05';
  const marker = '---\ntruefav-title: ""\n---\n\n';
  const longest = '雪'.repeat(100_000);
  const content = '本文の例\n' + marker + '続き';
  const unfinished = '---\ntruefav-title: ""\n続き';
  const result = await parseMarkdownFiles([
    note(name + '.md', content),
    note('未完成.md', unfinished),
    note('上限.md', marker + longest),
    note('超過.md', marker + longest + '字'),
    note('空本文.md', marker),
  ]);
  assert.equal(result.notes[0].title, name);
  assert.equal(result.notes[0].body, content);
  assert.equal(result.notes[1].title, '未完成');
  assert.equal(result.notes[1].body, unfinished);
  assert.equal(result.notes[2].title, '');
  assert.equal(result.notes[2].body, longest);
  assert.equal(result.oversized, 1);
  assert.equal(result.skipped, 1);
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
