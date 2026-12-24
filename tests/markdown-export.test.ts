import assert from 'node:assert/strict';
import test from 'node:test';
import { crc32 } from 'node:zlib';
import { libraryRow } from '../src/lib/attachment-summary';
import { exportMarkdown } from '../src/lib/markdown-export';
import { markdownProperties, parseMarkdownFiles } from '../src/lib/markdown-import';
import { cardLink } from '../src/lib/markdown-links';
import { createNote } from '../src/lib/note';
import { attached, blue, red } from './image-fixture';

// ZIP末尾の一覧から各ファイルを読み戻す。本文だけでなく、UTF-8の名前と検査値も照合する。
async function unzip(file: Blob) {
  assert.equal(file.type, 'application/zip');
  const data = Buffer.from(await file.arrayBuffer());
  const end = data.length - 22;
  assert.equal(data.readUInt32LE(end), 0x06054b50);
  const count = data.readUInt16LE(end + 10);
  const files = new Map<string, Buffer>();
  let at = data.readUInt32LE(end + 16);
  assert.equal(at + data.readUInt32LE(end + 12), end);
  for (let i = 0; i < count; i++) {
    assert.equal(data.readUInt32LE(at), 0x02014b50);
    assert.equal(data.readUInt16LE(at + 8), 0x800);
    assert.equal(data.readUInt16LE(at + 10), 0);
    const length = data.readUInt16LE(at + 28);
    const name = data.toString('utf8', at + 46, at + 46 + length);
    const local = data.readUInt32LE(at + 42);
    assert.equal(data.readUInt32LE(local), 0x04034b50);
    assert.deepEqual(data.subarray(local + 4, local + 30), data.subarray(at + 6, at + 32));
    assert.equal(data.toString('utf8', local + 30, local + 30 + length), name);
    const start = local + 30 + length;
    const content = data.subarray(start, start + data.readUInt32LE(at + 24));
    assert.equal(crc32(content), data.readUInt32LE(at + 16));
    files.set(name, content);
    at += 46 + length;
  }
  assert.equal(files.size, count);
  assert.equal(at, end);
  return files;
}

test('単独メモとカードのメモをまとめ、削除済み・ゴミ箱・メモなし・端末内部のリンクは含めない', async (t) => {
  const note = await createNote({ title: '散歩', memo: '帽子と水筒', tags: ['外出', 'a,b', '引用"符'] });
  const card = { ...note, title: '資料', memo: '**地図**', url: 'https://example.org/map?q=1' };
  const local = {
    ...note,
    title: '写真',
    url: 'https://files.truefav.invalid/private',
    fileCloudUrl: card.url,
  };
  const skip = [
    { ...note, trashedAt: note.updatedAt },
    { ...card, deletedAt: card.updatedAt },
    { ...note, memo: undefined },
  ];
  const never = t.mock.fn(async () => assert.fail());
  assert.equal(await exportMarkdown(skip, never), undefined);
  const archive = await exportMarkdown([note, card, local, ...skip], never);
  assert.equal(archive?.count, 3);
  const files = await unzip(archive!.file);
  assert.deepEqual([...files.keys()], ['散歩.md', '資料.md', '写真.md']);
  const text = files.get('散歩.md')!.toString();
  assert.deepEqual(markdownProperties(text).tags, note.tags);
  assert.match(text, /^---\ntitle: "散歩"\n/);
  assert.match(text, /\n帽子と水筒$/);
  assert.doesNotMatch(text + files.get('写真.md')!.toString(), /truefav\.invalid|source:|https:/);
  const repeat = await exportMarkdown([{ ...note, memo: text }], never);
  assert.equal((await unzip(repeat!.file)).get('散歩.md')!.toString(), text);
  assert.ok(
    files
      .get('資料.md')!
      .toString()
      .includes('source: "' + card.url + '"'),
  );
  assert.equal(never.mock.callCount(), 0);
});

