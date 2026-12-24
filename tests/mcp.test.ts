import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import 'fake-indexeddb/auto';
import { writeBackup } from '../src/lib/backup';
import { attached, blue, red } from './image-fixture';
import { normalizeAttachments } from '../src/lib/attachments';
import {
  removePosts,
  saveBookmark,
  savePost,
  updateAnnotations,
  updateMemo,
  updateTags,
} from '../src/lib/repository';

const server = resolve('mcp/server.mjs');

function run(args: string[], input = '') {
  const res = spawnSync(process.execPath, [server, ...args], {
    input,
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true,
    cwd: tmpdir(),
  });
  if (res.error) throw res.error;
  return res;
}

const rpc = (method: string, params: object = {}) => ({ jsonrpc: '2.0', method, params });
const tool = (name: string, args: object = {}) => rpc('tools/call', { name, arguments: args });
const init = rpc('initialize', {
  protocolVersion: '2025-11-25',
  capabilities: {},
  clientInfo: { name: 'test', version: '1' },
});

function request(args: string[], batch: object[], modern = false) {
  const lines = batch.map((req, id) => JSON.stringify({ id, ...req }));
  if (!modern)
    lines.unshift(JSON.stringify({ id: 'ready', ...init }), JSON.stringify(rpc('notifications/initialized')));
  const result = run(args, lines.join('\r\n') + '\r\n');
  assert.equal(result.status, 0, result.stderr);
  const replies = result.stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  if (!modern) {
    const ready = replies.shift();
    assert.equal(ready.id, 'ready');
    assert.equal(ready.result.protocolVersion, '2025-11-25');
    assert.equal(ready.result.serverInfo.name, 'truefav');
    assert.deepEqual(Object.keys(ready.result.capabilities), ['tools']);
  }
  assert.deepEqual(
    replies.map((x) => x.id),
    batch.map((_, i) => i),
  );
  for (const reply of replies) {
    if (reply.result?.structuredContent)
      assert.deepEqual(JSON.parse(reply.result.content[0].text), reply.result.structuredContent);
  }
  return replies;
}

// Wait for each reply before changing the file, keeping the same server process alive.
async function withSession(
  args: string[],
  check: (call: (request: object) => Promise<any>) => Promise<void>,
) {
  const child = spawn(process.execPath, [server, ...args], {
    windowsHide: true,
    cwd: tmpdir(),
    timeout: 15000,
  });
  const closed = once(child, 'close');
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let id = 0;

  async function call(request: object) {
    child.stdin.write(JSON.stringify({ id: ++id, ...request }) + '\n');
    const line = await lines.next();
    assert.ok(!line.done, 'MCP server exited before replying');
    const reply = JSON.parse(line.value);
    assert.equal(reply.id, id);
    assert.ok(reply.result, JSON.stringify(reply.error));
    return reply.result;
  }

  try {
    await call(init);
    child.stdin.write(JSON.stringify(rpc('notifications/initialized')) + '\n');
    await check(call);
  } finally {
    child.stdin.end();
    const [code] = await closed;
    assert.equal(code, 0);
  }
}

