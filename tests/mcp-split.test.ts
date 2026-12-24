import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import 'fake-indexeddb/auto';
import { indexedDB as memory } from 'fake-indexeddb';
import {
  buildRemoteIndex,
  maxBytes,
  openVerifiedIndex,
  parseRemoteIndex,
  type RemoteScope,
} from '../src/lib/mcp-remote-index';
import {
  encodeSplitIndex,
  maxParts,
  openVerifiedSplitIndex,
  parseSplitIndex,
  parseSplitPart,
  prepareSplitIndex,
  splitDigest,
  splitExcerpt,
  type SplitIndex,
} from '../src/lib/mcp-split';
import { saveBookmark, saveNote, setMeta, updateTrash } from '../src/lib/repository';
import { attached } from './image-fixture';

const scope: RemoteScope = { tag: '分割共有', memos: true, files: false, allowed: ['append'] };
const basic = { fullMemos: false, articles: false };
const both = { fullMemos: true, articles: true };
const tags = [scope.tag];
const draft = { url: 'https://split.example/article', title: '記事', text: '概要', tags };

async function fresh(t: TestContext) {
  assert.equal(indexedDB, memory);
  const reset = () =>
    new Promise<void>((resolve, reject) => {
      const request = memory.deleteDatabase('truefav');
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  await reset();
  t.after(reset);
}

test('無題の独立メモは通常・分割索引で本文をタイトルに転記せず、許可なしでは共有しない', async (t) => {
  await fresh(t);
  const memo = '本文だけのメモ';
  await saveNote({ memo, tags });
  for (const memos of [true, false]) {
    const settings = { ...scope, memos };
    const single = parseRemoteIndex(await buildRemoteIndex(settings));
    const split = parseSplitIndex((await prepareSplitIndex(settings, basic, undefined, true)).text);
    for (const index of [single, split]) {
      assert.equal(index.items.length, memos ? 1 : 0);
      if (memos) {
        assert.equal(index.items[0].title, '');
        assert.equal(index.items[0].memo, memo);
        assert.equal(index.items[0].url, undefined);
      }
    }
  }
});

test('軽量形式でも検索に使う欄、表示順、詳細と非共有の範囲が通常形式と一致する', async (t) => {
  await fresh(t);
  const settings = { ...scope, files: true };
  const text = '語'.repeat(splitExcerpt - 1) + '📘続き';
  const memo = '文'.repeat(splitExcerpt + 1);
  await saveBookmark({ ...draft, text, memo }, 'new', { text: '記事の詳細', truncated: false });
  await saveBookmark({ ...draft, url: 'https://drive.google.com/file/d/abc/view' }, 'new');
  await saveNote({ memo: '対象外のメモ', tags: [] });
  const edited = await saveNote({ memo: '編集前', tags });
  for (let i = 0; i < 12; i++) await saveNote({ title: String(i), memo: '短いメモ', tags });
  await saveNote({ memo: '編集後' }, edited);

  const legacy = await prepareSplitIndex(settings, both);
  const small = await prepareSplitIndex(settings, both, undefined, true);
  const index = parseSplitIndex(legacy.text);
  assert.equal(index.items.length, 15);
  assert.equal(encodeSplitIndex(index), legacy.text);
  assert.equal(encodeSplitIndex(index, true), small.text);
  assert.ok(!Object.hasOwn(JSON.parse(small.text), 'items'));
  assert.deepEqual(parseSplitIndex(small.text), index);
  assert.deepEqual(openVerifiedSplitIndex(JSON.parse(small.text)), index);
  assert.deepEqual(openVerifiedSplitIndex(small.text), index);
  assert.deepEqual(small.parts, legacy.parts);
  assert.doesNotMatch(small.text, /対象外のメモ|記事の詳細|編集前/);
  assert.ok(Buffer.byteLength(small.text) < Buffer.byteLength(legacy.text) * 0.85);
});

test('軽量形式では混在・不正な行・共有範囲外の内容・不正な詳細参照を拒否する', async (t) => {
  await fresh(t);
  await saveNote({ memo: '字'.repeat(250), tags });
  const { text } = await prepareSplitIndex(scope, basic, undefined, true);
  const source = JSON.parse(text);
  const [row] = source.rows;
  const reject = (change: object) =>
    assert.throws(() => parseSplitIndex(JSON.stringify({ ...source, ...change })));
  assert.throws(() => openVerifiedSplitIndex({ ...source, items: [] }));
  reject({ items: [] });
  reject({ rows: null });
  reject({ rows: [row, row] });
  reject({ rows: [row.slice(0, -1)] });
  reject({ rows: [[...row, '余分な情報']] });
  reject({ scope: { ...scope, memos: false } });
  reject({ scope: { ...scope, tag: '別のタグ' } });
  reject({ parts: ['invalid'] });
  for (const [field, value] of [
    [0, 'invalid'],
    [1, 'file'],
    [4, []],
    [5, 'invalid'],
    [6, 'invalid'],
    [7, draft.url],
    [11, '字'.repeat(241)],
    [12, '2'],
    [12, 0],
    [12, 2.5],
    [12, 6],
    [13, null],
    [13, 1],
  ] as const) {
    const changed = [...row];
    changed[field] = value;
    reject({ rows: [changed] });
  }
  assert.throws(() => openVerifiedSplitIndex({ ...source, rows: Array(32_769).fill(row) }), RangeError);
});

test('軽量索引の4 MiB上限には展開後の大きさでなく実際のUTF-8バイト数を使う', () => {
  const stamp = '2026-01-01T00:00:00.000Z';
  const index: SplitIndex = {
    version: 2,
    scope,
    details: basic,
    parts: [],
    items: Array.from({ length: 18_000 }, (_, i) => ({
      id: 'web-' + i.toString(16).padStart(64, '0'),
      kind: 'note',
      title: 'メモ',
      author: '',
      tags,
      savedAt: stamp,
      updatedAt: stamp,
      text: '',
      memo: '短いメモ',
    })),
  };
  const legacy = encodeSplitIndex(index);
  const small = encodeSplitIndex(index, true);
  assert.ok(Buffer.byteLength(legacy) > maxBytes);
  assert.throws(() => parseSplitIndex(legacy), RangeError);
  assert.ok(Buffer.byteLength(small) < maxBytes);
  assert.ok(Buffer.byteLength(small) < Buffer.byteLength(legacy) * 0.75);
  const items = parseSplitIndex(small).items;
  assert.equal(items.length, index.items.length);
  assert.deepEqual(items[0], index.items[0]);
  assert.deepEqual(items.at(-1), index.items.at(-1));
  const exact = small + ' '.repeat(maxBytes - Buffer.byteLength(small));
  assert.throws(() => parseSplitIndex(exact + ' '), RangeError);
});

test('分割共有は選択した項目だけを詳細に含め、通常の索引と画像・非共有カードを分離する', async (t) => {
  await fresh(t);
  const text = '文'.repeat(splitExcerpt - 1) + '📘' + '文'.repeat(2000) + '未共有の末尾';
  const memo = '字'.repeat(1999) + '📚全文のみ';
  const article = '取得済みの記事'.repeat(5000);
  const saved = await saveBookmark({ ...draft, text, memo, attachments: attached() }, 'new', {
    text: article,
    truncated: false,
  });
  const note = await saveNote({ memo: '短いメモ', tags });
  await saveBookmark({ ...draft, url: 'https://drive.google.com/file/d/secret/view' }, 'new');
  await saveBookmark({ ...draft, url: 'https://private.example/', tags: [] }, 'new', {
    text: '非共有の本文',
    truncated: false,
  });
  await updateTrash([await saveNote({ memo: 'ゴミ箱', tags })], 'move');
  const old = await buildRemoteIndex(scope);
  const result = await prepareSplitIndex(scope, basic);
  assert.equal(result.count, 2);
  assert.equal(result.total, 4);
  const index = parseSplitIndex(result.text);
  assert.deepEqual(openVerifiedSplitIndex(JSON.parse(result.text)), index);
  assert.deepEqual(openVerifiedIndex(JSON.parse(old)), parseRemoteIndex(old));
  assert.throws(() => parseRemoteIndex(result.text));
  assert.throws(() => parseSplitIndex(old));
  const row = index.items.find((item) => item.id === saved.id)!;
  assert.equal(row.text, '文'.repeat(239));
  assert.equal(row.textTruncated, true);
  assert.equal(row.memo?.length, 240);
  assert.equal(row.memoTruncated, true);
  assert.equal(row.part, 0);
  assert.equal(index.items.find((item) => item.id === note.id)?.part, undefined);
  assert.deepEqual(parseSplitPart(result.parts[0], index, 0), [
    { id: saved.id, text: text.slice(0, 2000), memo: '字'.repeat(1999) },
  ]);
  assert.doesNotMatch(JSON.stringify(result), /全文のみ|取得済み|未共有の末尾/);
  for (const details of [both, { ...basic, articles: true }, { ...basic, fullMemos: true }]) {
    const files = await prepareSplitIndex(scope, details);
    const expanded = parseSplitIndex(files.text);
    const [detail] = parseSplitPart(files.parts[0], expanded, 0);
    assert.equal(detail.article, details.articles ? article : undefined);
    assert.equal(detail.memo, details.fullMemos ? memo : '字'.repeat(1999));
    assert.equal(detail.text, text.slice(0, 2000));
    assert.doesNotMatch(files.text, /取得済み|全文のみ/);
    assert.doesNotMatch(
      JSON.stringify(files),
      /未共有の末尾|data:image|attachments|非共有|ゴミ箱|secret|private\.example|digest|article-index/,
    );
  }
  assert.equal(await buildRemoteIndex(scope), old);
});

test('全文にはメモの許可が必要。記事だけを含める場合も本文の版・索引・ハッシュを確認する', async (t) => {
  await fresh(t);
  const noNotes = { ...scope, memos: false };
  await assert.rejects(prepareSplitIndex(noNotes, both));
  const article = { text: '短い記事', truncated: false };
  const post = await saveBookmark({ ...draft, memo: '共有しない' }, 'new', article);
  await saveNote({ memo: '共有しない', tags });
  const options = { ...basic, articles: true };
  const files = await prepareSplitIndex(noNotes, options);
  const index = parseSplitIndex(files.text);
  assert.equal(index.items.length, 1);
  assert.doesNotMatch(JSON.stringify(files), /共有しない/);
  assert.deepEqual(parseSplitPart(files.parts[0], index, 0), [{ id: post.id, article: article.text }]);
  await setMeta('article-body:' + post.id, '改変本文');
  await assert.rejects(prepareSplitIndex(noNotes, options));
  assert.deepEqual((await prepareSplitIndex(noNotes, basic)).parts, []);
  const excluded = await prepareSplitIndex({ ...scope, tag: '別のタグ' }, both);
  assert.equal(excluded.count, 0);
  assert.deepEqual(excluded.parts, []);
  await setMeta('article-body:' + post.id, article.text);
  await setMeta('article-index:' + post.id, {
    id: '他のカード',
    length: article.text.length,
    truncated: false,
  });
  await assert.rejects(prepareSplitIndex(noNotes, options));
});

test('UTF-8の詳細が括弧・区切り込みで128 KiBなら同じファイル、1バイト超えると分ける', async (t) => {
  await fresh(t);
  const target = 128 * 1024;
  const first = await saveNote({ memo: 'a'.repeat(65000) + '📘"\\。', tags });
  const base = Buffer.byteLength(
    JSON.stringify([
      { id: first.id, memo: first.memo },
      { id: first.id, memo: '' },
    ]),
  );
  const memo = 'b'.repeat(target - base);
  const second = await saveNote({ memo, tags });
  const exact = await prepareSplitIndex(scope, both);
  assert.equal(exact.parts.length, 1);
  assert.equal(Buffer.byteLength(exact.parts[0]), target);

  await saveNote({ memo: memo + 'b' }, second);
  const over = await prepareSplitIndex(scope, both);
  assert.equal(over.parts.length, 2);
  assert.ok(over.parts.every((part) => Buffer.byteLength(part) <= target));
  const index = parseSplitIndex(over.text);
  assert.deepEqual(
    index.items.map((row) => row.part),
    [0, 1],
  );
});

test('大きな1件は単独にし、共有対象内の短いメモを飛ばしても残りのファイルは小さく保つ', async (t) => {
  await fresh(t);
  for (let i = 0; i < 6; i++) await saveNote({ memo: 'x'.repeat(40000), tags });
  const large = await saveNote({ memo: '文'.repeat(100000), tags });
  const short = await saveNote({ memo: '短いメモ', tags });
  for (let i = 0; i < 6; i++) await saveNote({ memo: 'y'.repeat(40000), tags });
  const files = await prepareSplitIndex(scope, both);
  const index = parseSplitIndex(files.text);
  assert.equal(index.items.find((item) => item.id === short.id)?.part, undefined);
  const largePart = index.items.find((item) => item.id === large.id)!.part!;
  assert.deepEqual(
    parseSplitPart(files.parts[largePart], index, largePart).map((item) => item.id),
    [large.id],
  );
  for (const [number, part] of files.parts.entries())
    if (number !== largePart) assert.ok(Buffer.byteLength(part) <= 128 * 1024);
  assert.deepEqual(
    files.parts.flatMap((part, number) => parseSplitPart(part, index, number).map((item) => item.id)),
    index.items.filter((item) => item.part !== undefined).map((item) => item.id),
  );
});

test('8ファイルに収まる最小の容量まで広げ、生成順とSHA-256が安定している', async (t) => {
  await fresh(t);
  const memo = '文'.repeat(99997) + '"\\。';
  for (let i = 0; i < 15; i++) await saveNote({ title: String(i), memo, tags });
  const files = await prepareSplitIndex(scope, both);
  assert.equal(files.parts.length, maxParts);
  const index = parseSplitIndex(files.text);
  const pairBytes = Buffer.byteLength(
    JSON.stringify(index.items.slice(0, 2).map(({ id }) => ({ id, memo }))),
  );
  assert.equal(Math.max(...files.parts.map((part) => Buffer.byteLength(part))), pairBytes);
  const ids = new Set<string>();
  for (const [number, part] of files.parts.entries()) {
    assert.ok(Buffer.byteLength(part) <= maxBytes);
    assert.equal(index.parts[number], createHash('sha256').update(part).digest('hex'));
    assert.equal(index.parts[number], await splitDigest(part));
    for (const detail of parseSplitPart(part, index, number)) {
      assert.equal(detail.memo, memo);
      ids.add(detail.id);
    }
  }
  assert.equal(ids.size, 15);
  assert.deepEqual(
    [...ids],
    index.items.map((item) => item.id),
  );
  assert.deepEqual(await prepareSplitIndex(scope, both), files);
  assert.throws(() => parseSplitPart(files.parts[0], index, 1));
  assert.throws(() => parseSplitIndex('あ'.repeat(1_400_000)), RangeError);
  assert.throws(() => parseSplitPart('あ'.repeat(1_400_000), index, 0), RangeError);
});

test('分割位置を保って追記し、区切りのカードが対象外になった場合は残りだけで再計算する', async (t) => {
  await fresh(t);
  const memo = '文'.repeat(12000);
  const notes = [];
  for (let i = 0; i < 56; i++) notes.push(await saveNote({ title: String(i), memo, tags }));
  const prepare = (previous?: string[]) => prepareSplitIndex(scope, both, undefined, true, previous);
  const first = await prepare();
  assert.equal(first.parts.length, maxParts);
  const added = await saveNote({ title: '追記', memo, tags });
  const second = await prepare(first.boundaries);
  assert.deepEqual(second.hashes.slice(0, -1), first.hashes.slice(0, -1));
  assert.notEqual(second.hashes.at(-1), first.hashes.at(-1));
  const index = parseSplitIndex(second.text);
  assert.equal(index.items.find((item) => item.id === added.id)?.part, maxParts - 1);
  assert.deepEqual(
    index.items.map((item) => item.savedAt),
    index.items
      .map((item) => item.savedAt)
      .sort()
      .reverse(),
  );
  const removed = notes.find((note) => note.id === second.boundaries[2])!;
  await updateTrash([removed], 'move');
  const third = await prepare(second.boundaries);
  assert.deepEqual(third, await prepare());
  assert.equal(third.count, 56);
  assert.ok(!third.text.includes(removed.id));
  assert.ok(third.parts.every((text) => !text.includes(removed.id)));
});

test('合計32 MiB未満でもカードを切り離さずに8ファイルへ収められなければ拒否する', async (t) => {
  await fresh(t);
  // 1ファイルにはこのメモが13件まで。105件目だけで9ファイル目が必要になる。
  const memo = '文'.repeat(100000);
  for (let i = 0; i < 105; i++) await saveNote({ memo, tags });
  assert.ok(105 * (Buffer.byteLength(memo) + 100) < maxBytes * maxParts);
  await assert.rejects(prepareSplitIndex(scope, both), RangeError);
});

test('分割索引は余分な欄、共有許可外、連番の欠落、重複ID、不正なハッシュを拒否する', async (t) => {
  await fresh(t);
  await saveNote({ memo: '字'.repeat(250), tags });
  const files = await prepareSplitIndex(scope, basic);
  const source = parseSplitIndex(files.text);
  const [row] = source.items;
  const reject = (change: object) =>
    assert.throws(() => parseSplitIndex(JSON.stringify({ ...source, ...change })));
  reject({ backup: {} });
  reject({ version: 1 });
  reject({ scope: { ...scope, tag: '違うタグ' } });
  reject({ scope: { ...scope, memos: false } });
  reject({ details: { ...basic, articles: 'true' } });
  reject({ details: { ...basic, images: true } });
  reject({ details: { articles: false } });
  reject({ parts: ['A'.repeat(64)] });
  reject({ parts: ['a'.repeat(63)] });
  reject({ parts: [...source.parts, ...source.parts] });
  reject({ parts: Array.from({ length: maxParts + 1 }, (_, i) => String(i).repeat(64)) });
  reject({ parts: [...source.parts, 'f'.repeat(64)] });
  reject({ items: [row, row] });
  for (const change of [
    { part: 1 },
    { part: -1 },
    { part: undefined },
    { part: 0.5 },
    { extra: 1 },
    { memo: '字'.repeat(241) },
    { memo: '字'.repeat(238) },
    { memoTruncated: undefined },
  ]) {
    reject({ items: [{ ...row, ...change }] });
  }
  assert.throws(() => parseRemoteIndex(JSON.stringify({ version: 1, scope, items: [row] })));
});

test('詳細のID・欄・抜粋の先頭・上限・本文の許可を索引と照合する', async (t) => {
  await fresh(t);
  await saveBookmark({ ...draft, text: '概'.repeat(300), memo: '筆'.repeat(300) }, 'new');
  const files = await prepareSplitIndex(scope, basic);
  const index: SplitIndex = parseSplitIndex(files.text);
  const [detail] = parseSplitPart(files.parts[0], index, 0);
  const reject = (rows: unknown[]) => assert.throws(() => parseSplitPart(JSON.stringify(rows), index, 0));
  reject([]);
  reject([detail, detail]);
  for (const change of [
    { id: '別のカード' },
    { memo: undefined },
    { text: undefined },
    { text: '差し替え' + detail.text },
    { extra: true },
    { article: '許可なし' },
    { memo: '筆'.repeat(2001) },
    { text: '概'.repeat(2001) },
  ])
    reject([{ ...detail, ...change }]);
  index.details = both;
  reject([{ ...detail, article: '文'.repeat(50001) }]);
  reject([{ ...detail, memo: '筆'.repeat(100001) }]);
  reject([{ ...detail, text: '概'.repeat(2001) }]);
});
