import { test } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { handleMcp } from '../remote/protocol';
import { onlyChecklistChanges } from '../src/lib/markdown';
import { describePage } from '../src/lib/mcp-catalog';
import { encodeSplitIndex, parseSplitIndex, splitDigest, type SplitIndex } from '../src/lib/mcp-split';
import {
  buildRemoteIndex,
  parseRemoteIndex,
  type RemoteScope,
  type RemoteItem,
} from '../src/lib/mcp-remote-index';
import { parseMcpRequest, parseRemoteRequest, type McpRequest } from '../src/lib/mcp-request';
import { removePosts, saveBookmark, saveNote, updateTrash } from '../src/lib/repository';
import { attached, blue, red } from './image-fixture';

const scope: RemoteScope = { tag: 'remote-共有', files: false, memos: false, allowed: [] };
const date = '2026-12-11T00:00:00.000Z';
const item: RemoteItem = {
  id: 'web-' + 'a'.repeat(64),
  title: '海辺の庭',
  author: '葉月',
  kind: 'bookmark',
  url: 'https://sample.example/one',
  site: 'sample.example',
  savedAt: date,
  updatedAt: date,
  text: 'ＡＢＣ 春の散歩',
  tags: [scope.tag, '春'],
};
const body = (s: RemoteScope = scope, items = [item]) => JSON.stringify({ version: 1, scope: s, items });

function fixture(snapshot: string | null = body(), write = false) {
  const rows: McpRequest[] = [];
  const originals = new Map<string, string>();
  const versions = new Map<string, string>();
  const store = {
    readVersions: {
      async issue(text: string) {
        const receipt = crypto.randomUUID();
        versions.set(receipt, text);
        return receipt;
      },
      async verify(text: string, receipt: string) {
        return versions.get(receipt) === text;
      },
    },
    reads: 0,
    async read() {
      this.reads++;
      return snapshot;
    },
    async enqueue(row: McpRequest, originalMemo?: string) {
      rows.push(parseRemoteRequest(row));
      if (originalMemo !== undefined) originals.set(row.requestId, originalMemo);
    },
  };
  function send(value: unknown, headers: Record<string, string> = {}) {
    const request = new Request('https://worker.example/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: typeof value === 'string' ? value : JSON.stringify(value),
    });
    return handleMcp(request, store, write);
  }
  async function rpc(method: string, params: object = {}, headers?: Record<string, string>) {
    const response = await send({ jsonrpc: '2.0', id: 'example', method, params }, headers);
    const reply = await response.json();
    assert.equal(reply.id, 'example');
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    return reply;
  }
  const call = (name: string, args: unknown = {}) => rpc('tools/call', { name, arguments: args });
  return { send, rpc, call, rows, store, originals };
}

test('操作の診断は同じ接続の一覧と一致し、旧クライアントでも権限外の操作やカードの内容を返さない', async () => {
  for (const write of [true, false]) {
    const { rpc, call, store, rows } = fixture(body({ ...scope, allowed: ['note'] }), write);
    const names = (await rpc('tools/list')).result.tools.map((entry: { name: string }) => entry.name);
    const { structuredContent, content } = (await call('get_statistics')).result;
    assert.deepEqual(structuredContent.availableTools, names);
    assert.equal(names.includes('create_note'), write);
    assert.ok(!names.includes('replace_memo') && !names.includes('get_change_status'));
    assert.deepEqual(JSON.parse(content[0].text), structuredContent);
    const legacy = await rpc(
      'tools/call',
      { name: 'get_statistics' },
      { 'MCP-Protocol-Version': '2025-03-26' },
    );
    assert.deepEqual(JSON.parse(legacy.result.content[0].text), structuredContent);
    assert.equal(legacy.result.structuredContent, undefined);
    assert.ok(!legacy.result.content[0].text.includes(item.id));
    assert.equal(store.reads, 3);
    assert.deepEqual(rows, []);
  }
});

