import { test } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { handleMcp } from '../remote/protocol';
import { preparePagedIndex } from '../src/lib/mcp-paged';
import { parseCatalog, verifyPage } from '../src/lib/mcp-catalog';
import { prepareSplitIndex, splitDigest, maxParts, parseSplitIndex } from '../src/lib/mcp-split';
import type { RemoteScope } from '../src/lib/mcp-remote-index';
import type { McpRequest } from '../src/lib/mcp-request';
import { saveNote, saveBookmark, updateTrash } from '../src/lib/repository';

const scope: RemoteScope = { tag: '試験', files: false, memos: true, allowed: ['append', 'replace', 'note'] };
const details = { fullMemos: true, articles: true };

// 確定済みの目次と照合したページだけを渡し、読み取り対象と変更依頼も記録する。
function fixture(text: string, pages: string[] = [], parts = new Map<number, string>(), trusted = true) {
  const seen: number[] = [],
    loaded: number[] = [],
    queued: McpRequest[] = [];
  const store = {
    verified: trusted ? (true as const) : undefined,
    read: async () => text,
    readVersions: {
      issue: splitDigest,
      verify: async (value: string, version: string) => (await splitDigest(value)) === version,
    },
    async readPages(numbers: number[], hashes: string[]) {
      seen.push(...numbers);
      const result = new Map<number, string>();
      for (const i of numbers.slice().reverse()) {
        assert.equal(await splitDigest(pages[i]), hashes[i]);
        result.set(i, pages[i]);
      }
      return result;
    },
    async readPart(i: number, hash: string) {
      loaded.push(i);
      const file = parts.get(i)!;
      assert.equal(await splitDigest(file), hash);
      return file;
    },
    async enqueue(change: McpRequest) {
      queued.push(change);
    },
  };
  async function send(name: string, args: object = {}) {
    seen.length = 0;
    loaded.length = 0;
    const request = new Request('https://mcp.example/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
    });
    return handleMcp(request, store, true);
  }
  async function call(name: string, args: object = {}) {
    const res = await send(name, args);
    assert.equal(res.status, 200);
    const { result } = await res.json();
    assert.equal(result.isError, false);
    return result.structuredContent;
  }
  return { call, send, seen, loaded, queued };
}