test('無題メモは保存日時をファイル名に使い、再取り込み時も無題を保つ', async () => {
  const first = await createNote({ memo: '内緒の下書き' });
  first.savedAt = '2026-12-24T03:04:05.000Z';
  const next = { ...(await createNote({ memo: '別の本文' })), savedAt: first.savedAt };
  const named = await createNote({ title: 'メモ', memo: cardLink(first) });
  const properties = await createNote({ memo: '---\nstatus: draft\n---\n下書き' });
  properties.notePath = '元の名前.md';
  const archive = await exportMarkdown([first, next, named, properties], async () => assert.fail());
  const files = await unzip(archive!.file);
  assert.deepEqual(
    [...files.keys()],
    ['2026-12-24 03-04-05.md', '2026-12-24 03-04-05 2.md', 'メモ.md', '元の名前.md'],
  );
  assert.match(files.get('メモ.md')!.toString(), /\[\[2026-12-24 03-04-05\]\]/);
  const { notes } = await parseMarkdownFiles(
    [...files].map(([name, data]) => new File([data.toString()], name)),
  );
  assert.deepEqual(
    notes.map(({ title }) => title),
    ['', '', 'メモ', ''],
  );
  assert.equal(notes[0].body, first.memo);
  assert.equal(notes[1].body, next.memo);
  assert.equal(notes[3].body, properties.memo);
});

test('階層と既存のプロパティを保ち、保存済みの画像と内部リンクだけを展開先で開けるようにする', async (t) => {
  const source = '図 1.png';
  const memo = [
    '---',
    'status: draft',
    'tags: [旅]',
    '---',
    '## 地図',
    '![[図 1.png|80]] ![図](<図 1.png>)',
    '[[予定表#朝|明日]] [明日](../予定.md#朝) [[予定表]]',
    '![外部](https://example.invalid/a.jpg)',
    '`![[図 1.png]]`',
    '```',
    '!![[図 1.png]]',
    '```',
  ].join('\n');
  const a = await createNote({ title: '散歩', memo, tags: ['旅', '日記'] });
  a.notePath = '遠足/散歩.md';
  a.attachments = { images: [{ data: red, source }, { data: blue }] };
  const b = await createNote({ title: '予定', memo: '# 朝' });
  b.notePath = '予定.md';
  b.noteAliases = ['予定表'];
  const load = t.mock.fn(async () => a.attachments!);
  const fetch = t.mock.method(globalThis, 'fetch', assert.fail);
  const archive = await exportMarkdown([libraryRow(a), b], load);
  assert.equal(load.mock.callCount(), 1);
  assert.equal(fetch.mock.callCount(), 0);
  const files = await unzip(archive!.file);
  assert.equal(files.size, 4);
  assert.equal(files.get('attachments/1-1.webp')!.toString('base64'), red);
  assert.equal(files.get('attachments/1-2.webp')!.toString('base64'), blue);
  const text = files.get('遠足/散歩.md')!.toString();
  assert.equal(text.match(/^---$/gm)?.length, 2);
  assert.ok(text.includes('status: draft\ntags: [旅]'));
  assert.ok(text.includes('truefav-tags: ["旅","日記"]'));
  assert.ok(text.includes('![[attachments/1-1.webp|80]] ![図](<../attachments/1-1.webp>)'));
  assert.ok(text.includes('[[予定#朝|明日]] [明日](../' + encodeURIComponent('予定') + '.md#朝)'));
  assert.ok(text.includes('[[予定|予定表]]'));
  assert.ok(text.includes('![外部](https://example.invalid/a.jpg)'));
  assert.equal(text.match(/図 1\.png/g)?.length, 2);
  assert.ok(text.endsWith('![](../attachments/1-2.webp)'));
  assert.deepEqual(markdownProperties(files.get('予定.md')!.toString()).aliases, ['予定表']);
});

test('同名、予約名、絶対パスや親フォルダーを含む名前も安全な別ファイルに分ける', async () => {
  const sample = await createNote({ title: '散歩', memo: 'メモ' });
  const rows = ['CON', 'con', '_con 2', 'A', 'a', '..', '../a', 'C:\\a', '🍵'.repeat(150), 'a*|"'].map(
    (title) => ({ ...sample, title }),
  );
  rows.push({ ...sample, notePath: '../../.obsidian/CON.md' });
  const archive = await exportMarkdown(rows, async () => attached());
  const files = await unzip(archive!.file);
  assert.equal(new Set([...files.keys()].map((name) => name.toLowerCase())).size, rows.length);
  for (const path of files.keys()) {
    assert.match(path, /\.md$/);
    assert.doesNotMatch(path, /(?:^|\/)(?:\.|CON\.|\/)|[\\:*?<>|"]|^\//i);
    assert.ok(Buffer.byteLength(path) < 255);
  }
});