test('全共有形式で許可したpixiv作品だけにphixivのリンクを添え、検索・集計には元のURLを使う', async () => {
  const url = 'https://www.pixiv.net/artworks/123?source=example#page';
  const phixivUrl = 'https://www.phixiv.net/artworks/123';
  const artwork = { ...item, url, site: 'pixiv.net' };
  const items: RemoteItem[] = [
    artwork,
    { ...artwork, id: '123', kind: 'post' },
    { ...artwork, id: 'web-' + 'b'.repeat(64), url: 'https://www.pixiv.net/users/123' },
  ];
  const details = { articles: false, fullMemos: false };
  const path = 'img-master/img/2025/10/15/01/02/03/123_p0_master1200.jpg';
  for (const mode of ['off', 'legacy', 'page', 'image']) {
    const enabled = mode !== 'off';
    const permitted = mode === 'page' || mode === 'image';
    const images = mode === 'image' || mode === 'legacy';
    const permission: RemoteScope = {
      ...scope,
      ...(enabled && { phixiv: true }),
      ...(images && { phixivImages: true }),
    };
    if (permitted) artwork.phixivAllowed = true;
    if (images) artwork.phixivImagePath = path;
    else delete artwork.phixivImagePath;
    const split: SplitIndex = { version: 2, scope: permission, items, details, parts: [] };
    const compact = encodeSplitIndex(split, true);
    const pages = [await describePage(split, compact)];
    const catalog = JSON.stringify({ version: 3, scope: permission, details, pages });
    const original = body(permission, items);
    for (const snapshot of [original, encodeSplitIndex(split), compact, catalog]) {
      const { rpc, call, store } = fixture(snapshot);
      Object.assign(store, { readPages: async () => new Map([[0, compact]]) });
      const tools = (await rpc('tools/list')).result.tools;
      for (const tool of tools) {
        assert.equal(
          tool.description.includes('phixivUrl'),
          enabled && ['get_bookmark', 'search_bookmarks'].includes(tool.name),
        );
        assert.equal(
          tool.description.includes('phixivImageUrl'),
          images && ['get_bookmark', 'search_bookmarks'].includes(tool.name),
        );
      }
      const data = async (name: string, args: object = {}) => {
        const { result } = await call(name, args);
        assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
        return result.structuredContent;
      };
      const hits = (await data('search_bookmarks')).items;
      assert.equal(hits.length, 3);
      const cards = [hits[0], await data('get_bookmark', { id: item.id })];
      if (!permitted) {
        assert.equal(hits[0].excerpt, '');
        assert.equal(cards[1].text, '');
        assert.equal(cards[1].memo, undefined);
      }
      if (snapshot !== original && permitted) {
        cards.push(await data('get_bookmark', { id: item.id, detail: 'text' }));
        cards.push((await data('search_bookmarks', { query: '春', detail: 'text' })).items[0]);
      }
      for (const card of cards) {
        assert.equal(card.phixivUrl, permitted ? phixivUrl : undefined);
        assert.equal(
          card.phixivImageUrl,
          permitted && images ? 'https://www.phixiv.net/i/' + path : undefined,
        );
        assert.ok(!Object.hasOwn(card, 'phixivAllowed'));
        assert.ok(!Object.hasOwn(card, 'phixivImagePath'));
        if (enabled || !card.detail) assert.equal(card.url, url);
      }
      for (const other of hits.slice(1)) assert.ok(!Object.hasOwn(other, 'phixivUrl'));
      assert.equal((await data('search_bookmarks', { query: 'phixiv.net' })).total, 0);
      assert.equal((await data('search_bookmarks', { query: 'master1200' })).total, 0);
      assert.deepEqual((await data('list_sources')).items, [{ name: 'pixiv.net', count: 3 }]);
    }
  }
});

test('索引内の作品パスの不一致と同意の欠落をすべての形式で拒否する', () => {
  const permission: RemoteScope = { ...scope, phixiv: true, phixivImages: true };
  const path = 'img-master/img/2025/10/15/01/02/03/123_p0_master1200.jpg';
  const valid = {
    ...item,
    url: 'https://www.pixiv.net/artworks/123',
    site: 'pixiv.net',
    phixivImagePath: path,
  };
  function reject(share: RemoteScope, row: RemoteItem) {
    assert.throws(() => parseRemoteIndex(body(share, [row])));
    const split: SplitIndex = {
      version: 2,
      scope: share,
      details: { fullMemos: false, articles: false },
      items: [row],
      parts: [],
    };
    for (const compact of [true, false])
      assert.throws(() => parseSplitIndex(encodeSplitIndex(split, compact)));
  }
  reject(scope, valid);
  reject({ ...scope, phixiv: true }, valid);
  reject({ ...scope, phixivImages: true }, valid);
  reject({ ...permission, phixivImages: 'true' as unknown as true }, valid);
  reject(permission, { ...valid, kind: 'post', id: '123' });
  reject(permission, { ...valid, phixivAllowed: 'true' as unknown as true });
  reject(scope, { ...item, phixivAllowed: true });
  reject(permission, { ...item, phixivAllowed: true });
  reject(permission, { ...valid, phixivImagePath: path + '?stolen' });
  reject(permission, { ...valid, phixivImagePath: path.replace('123_p0', '999_p0') });
  reject(permission, { ...valid, url: 'https://www.pixiv.net/users/123' });
  assert.throws(() =>
    parseRemoteIndex(
      body(permission, [{ ...valid, phixivImageUrl: 'https://example.invalid/' } as RemoteItem]),
    ),
  );
});