test('MCP over stdio searches sample body, author, work tags, related X posts and paginates', () => {
  const [ping, list, hit, detail, body, related, work, author, first, next, sources, tags] = request(
    ['--demo'],
    [
      rpc('ping'),
      rpc('tools/list'),
      tool('search_bookmarks', { query: 'ネルドリップ', tag: '珈琲', kind: 'articles' }),
      tool('get_bookmark', { id: 'demo-1' }),
      tool('get_article', { id: 'demo-1', limit: 6 }),
      tool('get_related', { id: 'demo-1' }),
      tool('search_bookmarks', { query: '水彩画' }),
      tool('search_bookmarks', { author: 'coffee_sample', site: 'mobile.twitter.com' }),
      tool('search_bookmarks', { limit: 1 }),
      tool('search_bookmarks', { offset: 1, limit: 1 }),
      tool('list_sources', { limit: 20 }),
      tool('list_tags', { group: 'work', limit: 20 }),
    ],
  ).map((x) => x.result.structuredContent ?? x.result);
  assert.deepEqual(ping, {});
  assert.equal(list.tools.length, 7);
  assert.ok(list.tools.every((t: any) => t.annotations.readOnlyHint && !t.annotations.openWorldHint));
  assert.equal(hit.demo, true);
  assert.equal(hit.total, 1);
  assert.equal(hit.items[0].id, 'demo-1');
  assert.match(hit.items[0].excerpt, /ネルドリップ/);
  assert.doesNotMatch(detail.text, /ネルドリップ/);
  assert.equal(body.text, '改札から5分');
  assert.equal(body.nextOffset, 6);
  assert.ok(related.items.some((item: any) => item.id === author.items[0].id));
  assert.equal(work.items[0].site, 'seiga.nicovideo.jp');
  assert.equal(work.items[0].author, '街角スケッチ');
  assert.equal(first.nextOffset, 1);
  assert.notEqual(first.items[0].id, next.items[0].id);
  assert.ok(sources.items.some((item: any) => item.name === 'x.com'));
  assert.ok(tags.items.some((item: any) => item.name === '水彩画'));
});

test('MCP supports stateless discovery and rejects unsupported versions, tools, paths and invalid inputs', () => {
  const meta = (version: string) => ({
    'io.modelcontextprotocol/protocolVersion': version,
    'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' },
    'io.modelcontextprotocol/clientCapabilities': {},
  });
  const _meta = meta('2026-07-28');
  const [discovery, list, stats, unknown] = request(
    [],
    [
      rpc('server/discover', { _meta }),
      rpc('tools/list', { _meta }),
      rpc('tools/call', { _meta, name: 'get_statistics' }),
      rpc('tools/list', { _meta: meta('1900-01-01') }),
    ],
    true,
  );
  assert.ok(discovery.result.supportedVersions.includes('2026-07-28'));
  assert.equal(list.result.cacheScope, 'private');
  assert.equal(stats.result.resultType, 'complete');
  assert.ok(stats.result.structuredContent.cards > 0);
  assert.equal(unknown.error.code, -32022);
  const [method, write, ...errors] = request(
    [],
    [
      rpc('resources/read'),
      tool('delete_bookmark'),
      tool('search_bookmarks', { file: 'other.jsonl' }),
      tool('list_sources', { limit: 21 }),
      tool('search_bookmarks', { saved_from: '2026-02-30' }),
      tool('get_bookmark'),
      tool('get_bookmark', { id: 'demo-1', offset: -1 }),
      tool('search_bookmarks', { constructor: 'foo' }),
    ],
  );
  assert.equal(method.error.code, -32601);
  assert.equal(write.error.code, -32602);
  assert.ok(errors.every((r) => r.result.isError));
});