test('目次と必要なページだけで、従来の検索順、件数、続き、詳細と依頼先を保つ', async () => {
  const tags = [scope.tag];
  const target = await saveNote({
    title: '彗星の観測記録',
    memo: '共通 ' + '月'.repeat(4400) + '天文台の暗号',
    tags: [...tags, '天体'],
  });
  const small = await preparePagedIndex(scope, details);
  assert.equal(JSON.parse(small.text).version, 2);
  await saveNote({ title: '目次に含めない', memo: '非共有' });
  for (let i = 1; i <= 300; i++) {
    const title = '第' + i + '回';
    const labels = i % 2 ? [...tags, '奇数'] : tags;
    if (i % 5 === 0)
      await saveBookmark(
        { title, url: 'https://example.org/' + i, text: '共通 ＡＢＣ', tags: labels },
        'new',
      );
    else await saveNote({ title, memo: '共通 散歩の続き', tags: labels });
  }
  const before = await prepareSplitIndex(scope, details, undefined, true);
  const data = await preparePagedIndex(scope, details);
  assert.ok('pages' in data);
  const catalog = parseCatalog(data.text);
  assert.equal(data.count, 301);
  assert.equal(data.total, 302);
  assert.equal(data.pages.length, 3);
  assert.ok(!data.text.includes('非共有'));
  assert.ok(!data.text.includes(target.id));
  assert.ok(Buffer.byteLength(data.text) + Buffer.byteLength(data.pages[0]) < Buffer.byteLength(before.text));
  for (const [i, page] of data.pages.entries()) await verifyPage(catalog, i, page);
  const old = fixture(before.text, [], new Map(before.parts.entries()));
  const detailsByPage = new Map(
    data.files.filter((file) => file.slot < maxParts).map((file) => [file.slot, file.text]),
  );
  const current = fixture(data.text, data.pages, detailsByPage);
  const altered = JSON.parse(data.text);
  altered.pages[0].tags.find(([name]: [string, number]) => name === '奇数')[1]--;
  const unverified = fixture(JSON.stringify(altered), data.pages, detailsByPage, false);
  assert.equal((await unverified.send('list_tags')).status, 503);
  const compare = async (name: string, args: object = {}, expected?: number[]) => {
    assert.deepEqual(await current.call(name, args), await old.call(name, args));
    if (expected) assert.deepEqual(current.seen, expected);
  };
  for (const name of ['get_statistics', 'list_tags', 'list_sources']) await compare(name, {}, []);
  const search = (args: object, expected?: number[]) => compare('search_bookmarks', args, expected);
  await search({}, [2]);
  await search({ offset: 60, limit: 8 }, [2, 1]);
  await search({ offset: 290, limit: 20 }, [0]);
  await search({ offset: 1000 }, []);
  await search({ tag: '天体' }, [0]);
  await search({ tag: '奇数', offset: 25, limit: 12 }, [2, 1]);
  await search({ site: 'www.example.org', offset: 8, limit: 10 }, [2, 1]);
  await search({ query: '観測記録' }, [0]);
  await search({ query: '無関係の検索語' }, []);
  await search({ query: '共通 -散歩', limit: 20, offset: 24 });
  await search({ query: '-共通' }, [2, 1, 0]);
  await search({ query: '"共通 abc"', tag: '奇数', site: 'example.org' });
  await search({ query: '回', kind: 'note', offset: 80 });
  await search({ kind: 'post' }, []);
  // 詳細の末尾にだけある語が、目次の抜粋用フィルターに除外されないこと。
  await search({ query: '天文台の暗号' });
  assert.deepEqual(current.loaded, []);
  const detailed = { detail: 'memo', query: '天文台の暗号' };
  await search(detailed, [2, 1, 0]);
  assert.deepEqual(current.loaded, [0]);
  const found = await current.call('search_bookmarks', { ...detailed, tag: '天体' });
  assert.deepEqual(current.seen, [0]);
  assert.equal(found.items[0].id, target.id);
  assert.match(found.items[0].excerpt, /天文台の暗号/);
  await search({ ...detailed, kind: 'post' }, []);
  assert.deepEqual(current.loaded, []);
  await search({ detail: 'memo', query: '共通', limit: 9, offset: 73 });
  await search({ detail: 'text', query: '共通', limit: 9, offset: 13 });
  assert.deepEqual(current.loaded, []);
  await search({ detail: 'article', query: '共有していない語' }, [0]);
  assert.equal((await unverified.send('search_bookmarks', detailed)).status, 503);
  await compare('get_bookmark', { id: target.id }, [0]);
  assert.deepEqual(current.loaded, []);
  await compare('get_bookmark', { id: target.id, detail: 'memo', offset: 4000 }, [0]);
  assert.deepEqual(current.loaded, [0]);
  await current.call('append_memo', { id: target.id, memo: '追加' });
  assert.deepEqual(current.seen, [0]);
  assert.ok(current.queued[0].op === 'append');
  assert.equal(current.queued[0].base, target.updatedAt);
  // 詳細ファイルには全文があっても、索引に抜粋しかないメモには版を発行しない。
  const excerpt = await current.call('get_bookmark', { id: target.id });
  assert.equal(excerpt.readVersion, undefined);
  const denied = await current.send('replace_memo', { id: target.id, memo: '置換', readVersion: 'unknown' });
  const { result } = await denied.json();
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /一部だけ/);
  assert.equal(current.queued.length, 1);
  await current.call('create_note', { memo: 'メモ' });
  assert.deepEqual(current.seen, []);
  assert.equal(current.queued.length, 2);

  // 取得不要なページは開かない。必要なページの破損時は一部だけを検索結果にしない。
  const original = data.pages[0];
  data.pages[0] += ' ';
  await search({}, [2]);
  assert.equal((await current.send('search_bookmarks', detailed)).status, 503);
  assert.equal((await current.send('search_bookmarks', { query: '共通' })).status, 503);
  assert.equal((await current.send('append_memo', { id: target.id, memo: '追加' })).status, 503);
  assert.equal(current.queued.length, 2);
  data.pages[0] = original;
  await saveNote({ title: '追加', memo: '共通 追記', tags });
  const newer = await preparePagedIndex(scope, details, undefined, data.boundaries);
  assert.ok('pages' in newer);
  assert.deepEqual(newer.pages.slice(0, -1), data.pages.slice(0, -1));
  await updateTrash([target], 'move');
  const removed = await preparePagedIndex(scope, details, undefined, newer.boundaries);
  assert.ok('pages' in removed);
  assert.ok(removed.pages.every((text) => !text.includes(target.id)));
  assert.equal(removed.parts.length, 0);
  assert.equal(
    removed.pages.reduce((n, text) => n + parseSplitIndex(text).items.length, 0),
    301,
  );
});