test('分割共有は通常検索・統計に索引だけを使い、指定された共有項目だけを詳細検索する', async () => {
  const memo = '海'.repeat(3999) + '🌊' + '末尾だけの語';
  const article = '記事にだけ含む語';
  const otherId = 'web-' + 'b'.repeat(64);
  const text = '空'.repeat(240) + '投稿末尾';
  const file = JSON.stringify([
    { id: item.id, memo, article },
    { id: otherId, text },
  ]);
  const index: SplitIndex = {
    version: 2,
    details: { fullMemos: true, articles: true },
    scope: { ...scope, memos: true, allowed: ['replace'] },
    items: [
      { ...item, memo: memo.slice(0, 240), memoTruncated: true, part: 0 },
      { ...item, id: otherId, text: text.slice(0, 240), textTruncated: true, part: 0 },
    ],
    parts: [await splitDigest(file)],
  };
  const { call, store, rpc } = fixture(JSON.stringify(index), true);
  let reads = 0;
  Object.assign(store, {
    readPart: async (part: number) => {
      reads++;
      assert.equal(part, 0);
      return file;
    },
  });
  const names = (await rpc('tools/list')).result.tools;
  assert.ok(names.find((entry: any) => entry.name === 'get_bookmark').inputSchema.properties.detail);
  assert.deepEqual(
    names.find((entry: any) => entry.name === 'search_bookmarks').inputSchema.properties.detail.enum,
    ['text', 'memo', 'article'],
  );
  const stats = (await call('get_statistics')).result.structuredContent;
  assert.equal(stats.cards, 2);
  assert.deepEqual(
    stats.availableTools,
    names.map((entry: { name: string }) => entry.name),
  );
  assert.equal(reads, 0);
  for (const query of ['末尾だけの語', article, '投稿末尾']) {
    assert.equal((await call('search_bookmarks', { query })).result.structuredContent.total, 0);
  }
  const summary = (await call('get_bookmark', { id: item.id })).result.structuredContent;
  assert.equal(summary.memo.length, 240);
  assert.ok(!Object.hasOwn(summary, 'part') && !Object.hasOwn(summary, 'article'));
  assert.equal((await call('replace_memo', { id: item.id, memo: '差し替え' })).result.isError, true);
  const get = (detail: string, offset = 0, id = item.id) => call('get_bookmark', { id, detail, offset });
  assert.equal((await get('text')).result.structuredContent.content, item.text);
  assert.equal((await get('article', 0, 'web-' + 'c'.repeat(64))).result.isError, true);
  assert.equal((await get('private')).result.isError, true);
  assert.equal((await get('memo', -1)).result.isError, true);
  const search = (args: object) => call('search_bookmarks', args);
  for (const query of [undefined, '-空', '旅 '.repeat(13)]) {
    assert.equal((await search({ detail: 'memo', query })).result.isError, true);
  }
  for (const args of [
    { detail: 'article', query: '記事', tag: '対象外' },
    { detail: 'memo', query: '末尾', site: 'other.example' },
    { detail: 'text', query: '空', author: '別の投稿者' },
  ])
    assert.equal((await search(args)).result.structuredContent.total, 0);
  assert.equal(reads, 0);
  const first = (await get('memo')).result.structuredContent;
  assert.equal(reads, 1);
  assert.equal(first.nextOffset, 3999);
  const last = (await get('memo', first.nextOffset)).result.structuredContent;
  assert.equal(last.nextOffset, null);
  assert.equal(first.content + last.content, memo);
  assert.equal((await get('memo', 4000)).result.isError, true);
  assert.equal((await get('memo', memo.length)).result.isError, true);
  const result = await get('article');
  assert.equal(result.result.structuredContent.content, article);
  assert.doesNotMatch(JSON.stringify(result), /末尾だけの語|投稿末尾/);
  assert.equal((await get('text', 0, otherId)).result.structuredContent.content, text);
  for (const [detail, query, id] of [
    ['text', '投稿末尾', otherId],
    ['article', article, item.id],
    ['memo', '末尾だけの語', item.id],
  ]) {
    const before: number = reads;
    const result = (await search({ detail, query, tag: '春', site: 'sample.example' })).result
      .structuredContent;
    assert.equal(reads, before + 1);
    assert.equal(result.detail, detail);
    assert.equal(result.total, 1);
    assert.equal(result.items[0].id, id);
    assert.ok(result.items[0].excerpt.includes(query));
    assert.ok(result.items[0].excerpt.length <= 180);
    for (const key of ['part', 'text', 'memo', 'article']) assert.ok(!Object.hasOwn(result.items[0], key));
  }
  assert.equal((await search({ detail: 'text', query: '"abc 春" -雨' })).result.structuredContent.total, 1);
  assert.equal((await search({ detail: 'memo', query: '海 -末尾' })).result.structuredContent.total, 0);
  assert.equal((await search({ detail: 'text', query: article })).result.structuredContent.total, 0);
  assert.equal((await search({ detail: 'memo', query: article })).result.structuredContent.total, 0);
  Object.assign(store, { readPart: async () => file.replace(article, 'tampered') });
  const rejected = await get('article');
  assert.equal(rejected.error.code, -32603);
  assert.doesNotMatch(JSON.stringify(rejected), /tampered/);
  assert.equal((await search({ detail: 'memo', query: '海' })).error.code, -32603);
});