test('JSONL snapshot enforces scopes on search, counts, details, relations and archived text without writing to the file', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'truefav-mcp-'));
  const file = join(dir, '移行 テスト.jsonl');
  const ids: string[] = [];
  try {
    const page = await saveBookmark(
      { url: 'https://mcp.example/a', title: '共有する記事', text: '概要だけ' },
      'capture',
      { text: '月🌙探査の記録', truncated: true },
    );
    ids.push(page.id);
    await updateMemo(page.id, '秘密のメモ');
    await updateTags([page.id], ['mcp.example', '共有用']);
    const hidden = await saveBookmark({
      url: 'https://mcp.example/b',
      title: '対象外の記録',
      text: '対象外の概要',
    });
    ids.push(hidden.id);
    await updateTags([hidden.id], ['非公開']);
    const x = await savePost({
      kind: 'post',
      id: '3141592653577',
      source: 'like',
      text: '他サイトの投稿',
      links: [page.url],
      media: [],
      url: 'https://x.com/example/status/3141592653577',
      author: { name: '共有対象外', handle: 'example' },
      postedAt: null,
    });
    ids.push(x.id);
    await updateTags([x.id], ['共有用']);
    const parts: Blob[] = [];
    await writeBackup(async (bytes) => {
      parts.push(bytes);
    });
    const raw = await new Blob(parts).text();
    writeFileSync(file, raw);
    const scoped = ['--file', file, '--site', 'mcp.example', '--tag', '共有用'];
    const response = request(scoped, [
      rpc('tools/list'),
      tool('get_statistics'),
      tool('get_bookmark', { id: page.id }),
      tool('get_article', { id: page.id }),
      tool('get_bookmark', { id: hidden.id }),
      tool('get_related', { id: page.id }),
      tool('search_bookmarks', { query: '秘密' }),
      tool('search_bookmarks', { query: '探査' }),
      tool('list_tags'),
      tool('list_sources'),
      tool('search_bookmarks', { site: 'x.com' }),
    ]);
    assert.doesNotMatch(JSON.stringify(response), /秘密|探査|非公開|対象外|他サイト|移行 テスト/);
    const [list, stats, detail, body, blocked, related, memoHit, bodyHit, tags, sources, other] =
      response.map((x) => x.result?.structuredContent ?? x.result ?? x.error);
    assert.equal(list.tools.length, 6);
    assert.equal(stats.demo, false);
    assert.equal(stats.cards, 1);
    assert.equal(stats.articles, 0);
    assert.equal(detail.text, '概要だけ');
    assert.equal(Object.hasOwn(detail, 'memo'), false);
    assert.equal(body.code, -32602);
    assert.equal(blocked.isError, true);
    assert.deepEqual([related.total, memoHit.total, bodyHit.total, other.total], [0, 0, 0, 0]);
    assert.deepEqual(tags.items, [{ name: '共有用', count: 1 }]);
    assert.deepEqual(sources.items, [{ name: 'mcp.example', count: 1 }]);
    const [allowed, full, match] = request(
      [...scoped, '--articles', '--memos'],
      [
        tool('get_bookmark', { id: page.id }),
        tool('get_article', { id: page.id, offset: 1, limit: 1 }),
        tool('search_bookmarks', { query: '探査 秘密 -対象外' }),
      ],
    ).map((x) => x.result.structuredContent);
    assert.equal(allowed.memo, '秘密のメモ');
    assert.equal(full.truncated, true);
    assert.equal(full.text, '🌙');
    assert.equal(full.nextOffset, 2);
    assert.equal(match.total, 1);
    assert.match(match.items[0].excerpt, /月🌙探査/);
    const [memoPage, noBody] = request(
      [...scoped, '--memos'],
      [tool('get_bookmark', { id: page.id, limit: 2 }), tool('search_bookmarks', { query: '探査' })],
    ).map((x) => x.result.structuredContent);
    assert.equal(memoPage.memo, '秘密');
    assert.equal(memoPage.memoNextOffset, 2);
    assert.equal(noBody.total, 0);
    const [noMemo, bodyOnly] = request(
      [...scoped, '--articles'],
      [tool('search_bookmarks', { query: '秘密' }), tool('get_article', { id: page.id })],
    ).map((x) => x.result.structuredContent);
    assert.equal(noMemo.total, 0);
    assert.equal(bodyOnly.text, '月🌙探査の記録');
    assert.equal(readFileSync(file, 'utf8'), raw);
    // The complete hash chain must verify, including cards outside the allowlist.
    writeFileSync(file, raw.replace('対象外の記録', '破損した行'));
    const [bad] = request(scoped, [tool('search_bookmarks')]);
    assert.equal(bad.result.isError, true);
    assert.doesNotMatch(JSON.stringify(bad), /共有する記事|移行 テスト/);
    assert.equal(run([...scoped, '--check']).status, 1);
  } finally {
    try {
      unlinkSync(file);
    } catch {}
    rmdirSync(dir);
    await removePosts(ids);
  }
});

