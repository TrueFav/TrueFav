import assert from 'node:assert/strict';
import test from 'node:test';
import {
  describePage,
  openVerifiedCatalog,
  pageHasId,
  pageMayMatch,
  parseCatalog,
  searchHaystack,
  verifyPage,
  type Catalog,
  type PageInfo,
} from '../src/lib/mcp-catalog';
import { maxBytes, type RemoteItem, type RemoteScope } from '../src/lib/mcp-remote-index';
import {
  encodeSplitIndex,
  parseSplitIndex,
  splitDigest,
  splitExcerpt,
  type SplitIndex,
} from '../src/lib/mcp-split';
import { fold } from '../src/lib/query';

const scope: RemoteScope = { tag: '旅行', memos: true, files: true, allowed: ['append'] };
const details = { fullMemos: false, articles: false };
function note(id: number): RemoteItem {
  const stamp = new Date(1700000000000 + id * 1000).toISOString();
  return {
    id: 'web-' + id.toString(16).padStart(64, '0'),
    savedAt: stamp,
    updatedAt: stamp,
    kind: 'note',
    author: '',
    title: '覚え書き' + id,
    tags: ['旅行'],
    text: '',
    memo: '朝の散歩',
  };
}
const bookmark: RemoteItem = {
  ...note(2),
  kind: 'bookmark',
  title: 'ＣＡＦＥの記録',
  author: '田中Ａ',
  tags: ['旅行', 'ｶﾌｪ'],
  text: '見つけたお店 ☕️ 雨宿り',
  memo: '📚と読書',
  url: 'https://www.example.com/test',
  site: 'example.com',
};
function catalog(...pages: PageInfo[]): Catalog {
  return { version: 3, scope, details, pages };
}
async function create(items: SplitIndex['items'], parts: string[] = []) {
  const index: SplitIndex = { version: 2, scope, details, items, parts };
  const text = encodeSplitIndex(index, true);
  const page = await describePage(index, text);
  return { index, text, page };
}

test('検索の目次には件数・期間・振り分けを載せる。元のカードや本文を載せない', async () => {
  const a = await create([bookmark, note(1)]);
  const b = await create([note(4), note(3)]);
  const source = catalog(a.page, b.page);
  const text = JSON.stringify(source);
  assert.deepEqual(parseCatalog(text), source);
  assert.deepEqual(openVerifiedCatalog(text), source);
  assert.deepEqual(openVerifiedCatalog(source), source);
  assert.deepEqual(parseCatalog(JSON.stringify(catalog())), catalog());
  assert.doesNotMatch(text, /朝の散歩|田中|ＣＡＦＥ|https:|web-/);
  assert.equal(a.page.bytes, Buffer.byteLength(a.text));
  assert.equal(a.page.hash, await splitDigest(a.text));
  assert.equal(a.page.count, 2);
  assert.equal(a.page.oldest, note(1).savedAt);
  assert.equal(a.page.newest, note(2).savedAt);
  assert.deepEqual(a.page.tags, [
    ['旅行', 2],
    ['ｶﾌｪ', 1],
  ]);
  assert.deepEqual(a.page.sites, [['example.com', 1]]);
  assert.equal(pageHasId(a.page, bookmark.id), true);
  assert.equal(pageHasId(b.page, bookmark.id), false);
  assert.deepEqual(await verifyPage(source, 1, b.text), parseSplitIndex(b.text));
  await assert.rejects(verifyPage(source, 1, a.text));
  await assert.rejects(verifyPage(source, -1, b.text));
  await assert.rejects(verifyPage(source, 2, b.text));
});

test('文字幅・濁点・補助文字・フレーズ検索や除外語で候補のページを取りこぼさない', async () => {
  const { page } = await create([bookmark, note(1)]);
  for (const query of [
    '雨',
    'cafe',
    '田中a',
    'カフェ',
    'https://www.example.com',
    '読書',
    '📚と',
    '☕️',
    '"見つけたお店 ☕️" -日',
    '-朝 -雨',
    '散歩 朝',
    '朝の散歩',
    '覚え書き',
    'Ａ',
  ]) {
    assert.equal(pageMayMatch(page, { query }), true, query);
  }
  assert.equal(
    pageMayMatch(page, { kind: 'bookmark', tag: 'ｶﾌｪ', site: 'WWW.Example.COM.', author: '田中a' }),
    true,
  );
  assert.equal(pageMayMatch(page, { kind: 'post' }), false);
  assert.equal(pageMayMatch(page, { tag: 'カフェ' }), false);
  assert.equal(pageMayMatch(page, { site: 'example.net' }), false);
  assert.equal(pageMayMatch(page, { query: '朝 絶対に見つからない文字列' }), false);
  assert.equal(pageMayMatch(page, { author: 'かなり珍しい名前の著者' }), false);
  const file: RemoteItem = { ...note(5), memo: 'テ\u3099ータ', kind: 'file', fileName: '地図.odt' };
  const post: RemoteItem = { ...bookmark, id: '12345678901234567890', kind: 'post' };
  const other = await create([file, post]);
  assert.ok(pageHasId(other.page, post.id));
  assert.ok(pageMayMatch(other.page, { query: 'データ 地図.odt', kind: 'file' }));
  await verifyPage(catalog(other.page), 0, other.text);
});