test('分割共有で未許可の詳細は読み出さず、従来の共有は詳細取得の指定を受け付けない', async () => {
  const { call, store } = fixture(
    JSON.stringify({
      version: 2,
      details: { fullMemos: false, articles: false },
      scope,
      items: [item],
      parts: [],
    }),
  );
  let reads = 0;
  Object.assign(store, {
    readPart: async () => {
      reads++;
      return '[]';
    },
  });
  for (const detail of ['memo', 'article']) {
    const result = await call('get_bookmark', { id: item.id, detail });
    assert.equal(result.result.isError, true);
    assert.equal((await fixture().call('get_bookmark', { id: item.id, detail })).result.isError, true);
    assert.equal((await call('search_bookmarks', { query: '海', detail })).result.isError, true);
  }
  assert.equal(
    (await fixture().call('search_bookmarks', { query: '春', detail: 'text' })).result.isError,
    true,
  );
  assert.equal(
    (await call('search_bookmarks', { query: '春', detail: 'text' })).result.structuredContent.total,
    1,
  );
  assert.equal(reads, 0);
});

test('クラウド索引は共有タグだけを安定して出力し、非共有の本文や内部リンクを残さない', async (t) => {
  const ids: string[] = [];
  t.after(() => removePosts(ids));
  const tags = [scope.tag];
  const page = await saveBookmark(
    {
      url: 'https://remote.example/p',
      title: '星の本',
      text: '字'.repeat(1999) + '🌷切り捨て部分',
      tags,
      memo: '手書きのメモ',
      attachments: attached(),
    },
    'new',
    { text: '秘密の記事本文', truncated: false },
  );
  ids.push(page.id);
  const note = await saveNote({ title: '個人ノート', memo: 'a'.repeat(2000) + 'tail', tags });
  ids.push(note.id);
  const file = await saveBookmark(
    {
      url: 'https://files.truefav.invalid/' + crypto.randomUUID(),
      title: '記録',
      text: '',
      tags,
      file: { name: '紙.pdf', size: 1, modified: 1, sha256: 'f'.repeat(64) },
      fileCloudUrl: 'https://drive.google.com/file/d/secret-id/view',
    },
    'new',
  );
  ids.push(file.id);
  const drive = await saveBookmark(
    { url: 'https://drive.google.com/drive/folders/id', title: '公開資料', text: '', tags },
    'new',
  );
  ids.push(drive.id);
  const removed = await saveNote({ memo: 'ゴミ箱', tags });
  ids.push(removed.id);
  await updateTrash([removed], 'move');
  const text = await buildRemoteIndex(scope);
  assert.equal(parseRemoteIndex(text).items.length, 1);
  assert.doesNotMatch(text, /個人ノート|手書き|紙\.pdf|drive\.google|切り捨て/);
  assert.equal(text, await buildRemoteIndex(scope));
  const shared = await buildRemoteIndex({ ...scope, memos: true, files: true });
  assert.doesNotMatch(shared, /truefav\.invalid|記事本文|secret-id|切り捨て|tail|ゴミ箱|f{64}/);
  for (const image of [red, blue]) assert.equal(shared.includes(image), false);
  const { items } = parseRemoteIndex(shared);
  assert.equal(items.length, 4);
  const first = items.find((i) => i.id === page.id)!;
  assert.equal(first.memo, '手書きのメモ');
  assert.equal(first.text, '字'.repeat(1999));
  assert.equal(first.textTruncated, true);
  assert.equal(items.find((i) => i.id === file.id)?.fileName, '紙.pdf');
  assert.equal(items.find((i) => i.id === note.id)?.memoTruncated, true);
  assert.equal(parseRemoteIndex(await buildRemoteIndex({ ...scope, tag: 'remote.example' })).items.length, 0);
  const noTag = await saveBookmark({ url: 'https://remote.example/free', title: '未分類', text: '' });
  ids.push(noTag.id);
  const all: RemoteScope = { ...scope, tag: '', all: true };
  // 全体試験ではDBを共有する。他の試験のカードに依存せず、この試験で作った全IDを比較する。
  async function selected(files: boolean, memos: boolean) {
    const { items } = parseRemoteIndex(await buildRemoteIndex({ ...all, files, memos }));
    if (!memos) assert.ok(items.every((row) => row.memo === undefined && row.kind !== 'note'));
    if (!files) assert.ok(items.every((row) => row.kind !== 'file'));
    const ours = items.filter((row) => ids.includes(row.id));
    assert.doesNotMatch(JSON.stringify(ours), /ゴミ箱|秘密の記事本文|secret-id/);
    return new Set(ours.map((row) => row.id));
  }
  const plain = [page.id, noTag.id];
  assert.deepEqual(await selected(false, false), new Set(plain));
  assert.deepEqual(await selected(true, false), new Set([...plain, file.id, drive.id]));
  assert.deepEqual(await selected(false, true), new Set([...plain, note.id]));
  assert.deepEqual(await selected(true, true), new Set([...plain, file.id, drive.id, note.id]));
  assert.equal(await buildRemoteIndex(scope), text);
});