test('通常バックアップのファイルカードは --files で許可されるまで検索・集計・詳細に出さない', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'truefav-files-'));
  const file = join(dir, 'backup.jsonl');
  const tag = 'ファイル共有テスト';
  const cloud = await saveBookmark({
    url: 'https://www.dropbox.com/scl/fi/fixture/budget.pdf?rlkey=private-link',
    title: '予算資料',
    text: '概要のみ',
  });
  const local = await saveBookmark({
    url: 'https://files.truefav.invalid/' + crypto.randomUUID(),
    title: '会議資料',
    text: '',
    memo: '共有前メモ',
    file: { name: '議事録.xlsx', size: 2560, modified: 1740000000000, sha256: 'b'.repeat(64) },
  });
  const other = await saveBookmark({ url: 'https://1drv.ms/w/s!unlisted', title: '別のタグ', text: '' });
  const folder = await saveBookmark({
    url: 'https://drive.google.com/drive/folders/private-folder',
    title: '資料フォルダー',
    text: '',
  });
  t.after(async () => {
    await removePosts([cloud.id, local.id, other.id, folder.id]);
    try {
      unlinkSync(file);
    } catch {}
    rmdirSync(dir);
  });
  await updateTags([cloud.id, local.id, folder.id], [tag]);
  await updateTags([other.id], ['非公開']);
  const chunks: Blob[] = [];
  await writeBackup(async (chunk) => {
    chunks.push(chunk);
  });
  const raw = await new Blob(chunks).text();
  assert.ok(raw.includes('b'.repeat(64)));
  writeFileSync(file, raw);

  const base = ['--file', file, '--tag', tag];
  const [stats, hits, tags, sources, detail, related] = request(
    [...base, '--articles', '--images', '--memos'],
    [
      tool('get_statistics'),
      tool('search_bookmarks', { kind: 'files' }),
      tool('list_tags'),
      tool('list_sources'),
      tool('get_bookmark', { id: local.id }),
      tool('get_related', { id: cloud.id }),
    ],
  ).map((r) => r.result.structuredContent ?? r.result);
  assert.equal(stats.files, undefined);
  assert.deepEqual([stats.cards, hits.total, tags.total, sources.total], [0, 0, 0, 0]);
  assert.ok(detail.isError && related.isError);

  const enabled = [...base, '--files'];
  const replies = request(enabled, [
    tool('get_statistics'),
    tool('search_bookmarks', { kind: 'files' }),
    tool('search_bookmarks', { query: '議事録' }),
    tool('get_bookmark', { id: local.id }),
    tool('get_bookmark', { id: cloud.id }),
    tool('list_sources'),
    tool('get_bookmark', { id: other.id }),
  ]);
  assert.doesNotMatch(JSON.stringify(replies), /files\.truefav|b{64}|sha256|共有前メモ|非公開|別のタグ/);
  const [counts, all, byName, device, shared, domains, denied] = replies.map(
    (r) => r.result.structuredContent ?? r.result,
  );
  // フォルダーにも --files が必要だが、ファイル単体の検索結果には出ない。
  assert.equal(counts.files, 3);
  assert.equal(counts.cards, 3);
  assert.equal(all.total, 2);
  assert.equal(byName.total, 1);
  assert.equal(byName.items[0].id, local.id);
  assert.equal(device.url, undefined);
  assert.equal(device.site, undefined);
  assert.deepEqual(device.file, {
    provider: 'local',
    type: 'sheet',
    name: '議事録.xlsx',
    size: 2560,
    modified: 1740000000000,
  });
  assert.equal(shared.url, cloud.url);
  assert.deepEqual(shared.file, { provider: 'dropbox', name: 'budget.pdf', type: 'pdf' });
  assert.deepEqual(
    new Set(domains.items.map((item: { name: string }) => item.name)),
    new Set(['dropbox.com', 'drive.google.com']),
  );
  assert.equal(denied.isError, true);
  const [memo] = request([...enabled, '--memos'], [tool('get_bookmark', { id: local.id })]);
  assert.equal(memo.result.structuredContent.memo, '共有前メモ');
  assert.equal(readFileSync(file, 'utf8'), raw);
});