test('短いメモの目次を小さく保ち、フィルターの大きさが変わっても一致するページを除外しない', async () => {
  const items = Array.from({ length: 200 }, (_, i) => note(200 - i));
  const short = await create(items);
  assert.ok(Buffer.byteLength(JSON.stringify(catalog(short.page))) < short.page.bytes / 4);
  const long = await create(
    items.map((item, i) => ({
      ...item,
      title: String.fromCharCode(...Array.from({ length: 90 }, (_, j) => 0x4e00 + 90 * i + j)),
    })),
  );
  assert.ok(long.page.filter.length > short.page.filter.length);
  for (const { index, page } of [short, long]) {
    for (const item of index.items) {
      assert.ok(pageHasId(page, item.id));
      assert.ok(searchHaystack(item).includes(fold(item.title)));
      assert.ok(pageMayMatch(page, { query: item.title }));
    }
  }
});

test('ページ境界の重複・逆順・容量超過、権限外の項目、形式不正を拒否する', async () => {
  const a = await create([bookmark, note(1)]);
  const b = await create([note(3)]);
  const reject = (value: unknown) => assert.throws(() => parseCatalog(JSON.stringify(value)));
  reject({ ...catalog(a.page), items: [] });
  reject({ ...catalog(a.page), version: 2 });
  reject({ ...catalog(a.page), details: { ...details, other: true } });
  reject({ ...catalog(a.page), scope: { ...scope, memos: false } });
  reject({ ...catalog(a.page), scope: { ...scope, tag: '別のタグ' } });
  reject(catalog(b.page, a.page));
  reject(catalog(a.page, { ...b.page, ids: [a.page.ids[0]] }));
  reject(catalog(a.page, { ...b.page, hash: a.page.hash }));
  reject(catalog(a.page, { ...b.page, bytes: maxBytes }));
  reject(catalog(...Array(9).fill(a.page)));
  for (const change of [
    { hash: 'bad' },
    { count: 1 },
    { bytes: 0 },
    { newest: 'invalid' },
    { detail: a.page.hash },
    { binding: b.page.hash },
    {
      tags: [
        ['旅行', 2],
        ['旅行', 1],
      ],
    },
    { sites: [['www.example.org', 3]] },
    { kinds: ['unknown'] },
    { filter: 'bad' },
    { filter: btoa('x'.repeat(65)) },
    { ids: ['bad', 'ids'] },
    { extra: true },
  ])
    reject({ ...catalog(), pages: [{ ...a.page, ...change }] });
  await assert.rejects(create([note(1), note(2)]));
  await assert.rejects(create([]));
  assert.throws(() => parseCatalog('あ'.repeat(1_400_000)), RangeError);
});

test('目次とページのハッシュだけでなく、位置・集計・検索候補と共有条件も再検査する', async () => {
  const { page, text, index } = await create([bookmark, note(1)]);
  for (const change of [
    { filter: btoa('\0'.repeat(64)) },
    { hash: 'a'.repeat(64) },
    { bytes: page.bytes - 1 },
    { ids: [...page.ids].reverse() },
    { tags: [['旅行', 2]] },
    { sites: [] },
    { kinds: ['bookmark'] },
    { oldest: page.newest },
  ]) {
    const input = parseCatalog(JSON.stringify({ ...catalog(), pages: [{ ...page, ...change }] }));
    await assert.rejects(verifyPage(input, 0, text));
  }
  await assert.rejects(verifyPage({ ...catalog(page), scope: { ...scope, allowed: [] } }, 0, text));
  await assert.rejects(verifyPage({ ...catalog(page), details: { ...details, articles: true } }, 0, text));
  const verbose = encodeSplitIndex(index);
  await assert.rejects(verifyPage(catalog(await describePage(index, verbose)), 0, verbose));
  const wrong = await create([{ ...bookmark, tags: ['別のタグ'] }]);
  await assert.rejects(verifyPage(catalog(wrong.page), 0, wrong.text));
});

test('1ページの詳細を0番に束ね、説明文だけの変更と抜粋や権限の変更を区別する', async () => {
  const row = { ...note(4), memo: '本'.repeat(splitExcerpt), memoTruncated: true as const, part: 0 };
  const hash = await splitDigest(JSON.stringify([{ id: row.id, memo: row.memo + '続き' }]));
  const a = await create([row], [hash]);
  const title = await create([{ ...row, title: '改題' }], [hash]);
  const excerpt = await create([{ ...row, memo: '文'.repeat(splitExcerpt) }], [hash]);
  assert.equal(a.page.detail, hash);
  assert.notEqual(title.page.hash, a.page.hash);
  assert.equal(title.page.binding, a.page.binding);
  assert.notEqual(excerpt.page.binding, a.page.binding);
  await verifyPage(parseCatalog(JSON.stringify(catalog(a.page))), 0, a.text);
  await assert.rejects(verifyPage(catalog({ ...a.page, binding: excerpt.page.binding }), 0, a.text));
  await assert.rejects(create([row], [hash, 'b'.repeat(64)]));
});