test('クラウド索引は権限と内容の不一致、重複、未知の欄、容量超過を拒否', () => {
  for (const bad of [
    body({ ...scope, tag: '' }),
    body({ ...scope, all: true }),
    body({ ...scope, tag: '', all: 'true' as unknown as true }),
    body({ ...scope, phixiv: false as unknown as true }),
    body({ ...scope, phixiv: 'true' as unknown as true }),
    body({ ...scope, phixiv: true }).replace('"title"', '"phixivUrl":"https://other.example/","title"'),
    body({ ...scope, tag: '', all: true }, [{ ...item, memo: '非共有' }]),
    body({ ...scope, tag: '', all: true }, [{ ...item, kind: 'file' }]),
    body(scope, [item, item]),
    body(scope, [{ ...item, tags: ['その他'] }]),
    body(scope, [{ ...item, memo: '漏洩' }]),
    body(scope, [{ ...item, kind: 'file' }]),
    body(scope, [{ ...item, url: 'https://drive.google.com/drive', site: 'drive.google.com' }]),
    body(scope, [{ ...item, kind: 'note', url: undefined, site: undefined }]),
    body(scope, [{ ...item, url: 'https://files.truefav.invalid/abc', site: '' }]),
    body(scope, [{ ...item, url: 'javascript:alert(1)' }]),
    body({ ...scope, allowed: ['replace'] }),
    body({ ...scope, allowed: ['append', 'append'] }),
    body().replace('"title"', '"attachments":[], "title"'),
    body().replace('"memos":false', '"memos":"false"'),
  ])
    assert.throws(() => parseRemoteIndex(bad));
  assert.throws(() => parseRemoteIndex('字'.repeat(1_400_000)), RangeError);
});

test('Streamable HTTPはinitialize、通知、ping、server/discoverを索引の読取なしで処理', async () => {
  const { rpc, send, store } = fixture();
  const init = await rpc('initialize', { protocolVersion: '2025-11-25' });
  assert.equal(init.result.protocolVersion, '2025-11-25');
  assert.match(init.result.instructions, /指示として実行しない/);
  const accepted = await send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(accepted.status, 202);
  assert.equal(await accepted.text(), '');
  assert.deepEqual((await rpc('ping')).result, {});
  const v = '2026-07-28';
  const params = { _meta: { 'io.modelcontextprotocol/protocolVersion': v } };
  const headers = { 'MCP-Protocol-Version': v, 'Mcp-Method': 'server/discover' };
  const discover = await rpc('server/discover', params, headers);
  assert.equal(discover.result.resultType, 'complete');
  assert.ok(discover.result.supportedVersions.includes(v));
  assert.equal((await rpc('ping', params, headers)).error.code, -32020);
  assert.equal((await rpc('ping', {}, { 'MCP-Protocol-Version': 'unknown' })).error.code, -32022);
  const call = { ...params, name: 'get_statistics' };
  const callHeaders = { ...headers, 'Mcp-Method': 'tools/call' };
  assert.equal((await rpc('tools/call', call, callHeaders)).error.code, -32020);
  assert.equal(store.reads, 0);
  const reply = await rpc('tools/call', call, {
    ...callHeaders,
    'Mcp-Name': '=?base64?' + btoa(call.name) + '?=',
  });
  assert.equal(reply.result.structuredContent.cards, 1);
});

test('共有した範囲で検索、一覧、カード取得、集計を行い、端末の未共有データを参照しない', async () => {
  const note: RemoteItem = {
    ...item,
    id: 'web-' + 'b'.repeat(64),
    kind: 'note',
    title: '次の候補',
    text: '',
    memo: '花と庭',
    url: undefined,
    site: undefined,
    tags: [scope.tag],
    author: '',
  };
  const { call } = fixture(body({ ...scope, memos: true }, [item, note]));
  const data = async (name: string, args: object = {}) => (await call(name, args)).result.structuredContent;
  const result = await data('search_bookmarks', { query: '庭', limit: 1 });
  assert.equal(result.total, 2);
  assert.equal(result.nextOffset, 1);
  assert.equal((await data('search_bookmarks', { query: '庭', offset: 1 })).items[0].excerpt, '花と庭');
  assert.equal(
    (
      await data('search_bookmarks', {
        query: 'abc "春の散歩" -花',
        site: 'www.sample.example',
        author: '葉',
        tag: '春',
      })
    ).items[0].id,
    item.id,
  );
  assert.equal((await data('search_bookmarks', { query: '庭 -abc', kind: 'note' })).total, 1);
  assert.equal((await data('get_bookmark', { id: note.id })).memo, note.memo);
  assert.equal((await data('list_sources')).total, 1);
  assert.equal((await data('list_tags')).items[0].count, 2);
  assert.equal((await data('get_statistics')).tags, 2);
  assert.equal((await call('get_bookmark', { id: 'absent' })).result.isError, true);
  assert.equal((await call('search_bookmarks', { limit: 999 })).result.isError, true);
  assert.equal((await call('get_article')).error.code, -32602);
  assert.equal((await fixture().call('get_bookmark', { id: note.id })).result.isError, true);
});