test('phixivは共有済みの作品の検索・詳細・関連にだけ付く。自動更新はアプリの許可に従う', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'truefav-phixiv-'));
  const file = join(dir, 'pixiv.jsonl');
  const tag = '共有範囲のテストphixiv';
  const path = 'img-master/img/2026/02/03/04/05/06/24003344_p0_master1200.jpg';
  const direct = 'https://www.phixiv.net/i/' + path;
  const artwork = await saveBookmark({
    url: 'https://www.pixiv.net/artworks/24003344',
    title: '風景の絵',
    pixiv: { previewUrl: 'https://i.pximg.net/' + path },
    text: '',
    memo: '編集メモ',
  });
  await updateAnnotations(artwork.id, { text: '作品の説明' });
  const author = await saveBookmark({ url: 'https://www.pixiv.net/users/24003344', title: '作者', text: '' });
  const hidden = await saveBookmark({
    url: 'https://www.pixiv.net/artworks/24005566',
    title: '未共有',
    text: '',
  });
  const post = await savePost({
    kind: 'post',
    id: '3141592653588',
    source: 'like',
    text: '紹介',
    links: [artwork.url],
    media: [],
    url: 'https://x.com/example/status/3141592653588',
    author: { name: '例', handle: 'example' },
    postedAt: null,
  });
  const shared = [artwork.id, author.id, post.id];
  t.after(async () => {
    await removePosts([...shared, hidden.id]);
    unlinkSync(file);
    rmdirSync(dir);
  });
  await updateTags(shared, [tag]);
  async function snapshot(phixiv?: boolean, phixivImages = false, artworkGrants = ['24003344']) {
    const parts: Blob[] = [];
    await writeBackup(
      async (part) => {
        parts.push(part);
      },
      undefined,
      undefined,
      phixiv === undefined
        ? undefined
        : {
            articles: false,
            phixiv,
            phixivImages,
            artworkGrants,
            project: (p) => (shared.includes(p.id) ? p : undefined),
          },
    );
    const contents = await new Blob(parts).text();
    writeFileSync(file, contents);
    return contents;
  }

  const args = ['--file', file, '--tag', tag];
  const detail = tool('get_bookmark', { id: artwork.id });
  const expected = 'https://www.phixiv.net/artworks/24003344';
  const normal = await snapshot();
  assert.equal(JSON.parse(normal.split('\n')[0]).mcp, undefined);
  assert.equal(request([...args, '--images'], [detail])[0].result.structuredContent.phixivUrl, undefined);
  const legacy = [...args, '--phixiv', '--phixiv-images', '--memos'];
  const denied = request(legacy, [detail])[0].result.structuredContent;
  assert.equal(denied.url, artwork.url);
  assert.equal(denied.phixivUrl, undefined);
  assert.equal(denied.phixivImageUrl, undefined);
  assert.equal(denied.memo, undefined);
  assert.doesNotMatch(JSON.stringify(denied), /作品の説明|編集メモ/);
  const granted = [...args, '--phixiv', '--phixiv-work', '24003344', '--memos'];
  const [results, card, related, blocked] = request(granted, [
    tool('search_bookmarks'),
    detail,
    tool('get_related', { id: post.id }),
    tool('get_bookmark', { id: hidden.id }),
  ]).map((reply) => reply.result);
  const items = results.structuredContent.items;
  assert.equal(items.length, 3);
  assert.equal(blocked.isError, true);
  for (const item of [
    items.find((p: { id: string }) => p.id === artwork.id),
    card.structuredContent,
    related.structuredContent.items[0],
  ]) {
    assert.equal(item.url, artwork.url);
    assert.equal(item.phixivUrl, expected);
    assert.equal(item.phixivImageUrl, undefined);
  }
  assert.equal(items.filter((p: { phixivUrl?: string }) => p.phixivUrl).length, 1);
  assert.equal(card.content.length, 1);
  assert.equal(card.structuredContent.memo, '編集メモ');
  assert.match(card.structuredContent.text, /作品の説明/);

  const both = [...granted, '--phixiv-images'];
  const images = request(both, [tool('search_bookmarks'), detail, tool('get_related', { id: post.id })]).map(
    (reply) => reply.result.structuredContent,
  );
  assert.deepEqual(
    images[0].items
      .filter((p: { phixivImageUrl?: string }) => p.phixivImageUrl)
      .map((p: { id: string }) => p.id),
    [artwork.id],
  );
  assert.equal(images[1].phixivImageUrl, direct);
  assert.equal(images[2].items[0].phixivImageUrl, direct);
  await snapshot(true, true, []);
  assert.equal(request(both, [detail])[0].result.structuredContent.phixivUrl, undefined);
  // 旧ヘッダーだけの許可や他作品からコピーされた許可は、検査値の正しいファイルでも受け付けない。
  for (const [mcp, phixivArtwork] of [
    [{ phixiv: true, phixivImages: true }, undefined],
    [{ phixiv: false, phixivPerWork: true, phixivImages: true }, '24003345'],
  ]) {
    const lines = [
      JSON.stringify({ ...JSON.parse(normal.split('\n')[0]), mcp }),
      JSON.stringify({
        post: { ...artwork, text: '作品の説明', textEdited: true, tags: [tag], attachments: attached() },
        phixivArtwork,
        phixivImagePath: path,
      }),
    ];
    const hash = lines.reduce(
      (previous, line) =>
        createHash('sha256')
          .update(previous + line + '\n')
          .digest('hex'),
      '',
    );
    writeFileSync(
      file,
      [...lines, JSON.stringify({ end: true, count: 1, articles: 0, hash }), ''].join('\n'),
    );
    const [row, attachment] = request(
      [...both, '--images'],
      [detail, tool('get_attachment', { id: artwork.id, index: 1 })],
    ).map((reply) => reply.result);
    assert.equal(row.structuredContent.url, artwork.url);
    assert.equal(row.structuredContent.attachmentCount, 0);
    assert.doesNotMatch(JSON.stringify(row), /phixivUrl|phixivImageUrl|作品の説明|編集メモ/);
    assert.equal(attachment.isError, true);
  }
  await snapshot(true);
  assert.equal(request(both, [detail])[0].result.structuredContent.phixivImageUrl, undefined);
  await withSession([...args, '--follow'], async (call) => {
    assert.equal((await call(detail)).structuredContent.phixivUrl, expected);
    await snapshot(true, true);
    assert.equal((await call(detail)).structuredContent.phixivImageUrl, direct);
    await snapshot(true, true, []);
    assert.equal((await call(detail)).structuredContent.phixivUrl, undefined);
    await snapshot(true);
    assert.equal((await call(detail)).structuredContent.phixivImageUrl, undefined);
    const disabled = await snapshot(false);
    assert.equal((await call(detail)).structuredContent.phixivUrl, undefined);
    writeFileSync(file, disabled.replace('"phixiv":false', '"phixiv":true'));
    assert.equal((await call(detail)).isError, true);
  });
  await snapshot(false);
  assert.equal(request([...args, '--phixiv'], [detail])[0].result.structuredContent.phixivUrl, undefined);
});