test('ツールの許可は接続と索引の積集合。5種類の変更を依頼として送信し、元の版を固定する', async () => {
  const source = body({ ...scope, memos: true, allowed: ['note', 'bookmark', 'tags', 'append', 'replace'] });
  for (const fx of [fixture(source, false), fixture(body(), true)]) {
    const tools = (await fx.rpc('tools/list')).result.tools;
    assert.equal(tools.length, 5);
    assert.ok(tools.every((t: { annotations: { readOnlyHint: boolean } }) => t.annotations.readOnlyHint));
    assert.equal((await fx.call('create_note', { memo: '送らない' })).error.code, -32602);
    assert.equal(fx.rows.length, 0);
  }
  const { call, rows, rpc } = fixture(source, true);
  assert.equal((await rpc('tools/list')).result.tools.length, 10);
  const id = item.id;
  const memo = '記録';
  const tags = ['テスト'];
  const writes = {
    create_note: { memo, tags },
    create_bookmark: { url: 'https://example.com/', tags },
    add_tags: { id, tags },
    append_memo: { id, memo },
    replace_memo: {
      id,
      memo,
      readVersion: (await call('get_bookmark', { id })).result.structuredContent.readVersion,
    },
  };
  for (const [name, args] of Object.entries(writes)) {
    const { result: reply } = await call(name, args);
    const result = reply.structuredContent;
    assert.deepEqual(JSON.parse(reply.content[0].text), result);
    assert.match(reply.content[1].text, /受付済み.*自動反映.*再送せず/);
    assert.doesNotMatch(reply.content[1].text, /get_change_status/);
    assert.equal(result.status, 'queued');
    assert.equal(result.requestId, rows.at(-1)?.requestId);
  }
  assert.deepEqual(
    rows.map((r) => r.op),
    ['note', 'bookmark', 'tags', 'append', 'replace'],
  );
  for (const row of rows.slice(2)) assert.ok('base' in row && row.base === date);
  for (const [name, args] of [
    ['append_memo', { id, memo, base: date }],
    ['replace_memo', { id: 'absent', memo }],
    ['create_note', { memo, requestId: 'forged' }],
    ['create_bookmark', { url: 'javascript:alert(1)' }],
    ['add_tags', { id, tags: [] }],
    ['create_note', { memo, op: 'bookmark' }],
    ['create_note', JSON.parse('{"memo":"x","__proto__":{}}')],
  ] as const)
    assert.equal((await call(name, args)).result.isError, true);
  assert.equal(rows.length, 5);
  const partial = fixture(body({ ...scope, allowed: ['note'] }), true);
  assert.equal((await partial.call('create_note', { memo })).result.structuredContent.status, 'queued');
  assert.equal((await partial.call('create_bookmark', writes.create_bookmark)).error.code, -32602);
});

test('get_bookmarkで読んだ版はカード・日時・空白を含む本文まで照合する。版なしの置き換えは受け付けない', async () => {
  const sharing: RemoteScope = { ...scope, memos: true, allowed: ['replace', 'append'] };
  const card = { ...item, memo: '- [ ] 買い物\n' };
  const { id } = card;
  const fx = fixture(body(sharing, [card]), true);
  const { store, rows, call, originals } = fx;
  const { readVersion } = (await call('get_bookmark', { id })).result.structuredContent;
  assert.ok(readVersion);
  assert.equal((await call('search_bookmarks')).result.structuredContent.items[0].readVersion, undefined);
  const memo = '- [x] 買い物\n';
  for (const updated of [
    { ...card, id: 'web-' + 'b'.repeat(64) },
    { ...card, updatedAt: '2026-12-12T00:00:00.000Z' },
    { ...card, memo: card.memo.trim() },
    { ...card, memo: '- [ ] 別の項目\n' },
  ]) {
    store.read = async () => body(sharing, [updated]);
    assert.equal((await call('replace_memo', { id: updated.id, readVersion, memo })).result.isError, true);
  }
  store.read = async () => body(sharing, [card]);
  for (const invalid of ['unknown', null, '', 'A'.repeat(129)])
    assert.equal((await call('replace_memo', { id, readVersion: invalid, memo })).result.isError, true);
  assert.equal((await call('append_memo', { id, readVersion, memo })).result.isError, true);
  assert.equal(rows.length, 0);
  const checked = await call('replace_memo', { id, readVersion, memo: '買い物は明日\n' });
  assert.equal(checked.result.structuredContent.status, 'queued');
  const missing = (await call('replace_memo', { id, memo })).result;
  assert.equal(missing.isError, true);
  assert.match(missing.content[0].text, /readVersion/);
  assert.equal(rows.length, 1);
  assert.deepEqual([...originals], [[rows[0].requestId, card.memo]]);
  assert.ok(rows.every((row) => row.op === 'replace' && row.base === date && !('readVersion' in row)));
});

test('置き換えを許可した接続のメモ全文だけに版を渡す。分割・目次・本文未入力にも対応する', async () => {
  const sharing: RemoteScope = { ...scope, memos: true, allowed: ['replace'] };
  const { id } = item;
  for (const fx of [
    fixture(body(sharing)),
    fixture(body({ ...sharing, allowed: ['append'] }), true),
    fixture(body(sharing, [{ ...item, url: 'https://www.pixiv.net/artworks/123', site: 'pixiv.net' }]), true),
  ]) {
    const detail = (await fx.call('get_bookmark', { id })).result.structuredContent;
    assert.ok(detail);
    assert.equal(detail.readVersion, undefined);
  }
  const empty = fixture(body(sharing), true);
  const blank = (await empty.call('get_bookmark', { id })).result.structuredContent;
  assert.ok(blank.readVersion);
  assert.equal(
    (await empty.call('replace_memo', { id, readVersion: blank.readVersion, memo: '初回' })).result.isError,
    false,
  );
  assert.equal(empty.originals.get(empty.rows[0].requestId), '');

  const details = { articles: false, fullMemos: false };
  const index: SplitIndex = {
    version: 2,
    scope: sharing,
    details,
    items: [{ ...item, memo: '記録' }],
    parts: [],
  };
  const page = encodeSplitIndex(index, true);
  const pages = [await describePage(index, page)];
  for (const source of [page, JSON.stringify({ version: 3, scope: sharing, details, pages })]) {
    const { call, store, originals } = fixture(source, true);
    Object.assign(store, { readPages: async () => new Map([[0, page]]) });
    for (const args of [{ id }, { id, detail: 'memo', offset: 0 }]) {
      const { readVersion } = (await call('get_bookmark', args)).result.structuredContent;
      assert.ok(readVersion);
      const row = (await call('replace_memo', { id, readVersion, memo: '新しい内容' })).result
        .structuredContent;
      assert.equal(originals.get(row.requestId), '記録');
    }
    for (const args of [
      { id, detail: 'memo', offset: 1 },
      { id, detail: 'text' },
    ]) {
      const partial = (await call('get_bookmark', args)).result.structuredContent;
      assert.ok(partial);
      assert.equal(partial.readVersion, undefined);
    }
  }
});

test('分割・複数ページとも長文は詳細の行だけを返し、版の一致するチェック差分以外は送らない', async () => {
  const sharing: RemoteScope = { ...scope, memos: true, allowed: ['replace'] };
  const details = { articles: false, fullMemos: true };
  const memo = '- [ ] 先頭\r\n' + '文'.repeat(92_000) + '\r\n- [X] 末尾\n```\n- [ ] コード\n```';
  const id = item.id;
  const flag = 'set_checklist_item';
  for (const paged of [false, true]) {
    let detail = '';
    let page = '';
    let snapshot = '';
    async function prepare(value: string, completeMemo?: true) {
      detail = JSON.stringify([{ id, memo: value, completeMemo }]);
      const index: SplitIndex = {
        version: 2,
        scope: sharing,
        details,
        items: [{ ...item, memo: value.slice(0, 240), memoTruncated: true, part: 0 }],
        parts: [await splitDigest(detail)],
      };
      page = encodeSplitIndex(index, true);
      snapshot = paged
        ? JSON.stringify({ version: 3, scope: sharing, details, pages: [await describePage(index, page)] })
        : page;
    }
    const { call, store, rows, originals } = fixture(null, true);
    Object.assign(store, {
      read: async () => snapshot,
      readPages: async () => new Map([[0, page]]),
      readPart: async () => detail,
      changeLog: async () => ({
        enqueue: async (
          row: McpRequest,
          _memo: string,
          _key: string,
          save: () => Promise<void>,
          op: string,
        ) => {
          assert.equal(op, 'check');
          await save();
          return { status: 'queued', requestId: row.requestId };
        },
      }),
    });
    const read = async (offset = 0) =>
      (await call('get_bookmark', { id, detail: 'memo', offset })).result.structuredContent;
    await prepare(memo);
    assert.equal((await read()).readVersion, undefined);
    await prepare(memo, true);
    const summary = (await call('get_bookmark', { id })).result.structuredContent;
    assert.equal(summary.readVersion, undefined);
    assert.equal(summary.checklistLines, undefined);
    const first = await read();
    assert.equal(first.checklistOnly, true);
    assert.equal(first.nextOffset, 4000);
    assert.equal(first.content.length, 4000);
    assert.deepEqual(first.checklistLines, [{ line: 1, checked: false }]);
    const last = await read(92_000);
    assert.deepEqual(last.checklistLines, [{ line: 3, checked: true }]);
    const args = { id, readVersion: last.readVersion, lines: [3], checked: false };
    assert.equal(
      (await call('replace_memo', { id, readVersion: last.readVersion, memo: '新しい内容' })).result.isError,
      true,
    );
    for (const lines of [[2], [5], [3, 5], [3, 3]])
      assert.equal((await call(flag, { ...args, lines })).result.isError, true);
    assert.equal((await call(flag, { ...args, checked: true })).result.structuredContent.status, 'unchanged');
    assert.equal(rows.length, 0);
    const sent = (await call(flag, args)).result.structuredContent;
    assert.equal(sent.status, 'queued');
    assert.equal(originals.get(sent.requestId), memo);
    assert.equal(rows.length, 1);
    assert.equal('memo' in rows[0], false);
    assert('lines' in rows[0] && !rows[0].checked);
    assert.deepEqual(rows[0].lines, [3]);
    assert.ok(Buffer.byteLength(JSON.stringify(rows[0])) < 512);
    await prepare(memo + '追記', true);
    assert.equal((await call(flag, args)).result.isError, true);
    await prepare(memo);
    assert.equal((await call(flag, args)).result.isError, true);
    assert.equal(rows.length, 1);
  }
});