test('MCP revalidates changed files and respects sharing revocation across calls', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'truefav-follow-'));
  const file = join(dir, '更新 テスト.jsonl');
  const args = ['--file', file, '--tag', 'MCP更新テスト'];
  const page = await saveBookmark({
    url: 'https://follow.example/a',
    title: '共有中のカード',
    text: '確認用',
  });
  const detail = tool('get_bookmark', { id: page.id });

  async function snapshot(tags: string[]) {
    await updateTags([page.id], tags);
    const parts: Blob[] = [];
    await writeBackup(async (blob) => {
      parts.push(blob);
    });
    return new Blob(parts).text();
  }

  try {
    const shared = await snapshot(['MCP更新テスト']);
    const revoked = await snapshot([]);
    await t.test(
      '--follow rejects damaged updates without falling back and resumes with the new scope',
      async () => {
        writeFileSync(file, shared);
        await withSession([...args, '--follow'], async (call) => {
          assert.equal((await call(detail)).structuredContent.title, '共有中のカード');
          writeFileSync(file, shared.replace('共有中のカード', '破損'));
          for (const query of [detail, tool('search_bookmarks')]) {
            const error = await call(query);
            assert.equal(error.isError, true);
            assert.doesNotMatch(JSON.stringify(error), /共有中のカード|確認用/);
          }
          writeFileSync(file, revoked);
          assert.equal((await call(tool('get_statistics'))).structuredContent.cards, 0);
          assert.equal((await call(detail)).isError, true);
          writeFileSync(file, shared);
          assert.equal((await call(detail)).structuredContent.title, '共有中のカード');
          writeFileSync(file, revoked);
          assert.equal((await call(tool('search_bookmarks'))).structuredContent.total, 0);
        });
      },
    );
    for (const missing of [false, true]) {
      await t.test(
        'default refuses replacement after ' + (missing ? 'an unknown ID' : 'a successful read'),
        async () => {
          writeFileSync(file, shared);
          await withSession(args, async (call) => {
            const first = await call(missing ? tool('get_bookmark', { id: 'missing' }) : detail);
            assert.equal(first.isError, missing);
            writeFileSync(file, revoked);
            for (const query of [tool('get_statistics'), tool('search_bookmarks')]) {
              const next = await call(query);
              assert.equal(next.isError, true);
              assert.equal(next.structuredContent, undefined);
            }
          });
        },
      );
    }
  } finally {
    try {
      unlinkSync(file);
    } catch {}
    rmdirSync(dir);
    await removePosts([page.id]);
  }
});