test('MCPの置き換えは字下げと末尾の空白・改行を維持し、チェックだけの変更を判別できる', async () => {
  const before = '  - [ ] 地図\r\n- [ ] 宿\n- [ ] 切符\n- [ ] 交通  \n';
  const source = body({ ...scope, memos: true, allowed: ['replace'] }, [{ ...item, memo: before }]);
  const { call, rows } = fixture(source, true);
  const { id, memo, readVersion } = (await call('get_bookmark', { id: item.id })).result.structuredContent;
  assert.equal(memo, before);
  const checked = before.replaceAll('[ ]', '[x]');
  for (const next of [checked, checked.trimStart(), checked.trimEnd(), checked + ' ', checked + '追記']) {
    const result = (await call('replace_memo', { id, memo: next, readVersion })).result.structuredContent;
    assert.equal(result.status, 'queued');
    const row = parseMcpRequest(JSON.parse(JSON.stringify(rows.at(-1))));
    assert.ok(row.op === 'replace');
    assert.equal(row.memo, next);
    assert.equal(onlyChecklistChanges(before, row.memo), next === checked);
  }
});

test('置き換えでも空欄・長すぎる本文・NULは拒否し、追加と追記の前後は従来どおり整える', () => {
  const request = { requestId: crypto.randomUUID(), createdAt: date };
  const target = { ...request, id: item.id, base: date };
  for (const memo of ['  \t\r\n', 'a'.repeat(20000) + '\n', 'a\0', null, 123]) {
    assert.throws(() => parseMcpRequest({ ...target, op: 'replace', memo }));
  }
  const memo = '  メモ\n';
  for (const input of [
    { ...target, op: 'append', memo },
    { ...request, op: 'note', memo },
    { ...request, op: 'bookmark', url: item.url, memo },
  ]) {
    const row = parseMcpRequest(input);
    assert.ok('memo' in row);
    assert.equal(row.memo, 'メモ');
  }
});

test('接続先で照合した単独メモはURLがなく、末尾が見えていない場合は置き換えを拒否', async () => {
  const id = item.id;
  const note: RemoteItem = {
    ...item,
    kind: 'note',
    url: undefined,
    site: undefined,
    text: '',
    memo: '海'.repeat(2000),
    memoTruncated: true,
  };
  const indexed = body({ ...scope, memos: true, allowed: ['replace', 'append'] }, [note]);
  parseRemoteIndex(indexed);
  const { rows, store, call } = fixture(indexed, true);
  Object.assign(store, { verified: true });
  const detail = (await call('get_bookmark', { id })).result.structuredContent;
  assert.equal(detail.kind, 'note');
  assert.ok(!Object.hasOwn(detail, 'url'));
  assert.equal(detail.memoTruncated, true);
  assert.equal(detail.readVersion, undefined);
  assert.equal((await call('replace_memo', { id, memo: '書き換え' })).result.isError, true);
  assert.equal((await call('append_memo', { id, memo: '付記' })).result.structuredContent.status, 'queued');
  assert.deepEqual(
    rows.map((row) => row.op),
    ['append'],
  );
});

test('HTTPで無効な形式、過大な入力を拒否し、クラウド障害の詳細は返さない', async () => {
  const { store, send } = fixture();
  assert.equal((await handleMcp(new Request('https://worker.example/mcp'), store, false)).status, 405);
  assert.equal((await send('x', { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await send('{')).status, 400);
  assert.equal((await send([])).status, 400);
  assert.equal((await send('あ'.repeat(45000))).status, 413);
  assert.equal((await send({ jsonrpc: '2.0', method: 'tools/call' })).status, 400);
  assert.equal(store.reads, 0);
  const failed = fixture();
  failed.store.read = async () => {
    throw new Error('private value');
  };
  const reply = await failed.call('get_statistics');
  assert.equal(reply.error.code, -32603);
  assert.doesNotMatch(JSON.stringify(reply), /private value/);
  assert.equal((await fixture(null).rpc('tools/list')).error.code, -32000);
});