test('MCP separates image and video cards and exposes only saved Instagram details', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'truefav-media-'));
  const file = join(dir, 'media.jsonl');
  const ids: string[] = [];
  try {
    const bare = await saveBookmark({ url: 'https://www.instagram.com/reel/MCP123/', title: '', text: '' });
    ids.push(bare.id);
    const photo = await saveBookmark({
      url: 'https://www.instagram.com/sky.book/p/MCP456/',
      title: '',
      text: '',
    });
    ids.push(photo.id);
    await saveBookmark({ url: photo.url, title: '', text: '選択した星空の説明' }, 'append-description');
    const edited = await saveBookmark({
      url: 'https://www.instagram.com/reel/MCP789/',
      title: '',
      attachments: attached(),
      authorOverride: '星の観測室',
      text: '手入力した星空の説明',
      memo: '観測の参考用',
    });
    ids.push(edited.id);
    await updateTags(ids, ['MCP検証']);
    const parts: Blob[] = [];
    await writeBackup(async (blob) => {
      parts.push(blob);
    });
    writeFileSync(file, await new Blob(parts).text());
    const [videos, images, empty, caption, saved, found] = request(
      ['--file', file, '--site', 'instagram.com', '--tag', 'MCP検証'],
      [
        tool('search_bookmarks', { kind: 'video' }),
        tool('search_bookmarks', { kind: 'image' }),
        ...ids.map((id) => tool('get_bookmark', { id })),
        tool('search_bookmarks', { query: '星空' }),
      ],
    ).map((r) => r.result.structuredContent);
    assert.deepEqual(new Set(videos.items.map((v: { id: string }) => v.id)), new Set([bare.id, edited.id]));
    assert.equal(images.total, 1);
    assert.equal(images.items[0].id, photo.id);
    assert.deepEqual(empty.mediaTypes, ['video']);
    assert.equal(empty.title, 'リール · MCP123');
    assert.deepEqual(
      [empty.url, empty.author, empty.text, empty.postedAt, empty.hasArticle],
      [bare.url, '', '', null, false],
    );
    assert.deepEqual(caption.mediaTypes, ['image']);
    assert.equal(caption.author, '@sky.book');
    assert.equal(caption.text, '選択した星空の説明');
    assert.equal(saved.author, '星の観測室');
    assert.equal(saved.text, '手入力した星空の説明');
    assert.equal(saved.memo, undefined);
    assert.deepEqual(saved.mediaTypes, ['video']);
    assert.equal(saved.attachmentCount, undefined);
    assert.equal(found.total, 2);
    const scoped = ['--file', file, '--site', 'instagram.com', '--tag', 'MCP検証'];
    const get = tool('get_attachment', { id: edited.id, index: 1 });
    assert.equal(request(scoped, [get])[0].error.code, -32602);
    const [summary, details, picture, over, refused, noFile] = request(
      [...scoped, '--images'],
      [
        tool('search_bookmarks', { kind: 'image' }),
        tool('get_bookmark', { id: edited.id }),
        get,
        tool('get_attachment', { id: edited.id, index: 2 }),
        tool('get_attachment', { id: bare.id, index: 1 }),
        tool('get_attachment', { id: edited.id, index: 1, file: 'file.webp' }),
      ],
    );
    assert.equal(summary.result.structuredContent.total, 2);
    assert.equal(details.result.structuredContent.attachmentCount, 1);
    assert.equal(details.result.structuredContent.thumbnailIndex, 1);
    assert.equal(JSON.stringify([summary, details, picture, over, refused, noFile]).includes(red), false);
    assert.equal(JSON.stringify([summary, details]).includes(blue), false);
    assert.deepEqual(picture.result.content[1], { type: 'image', mimeType: 'image/webp', data: blue });
    assert.ok([over, refused, noFile].every((r) => r.result.isError));
    const [outside] = request(['--file', file, '--site', 'other.example', '--images'], [get]);
    assert.equal(outside.result.isError, true);
    assert.equal(JSON.stringify(outside).includes(blue), false);
  } finally {
    try {
      unlinkSync(file);
    } catch {}
    rmdirSync(dir);
    await removePosts(ids);
  }
});

test('demo image is accessible as a WebP only with explicit --images', () => {
  const [result] = request(
    ['--demo', '--images'],
    [tool('search_bookmarks', { kind: 'image', site: 'instagram.com' })],
  );
  const [sample] = result.result.structuredContent.items;
  assert.equal(sample.attachmentCount, 1);
  const get = tool('get_attachment', { id: sample.id, index: 1 });
  assert.equal(request(['--demo'], [get])[0].error.code, -32602);
  const [photo] = request(['--demo', '--images'], [get]);
  const { data, mimeType } = photo.result.content[1];
  assert.equal(mimeType, 'image/webp');
  assert.ok(normalizeAttachments({ images: [{ data }] }));
});

test('CLI defaults to demo and preserves sharing restrictions and --follow in client configurations', () => {
  const result = run(['--query', 'ネルドリップ']);
  assert.equal(JSON.parse(result.stdout).items[0].id, 'demo-1');
  const scope = [
    '--site',
    'x.com',
    '--site',
    'note.com',
    '--tag',
    'AI 用',
    '--articles',
    '--files',
    '--phixiv',
    '--phixiv-work',
    '123456',
    '--phixiv-work',
    '234567',
    '--follow',
  ];
  const flags = ['--file', '実データ.jsonl', ...scope, '--config'];
  const expected = [server, '--file', join(tmpdir(), '実データ.jsonl'), ...scope];
  assert.deepEqual(JSON.parse(run(flags).stdout.split('args = ')[1]), expected);
  for (const client of ['claude', 'claude-code', 'cursor', 'gemini', 'copilot', 'vscode']) {
    const config = JSON.parse(run([...flags, '--client', client]).stdout);
    if (client === 'copilot' || client === 'vscode') {
      assert.deepEqual(config[client === 'vscode' ? 'servers' : 'mcpServers'].truefav.args, expected);
    } else {
      assert.deepEqual(config, { mcpServers: { truefav: { command: process.execPath, args: expected } } });
    }
  }
});

test('CLI rejects ambiguous file, site and follow options before generating a configuration', () => {
  assert.equal(run(['--client', 'claude-code']).status, 2);
  assert.equal(run(['--client', 'unknown', '--config']).status, 2);
  assert.equal(run(['--site', 'www.', '--config']).status, 2);
  assert.equal(run(['--follow', '--demo', '--config']).status, 2);
  assert.equal(run(['--file', 'bad.jsonl', '--demo']).status, 2);
  assert.equal(run(['--file', 'bad.jsonl', '--file', 'second.jsonl']).status, 2);
  assert.equal(run(['--file', 'bad.jsonl', '--tag', '--articles']).status, 2);
  assert.equal(run(['--file', 'bad.jsonl', '--phixiv-work', '123', '--config']).status, 2);
  assert.equal(run(['--file', 'bad.jsonl', '--phixiv', '--phixiv-work', '123/456', '--config']).status, 2);
});
