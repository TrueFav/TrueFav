import test from 'node:test';
import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { setup, digest, random, app, origin } from './runtime.mjs';

const day = 86_400_000;

async function splitSetup(t) {
  const runtime = await setup();
  t.after(runtime.close);
  const { publish, connect, authorize, call, post } = runtime;
  const verifier = random(),
    code = await connect(digest(verifier));
  const { token } = await (await publish(null, 'pair', { code, verifier })).json();
  const scope = { tag: '資料', memos: true, files: false, allowed: [] };
  const v1 = { version: 1, scope, items: [] };
  assert.equal((await publish(token, 'publish', v1)).status, 200);
  const reader = await authorize((await (await publish(token, 'invite')).json()).code);
  const date = '2026-12-16T00:00:00.000Z';
  const items = ['a', 'b'].map((key, part) => ({
    id: 'web-' + key.repeat(64),
    kind: 'bookmark',
    title: 'カード' + part,
    author: '',
    text: '',
    url: 'https://example.org/' + key,
    site: 'example.org',
    tags: ['資料'],
    savedAt: date,
    updatedAt: date,
    part,
    memo: 'メ'.repeat(240),
    memoTruncated: true,
  }));
  const parts = items.map(({ id, memo }, n) => [
    { id, memo: memo.repeat(10) + '長いメモ' + n, article: '記事本文' + n },
  ]);
  const checksum = (part) => Buffer.from(digest(JSON.stringify(part)), 'base64url').toString('hex');
  const index = {
    version: 2,
    scope,
    details: { fullMemos: true, articles: true },
    items,
    parts: parts.map(checksum),
  };
  async function start(value = index) {
    const response = await publish(token, 'split-start', value);
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.ok(data.ok && data.upload);
    return data.upload;
  }
  const push = (upload, action, value) =>
    post('/publisher/' + action, value, {
      Origin: app,
      Authorization: 'Bearer ' + token,
      ...(upload && { 'X-TrueFav-Upload': upload }),
    });
  const sendPart = (upload, n, rows = parts[n]) => push(upload, 'split-part/' + n, rows);
  const finish = (upload) => push(upload, 'split-finish', {});
  const beginReuse = (value = index) =>
    post('/publisher/split-start', value, {
      Origin: app,
      Authorization: 'Bearer ' + token,
      'X-TrueFav-Reuse': '1',
    });
  async function reuse(expected, value = index) {
    const response = await beginReuse(value);
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.deepEqual(data.reuse, expected);
    return data.upload;
  }
  async function fullUpload() {
    const upload = await start();
    for (const n of [0, 1]) assert.equal((await sendPart(upload, n)).status, 200);
    assert.equal((await finish(upload)).status, 200);
  }
  const query = (name = 'get_statistics', args = {}) => call(reader, 'tools/call', { name, arguments: args });
  return {
    ...runtime,
    token,
    v1,
    index,
    parts,
    start,
    sendPart,
    finish,
    query,
    checksum,
    beginReuse,
    reuse,
    fullUpload,
  };
}

// クライアントの正規形式を使い、索引ページと詳細を別リクエストで送信する。
async function pagesFor(index) {
  const { encodeSplitIndex } = await tsImport('../../src/lib/mcp-split.ts', import.meta.url);
  const { describePage } = await tsImport('../../src/lib/mcp-catalog.ts', import.meta.url);
  const catalog = { version: 3, scope: index.scope, details: index.details, pages: [] };
  const files = [];
  for (const item of index.items) {
    const detail = item.part !== undefined;
    const page = {
      ...index,
      items: [detail ? { ...item, part: 0 } : item],
      parts: detail ? [index.parts[item.part]] : [],
    };
    const text = encodeSplitIndex(page, true);
    catalog.pages.push(await describePage(page, text));
    files.push(JSON.parse(text));
  }
  return { catalog, files };
}

test('読み取り専用のAIでもphixivは許可中のみ応答に現れ、クラウドにリンクを残さない', async (t) => {
  const { cloud, index, parts, checksum, fullUpload, query } = await splitSetup(t);
  const url = 'https://www.pixiv.net/artworks/123';
  const card = index.items[0];
  Object.assign(card, { url, site: 'pixiv.net' });
  delete parts[0][0].article;
  index.parts[0] = checksum(parts[0]);
  const path = 'img-master/img/2025/10/15/01/02/03/123_p0_master1200.jpg';
  for (const mode of ['image', 'page', 'legacy', 'off']) {
    const approved = mode === 'image' || mode === 'page';
    if (approved) card.phixivAllowed = true;
    else delete card.phixivAllowed;
    if (mode !== 'off') index.scope.phixiv = true;
    else delete index.scope.phixiv;
    if (mode === 'image') {
      index.scope.phixivImages = true;
      card.phixivImagePath = path;
    } else {
      delete index.scope.phixivImages;
      delete card.phixivImagePath;
    }
    await fullUpload();
    const search = await (await query('search_bookmarks', { site: 'pixiv.net' })).json();
    const detail = await (await query('get_bookmark', { id: card.id })).json();
    for (const row of [search.result.structuredContent.items[0], detail.result.structuredContent]) {
      assert.equal(row.url, url);
      assert.equal(row.phixivUrl, approved ? 'https://www.phixiv.net/artworks/123' : undefined);
      assert.equal(row.phixivImageUrl, mode === 'image' ? 'https://www.phixiv.net/i/' + path : undefined);
      assert.ok(!Object.hasOwn(row, 'phixivImagePath'));
    }
    for (const file of cloud.files.values()) {
      assert.doesNotMatch(file.data, /phixiv(?:Image)?Url|phixiv\.net/);
      if (mode !== 'image') assert.ok(!file.data.includes(path));
    }
  }
});

test('目次の確定には全ページの照合が必要で、異なるページ・偽の集計・中断後の旧送信を拒否する', async (t) => {
  const { db, cloud, index, start, sendPart, finish, query, reuse, token, publish } = await splitSetup(t);
  const { catalog, files } = await pagesFor(index);
  const upload = await start(catalog);
  assert.equal((await sendPart(upload, 0)).status, 409);
  assert.equal((await sendPart(upload, 8, files[1])).status, 400);
  assert.equal((await sendPart(upload, 10, files[0])).status, 400);
  assert.equal((await sendPart(upload, 16, files[0])).status, 400);
  assert.equal((await sendPart(upload, 8, files[0])).status, 200);
  assert.equal((await sendPart(upload, 0)).status, 200);
  assert.equal((await finish(upload)).status, 409);
  assert.equal((await query()).status, 409);
  const retry = await reuse([], catalog);
  assert.equal((await sendPart(upload, 9, files[1])).status, 409);
  for (const p of [0, 1]) {
    assert.equal((await sendPart(retry, 8 + p, files[p])).status, 200);
    assert.equal((await sendPart(retry, p)).status, 200);
  }
  assert.equal((await finish(retry)).status, 200);
  const stored = JSON.stringify(await db.prepare('SELECT * FROM connections').all());
  for (const secret of [index.scope.tag, index.items[0].id, catalog.pages[1].filter, catalog.pages[0].ids[0]])
    assert.ok(!stored.includes(secret));

  // ページのハッシュだけが正しくても、その目次の集計を書き換えてはならない。
  const forged = structuredClone(catalog);
  forged.pages[0].sites = [['other.example', 1]];
  const changed = await reuse([0, 1, 9], forged);
  assert.equal((await sendPart(changed, 8, files[0])).status, 400);
  assert.equal((await finish(changed)).status, 409);
  assert.equal((await query()).status, 409);
  assert.deepEqual(await (await publish(token, 'disconnect')).json(), { ok: true, cleared: true });
  assert.ok(![...cloud.files.values()].some((file) => file.metadata.name.endsWith('.json')));
});

test('ページのタグ編集では詳細を再送せず、クラウド上の索引改変・詳細の条件変更を見逃さない', async (t) => {
  const { cloud, index, start, sendPart, finish, query, reuse, checksum } = await splitSetup(t);
  const { catalog, files } = await pagesFor(index);
  const upload = await start(catalog);
  for (const p of [0, 1]) {
    assert.equal((await sendPart(upload, 8 + p, files[p])).status, 200);
    assert.equal((await sendPart(upload, p)).status, 200);
  }
  assert.equal((await finish(upload)).status, 200);
  const edited = structuredClone(index);
  edited.items[0].tags.push('追加');
  const next = await pagesFor(edited);
  const changed = await reuse([0, 1, 9], next.catalog);
  assert.equal((await sendPart(changed, 0)).status, 409);
  assert.equal((await sendPart(changed, 8, next.files[0])).status, 200);
  assert.equal((await finish(changed)).status, 200);
  const file = [...cloud.files.values()].find((f) => f.metadata.name === 'index-0.json');
  const read = () => query('get_bookmark', { id: index.items[0].id, detail: 'article' });
  assert.equal((await (await read()).json()).result.structuredContent.content, '記事本文0');
  file.data += ' ';
  assert.equal((await read()).status, 503);
  file.metadata.rev = 'aaaa';
  const replaced = await reuse([0, 1, 9], next.catalog);
  assert.equal((await sendPart(replaced, 8, next.files[0])).status, 200);
  assert.equal((await finish(replaced)).status, 200);
  // 詳細のハッシュが同じでも、抜粋を差し替えたページに以前の照合値を使わせない。
  edited.items[0].memo = '異'.repeat(240);
  const altered = await pagesFor(edited);
  const fake = structuredClone(next.catalog);
  fake.pages[0].hash = checksum(altered.files[0]);
  const attack = await reuse([0, 1, 9], fake);
  assert.equal((await sendPart(attack, 8, altered.files[0])).status, 400);
  assert.equal((await finish(attack)).status, 409);
});

test('詳細のない索引ページの番号を保持し、確定前の改版を検出、旧形式に戻すと不要なファイルを削除する', async (t) => {
  const { cloud, index, start, sendPart, finish, fullUpload, token, publish, v1 } = await splitSetup(t);
  const sparse = structuredClone(index);
  delete sparse.items[0].part;
  delete sparse.items[0].memoTruncated;
  const { catalog, files } = await pagesFor(sparse);
  const send = async () => {
    const upload = await start(catalog);
    assert.equal((await sendPart(upload, 8, files[0])).status, 200);
    assert.equal((await sendPart(upload, 9, files[1])).status, 200);
    assert.equal((await sendPart(upload, 0)).status, 400);
    assert.equal((await sendPart(upload, 1)).status, 200);
    return upload;
  };
  const first = await send();
  const jsonFiles = () => [...cloud.files.values()].filter((f) => f.metadata.name.endsWith('.json'));
  const names = () =>
    jsonFiles()
      .map((f) => f.metadata.name)
      .sort();
  jsonFiles().find((f) => f.metadata.name === 'index-1.json').metadata.rev = 'ffff';
  assert.equal((await finish(first)).status, 409);
  assert.equal((await finish(await send())).status, 200);
  assert.deepEqual(names(), ['detail-1.json', 'index-0.json', 'index-1.json', 'snapshot.json']);
  await fullUpload();
  assert.deepEqual(names(), ['detail-0.json', 'detail-1.json', 'snapshot.json']);
  assert.equal((await publish(token, 'publish', v1)).status, 200);
  assert.deepEqual(names(), ['snapshot.json']);
});

test('確定済みの同じ詳細だけを省略し、タイトル・タグや詳細のないカードは索引だけで更新する', async (t) => {
  const { cloud, db, index, parts, fullUpload, reuse, finish, sendPart, query, checksum, start } =
    await splitSetup(t);
  await fullUpload();
  const calls = [];
  const original = cloud.handle;
  cloud.handle = async (req) => {
    const response = await original(req);
    const path = new URL(req.url).pathname;
    if (path.endsWith('/upload')) calls.push('write ' + (await response.clone().json()).name);
    if (path.endsWith('/download'))
      calls.push('read ' + JSON.parse(response.headers.get('Dropbox-API-Result')).name);
    return response;
  };
  const edited = structuredClone(index);
  edited.items[0].title = '新しいタイトル';
  edited.items[1].tags.push('新しいタグ');
  const extra = { ...edited.items[0], id: 'web-' + 'c'.repeat(64), url: 'https://example.org/c' };
  delete extra.part;
  delete extra.memo;
  delete extra.memoTruncated;
  edited.items.unshift(extra);
  const upload = await reuse([0, 1], edited);
  assert.equal((await finish(upload)).status, 200);
  assert.deepEqual(calls, ['write snapshot.json', 'read snapshot.json']);
  assert.equal((await (await query()).json()).result.structuredContent.cards, 3);
  const changed = [{ ...parts[1][0], article: '新しい記事' }];
  edited.parts[1] = checksum(changed);
  const next = await reuse([0], edited);
  assert.equal((await finish(next)).status, 409);
  assert.equal((await query()).status, 409);
  assert.equal((await sendPart(next, 0)).status, 409);
  assert.equal((await sendPart(next, 1, changed)).status, 200);
  assert.equal((await finish(next)).status, 200);
  assert.deepEqual(
    calls.filter((s) => s.includes('detail-')),
    ['write detail-1.json'],
  );
  const stored = JSON.stringify(await db.prepare('SELECT * FROM connections').all());
  for (const secret of [
    index.scope.tag,
    index.items[1].id,
    index.items[1].memo,
    '新しい記事',
    '新しいタイトル',
  ])
    assert.ok(!stored.includes(secret));
  // 旧版または明示的な全再送では、前の照合結果が残っていても未送信のまま確定できない。
  const full = await start(edited);
  assert.equal((await finish(full)).status, 409);
  assert.equal((await sendPart(full, 0)).status, 200);
  assert.equal((await finish(full)).status, 409);
});

test('詳細ハッシュが同じでも、項目のID・抜粋・記事の可否が変われば検証を省略しない', async (t) => {
  const { index, fullUpload, beginReuse, reuse, sendPart, finish } = await splitSetup(t);
  for (const change of [{ id: 'web-' + 'c'.repeat(64) }, { memo: '別'.repeat(240) }]) {
    await fullUpload();
    const edited = structuredClone(index);
    Object.assign(edited.items[0], change);
    const next = await reuse([1], edited);
    assert.equal((await sendPart(next, 0)).status, 400);
    assert.equal((await finish(next)).status, 409);
  }
  await fullUpload();
  const narrow = structuredClone(index);
  narrow.details.articles = false;
  const next = await reuse([], narrow);
  assert.equal((await sendPart(next, 0)).status, 400);
  assert.equal((await finish(next)).status, 409);
  await fullUpload();
  const outOfScope = structuredClone(index);
  outOfScope.items[0].tags = ['対象外'];
  assert.equal((await beginReuse(outOfScope)).status, 400);
});

test('クラウドの改版・欠落・別ID・更新中の差し替えを検出し、休止や競合の後は全再送する', async (t) => {
  const { cloud, publish, token, fullUpload, beginReuse, reuse, sendPart, finish, query } =
    await splitSetup(t);
  await fullUpload();
  const first = () => [...cloud.files.values()].find((f) => f.metadata.name === 'detail-0.json');
  first().metadata.rev = 'eeee';
  first().data = 'edited';
  const changed = await reuse([1]);
  assert.equal((await sendPart(changed, 0)).status, 200);
  assert.equal((await finish(changed)).status, 200);
  cloud.files.delete(first().metadata.path_lower);
  const missing = await reuse([1]);
  assert.equal((await sendPart(missing, 0)).status, 200);
  assert.equal((await finish(missing)).status, 200);
  const delayed = await reuse([0, 1]);
  first().metadata.rev = 'ffff';
  assert.equal((await finish(delayed)).status, 409);
  assert.equal((await query()).status, 409);
  const retry = await reuse([]);
  assert.equal((await finish(delayed)).status, 409);
  assert.equal((await finish(retry)).status, 409);
  await fullUpload();
  const paused = await reuse([0, 1]);
  assert.equal((await publish(token, 'suspend')).status, 200);
  assert.equal((await finish(paused)).status, 409);
  assert.equal((await finish(await reuse([]))).status, 409);
  await fullUpload();
  first().metadata.id = 'id:other';
  first().data = 'unrelated';
  assert.equal((await beginReuse()).status, 409);
  assert.equal(first().data, 'unrelated');
  assert.equal((await query()).status, 409);
});

test('詳細の初回転送中に休止したら遅れたファイルを残さず、再送と詳細なしへの切り替えができる', async (t) => {
  const { cloud, publish, token, index, start, sendPart, finish, query } = await splitSetup(t);
  const one = { ...index, items: index.items.slice(0, 1), parts: index.parts.slice(0, 1) };
  const upload = await start(one);
  const original = cloud.handle;
  const started = Promise.withResolvers(),
    resume = Promise.withResolvers();
  cloud.handle = async (req) => {
    if (req.url.endsWith('/files/upload')) {
      started.resolve();
      await resume.promise;
    }
    return original(req);
  };
  const delayed = sendPart(upload, 0);
  await started.promise;
  try {
    assert.equal((await publish(token, 'suspend')).status, 200);
  } finally {
    resume.resolve();
  }
  assert.equal((await delayed).status, 409);
  const details = () => [...cloud.files.values()].filter((f) => f.metadata.name.startsWith('detail-'));
  assert.equal(details().length, 0);
  const retry = await start(one);
  assert.equal((await sendPart(retry, 0)).status, 200);
  assert.equal((await finish(retry)).status, 200);
  assert.equal(details().length, 1);
  const empty = await start({ ...index, items: [], parts: [] });
  assert.equal((await finish(empty)).status, 200);
  assert.equal((await (await query()).json()).result.structuredContent.cards, 0);
  assert.equal(details().length, 0);
});

test('分割送信では全ファイルの照合後に共有を再開し、詳細の指定があったときだけ該当ファイルを読む', async (t) => {
  const { send, db, cloud, publish, token, v1, index, parts, start, sendPart, finish, query } =
    await splitSetup(t);
  const preflight = await send('/publisher/split-part/0', { method: 'OPTIONS', headers: { Origin: app } });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('Access-Control-Allow-Headers'), /X-TrueFav-Upload/i);
  assert.match(preflight.headers.get('Access-Control-Allow-Headers'), /X-TrueFav-Reuse/i);
  const upload = await start();
  assert.equal((await query()).status, 409);
  assert.equal((await sendPart(undefined, 0)).status, 400);
  assert.equal((await sendPart(random(), 0)).status, 409);
  assert.equal((await sendPart(upload, 0, parts[1])).status, 400);
  assert.equal((await sendPart(upload, 1)).status, 200);
  assert.equal((await finish(upload)).status, 409);
  assert.equal((await query()).status, 409);
  assert.equal((await sendPart(upload, 0)).status, 200);
  const stored = JSON.stringify(await db.prepare('SELECT * FROM connections').all());
  for (const secret of [upload, token, '長いメモ', '記事本文', index.items[0].id])
    assert.ok(!stored.includes(secret));
  assert.equal((await finish(upload)).status, 200);
  assert.equal((await finish(upload)).status, 409);
  assert.equal((await sendPart(upload, 0)).status, 409);
  const reads = [];
  const original = cloud.handle;
  cloud.handle = async (req) => {
    const response = await original(req);
    if (req.url.endsWith('/files/download'))
      reads.push(JSON.parse(response.headers.get('Dropbox-API-Result')).name);
    return response;
  };
  const id = index.items[1].id;
  assert.equal((await (await query()).json()).result.structuredContent.cards, 2);
  assert.equal(
    (await (await query('search_bookmarks', { query: '長いメモ' })).json()).result.structuredContent.total,
    0,
  );
  assert.equal((await query('get_bookmark', { id })).status, 200);
  assert.deepEqual(reads, ['snapshot.json', 'snapshot.json', 'snapshot.json']);
  const detail = () => query('get_bookmark', { id, detail: 'article' });
  assert.equal((await (await detail()).json()).result.structuredContent.content, '記事本文1');
  assert.deepEqual(reads.slice(3), ['snapshot.json', 'detail-1.json']);
  const search = (offset) =>
    query('search_bookmarks', { query: '長いメモ', detail: 'memo', limit: 1, offset });
  const page = (await (await search(0)).json()).result.structuredContent;
  assert.equal(page.total, 2);
  assert.equal(page.nextOffset, 1);
  assert.match(page.items[0].excerpt, /長いメモ0/);
  assert.doesNotMatch(JSON.stringify(page), /記事本文|長いメモ1/);
  assert.deepEqual(reads.slice(5), ['snapshot.json', 'detail-0.json', 'detail-1.json']);
  const last = (await (await search(page.nextOffset)).json()).result.structuredContent;
  assert.equal(last.nextOffset, null);
  assert.equal(last.items[0].id, id);
  const file = [...cloud.files.values()].find((f) => f.metadata.name === 'detail-1.json');
  file.data = JSON.stringify(parts[0]);
  assert.equal((await detail()).status, 503);
  assert.equal((await search(0)).status, 503);
  assert.equal((await publish(token, 'publish', v1)).status, 200);
  assert.equal((await (await query()).json()).result.structuredContent.cards, 0);
  assert.ok(![...cloud.files.values()].some((f) => f.metadata.name.startsWith('detail-')));
});

test('異常な詳細、索引の改変、古い送信、休止中の送信は共有を再開できず、解除時に無関係のファイルを消さない', async (t) => {
  const { cloud, publish, token, index, parts, start, sendPart, finish, query, checksum } =
    await splitSetup(t);
  const malformed = [{ ...parts[0][0], id: index.items[1].id }];
  const forged = await start({ ...index, parts: [checksum(malformed), index.parts[1]] });
  assert.equal((await sendPart(forged, 0, malformed)).status, 400);
  const old = await start();
  assert.equal((await sendPart(old, 0)).status, 200);
  const snapshot = [...cloud.files.values()].find((f) => f.metadata.name === 'snapshot.json');
  snapshot.data += ' ';
  assert.equal((await sendPart(old, 1)).status, 409);
  const next = await start();
  assert.equal((await finish(old)).status, 409);
  assert.equal((await sendPart(next, 1)).status, 200);
  assert.equal((await finish(next)).status, 409);
  assert.equal((await publish(token, 'suspend')).status, 200);
  assert.equal((await sendPart(next, 0)).status, 409);
  assert.equal((await finish(next)).status, 409);
  assert.equal((await query()).status, 409);
  const latest = await start();
  const uploaded = await Promise.all([0, 1].map((n) => sendPart(latest, n)));
  assert.deepEqual(
    uploaded.map((r) => r.status),
    [200, 200],
  );
  assert.equal((await finish(latest)).status, 200);
  const other = [...cloud.files.values()].find((f) => f.metadata.name === 'detail-0.json');
  other.metadata.id = 'id:unrelated';
  other.data = 'user data';
  const replacement = [...cloud.files.values()].find((f) => f.metadata.name === 'snapshot.json');
  replacement.metadata.id = 'id:other-index';
  replacement.data = 'user index';
  assert.equal((await query()).status, 503);
  assert.equal((await publish(token, 'split-start', index)).status, 503);
  const disconnected = await publish(token, 'disconnect');
  assert.deepEqual(await disconnected.json(), { ok: true, cleared: false });
  assert.equal((await query()).status, 401);
  const files = [...cloud.files.values()].filter((f) => f.metadata['.tag'] === 'file');
  assert.deepEqual(files.map((f) => f.data).sort(), ['user data', 'user index']);
});

test('Dropbox の容量不足は新規と更新の両方で507になり、共有を再開できる', async (t) => {
  const { cloud, start, beginReuse, sendPart, query, fullUpload } = await splitSetup(t);
  const upload = await start();
  const original = cloud.handle;
  cloud.handle = async (request) => {
    if (!request.url.endsWith('/files/upload')) return original(request);
    return Response.json(
      { error: { '.tag': 'path', reason: { '.tag': 'insufficient_space' }, upload_session_id: 'private' } },
      { status: 409 },
    );
  };
  for (const response of [await sendPart(upload, 0), await beginReuse()]) {
    assert.equal(response.status, 507);
    assert.deepEqual(await response.json(), { error: 'Request unavailable' });
  }
  assert.equal((await query()).status, 409);
  cloud.handle = original;
  await fullUpload();
  assert.equal((await query()).status, 200);
});

test('初回の分割ファイル作成と本文保存の応答を失っても、転送の再開と解除ができる', async (t) => {
  const { cloud, publish, token, start, sendPart, query, finish } = await splitSetup(t);
  const upload = await start();
  const original = cloud.handle;
  let writes = 0;
  cloud.handle = async (request) => {
    const response = await original(request);
    if (!request.url.endsWith('/files/upload')) return response;
    writes++;
    return new Response(null, { status: 503 });
  };
  assert.equal((await sendPart(upload, 0)).status, 200);
  assert.equal(writes, 2);
  assert.equal((await query()).status, 409);
  cloud.handle = original;
  assert.equal((await sendPart(upload, 1)).status, 200);
  assert.equal((await finish(upload)).status, 200);
  assert.equal((await query()).status, 200);
  assert.deepEqual(await (await publish(token, 'disconnect')).json(), { ok: true, cleared: true });
  assert.ok(![...cloud.files.values()].some((f) => f.metadata['.tag'] === 'file'));
});

test('本文送信時の中断ではIDのみ記録し、再送時は同じファイルに書き込む', async (t) => {
  const { cloud, db, publish, token, start, sendPart, query, fullUpload } = await splitSetup(t);
  const upload = await start();
  const original = cloud.handle;
  cloud.handle = async (request) => {
    if (
      request.url.endsWith('/files/upload') &&
      JSON.parse(request.headers.get('Dropbox-API-Arg')).mode !== 'add'
    )
      return new Response(null, { status: 503 });
    return original(request);
  };
  assert.equal((await sendPart(upload, 0)).status, 503);
  const row = await db.prepare('SELECT part_owners,part_mask,digest FROM connections').first();
  assert.equal(row.part_mask, 0);
  assert.equal(row.digest, null);
  const part = () => [...cloud.files.values()].find((f) => f.metadata.name === 'detail-0.json');
  const id = part().metadata.id;
  assert.ok(JSON.parse(row.part_owners)[0]);
  assert.ok(JSON.parse(part().data).reservation);
  assert.equal((await publish(token, 'suspend')).status, 200);
  assert.equal((await query()).status, 409);
  cloud.handle = original;
  await fullUpload();
  assert.equal(part().metadata.id, id);
  assert.equal((await query()).status, 200);
});

test('一覧の一時的な欠落は確定時に再照合し、古い共有と同時に読ませない', async (t) => {
  const { cloud, index, start, sendPart, finish, query } = await splitSetup(t);
  const { catalog, files } = await pagesFor(index);
  const upload = await start(catalog);
  for (const n of [0, 1]) {
    assert.equal((await sendPart(upload, 8 + n, files[n])).status, 200);
    assert.equal((await sendPart(upload, n)).status, 200);
  }
  const original = cloud.handle;
  let lists = 0;
  cloud.handle = async (request) => {
    const response = await original(request);
    if (!request.url.endsWith('/files/list_folder') || lists++) return response;
    const data = await response.json();
    return Response.json({ ...data, entries: data.entries.filter((e) => e.name !== 'index-1.json') });
  };
  assert.equal((await query()).status, 409);
  assert.equal((await finish(upload)).status, 200);
  assert.equal(lists, 2);
  assert.equal((await query()).status, 200);
});

test('初回の印まで確認できなければ本文は送らず、解除時に不明なファイルを残して知らせる', async (t) => {
  const { cloud, publish, token, start, sendPart, query } = await splitSetup(t);
  const upload = await start();
  assert.equal((await sendPart(upload, 0)).status, 200);
  const original = cloud.handle;
  cloud.handle = async (request) => {
    const response = await original(request);
    if (new URL(request.url).pathname !== '/2/files/upload') return response;
    const file = [...cloud.files.values()].find((f) => f.metadata.name === 'detail-1.json');
    file.metadata.content_hash = '0'.repeat(64);
    assert.ok(JSON.parse(file.data).reservation);
    return new Response(null, { status: 503 });
  };
  assert.equal((await sendPart(upload, 1)).status, 503);
  cloud.handle = original;
  assert.equal((await publish(token, 'suspend')).status, 200);
  assert.equal((await query()).status, 409);

  const result = await (await publish(token, 'disconnect')).json();
  assert.equal((await query()).status, 401);
  const remaining = [...cloud.files.values()].filter((file) => file.metadata['.tag'] === 'file');
  assert.deepEqual(
    remaining.map((file) => file.metadata.name),
    ['detail-1.json'],
  );
  assert.deepEqual(result, { ok: true, cleared: false });
});

test('D1移行時に既存の共有期間を延長せず、期限切れの内容やコードは使えない', async (t) => {
  const key = random(),
    invite = random();
  const { db, publish, authorize, close } = await setup({
    beforeUpgrade: (db) =>
      db
        .prepare(
          "INSERT INTO connections(id,provider,encrypted,publisher,invite,invite_until,digest,published,active_until) VALUES ('old','dropbox','mock',?,?,?,?,?,?)",
        )
        .bind(
          digest(key),
          digest(invite),
          Date.now() + 60_000,
          digest('mock'),
          Date.now() - 8 * day,
          Date.now() + day,
        )
        .run(),
  });
  t.after(close);
  assert.equal((await db.prepare('SELECT share_days FROM connections').first()).share_days, 7);
  assert.equal((await publish(key, 'invite')).status, 409);
  await assert.rejects(
    () => authorize(invite),
    (e) => e.actual === 400 && e.expected === 302,
  );
  await db
    .prepare('UPDATE connections SET published=?')
    .bind(Date.now() - 6 * day)
    .run();
  assert.equal((await publish(key, 'invite')).status, 200);
});

test('延長対応の確認と、正しい期間、コード、端末が揃った場合だけのペアリング', async (t) => {
  const { post, connect, publish, close } = await setup();
  t.after(close);
  assert.equal((await post('/publisher/capabilities', {})).status, 403);
  assert.equal(
    (await post('/publisher/pair-extended', {}, { Origin: 'https://invalid.example' })).status,
    403,
  );
  assert.deepEqual(await (await publish(null, 'capabilities')).json(), {
    shareDays: [7, 30, 90],
    split: 2,
    compact: true,
    reuse: true,
    paged: true,
    settings: true,
    phixiv: true,
    phixivImages: true,
    phixivPerWork: true,
    checkOnly: true,
    shareSource: true,
    longChecklist: true,
    grantManagement: true,
  });
  const verifier = random(),
    code = await connect(digest(verifier));
  const pair = (shareDays, proof = verifier) =>
    publish(null, 'pair-extended', { code, verifier: proof, shareDays });
  assert.equal((await publish(null, 'pair-extended', null)).status, 400);
  for (const invalid of [undefined, null, 7, 0, '30', 30.5, 91, [90]])
    assert.equal((await pair(invalid)).status, 400);
  assert.equal((await publish(null, 'pair', { code, verifier, shareDays: 90 })).status, 400);
  assert.equal((await pair(90, random())).status, 403);
  assert.equal((await pair(30)).status, 200);
  assert.equal((await pair(90)).status, 403);
});

test('更新中に90日の接続期限を過ぎた場合は、送信完了で再開しない', async (t) => {
  const { db, connect, publish, cloud, close } = await setup();
  t.after(close);
  const verifier = random(),
    code = await connect(digest(verifier));
  const { token } = await (await publish(null, 'pair-extended', { code, verifier, shareDays: 90 })).json();
  const data = { version: 1, scope: { tag: '資料', memos: false, files: false, allowed: [] }, items: [] };
  const original = cloud.handle;
  cloud.handle = async (request) => {
    if (request.url.endsWith('/files/upload'))
      await db.prepare('UPDATE connections SET active_until=1').run();
    return original(request);
  };
  assert.equal((await publish(token, 'publish', data)).status, 409);
  assert.equal((await db.prepare('SELECT digest FROM connections').first()).digest, null);
  assert.equal((await publish(token, 'invite')).status, 401);
  assert.equal((await publish(token, 'disconnect')).status, 200);
});

for (const days of [7, 30, 90]) {
  test('最終送信から' + days + '日で共有を止め、AIの検索、書き込み依頼、追加認可を拒否する', async (t) => {
    const { db, connect, publish, authorize, call, close } = await setup();
    t.after(close);
    const verifier = random(),
      code = await connect(digest(verifier));
    const paired = await (days === 7
      ? publish(null, 'pair', { code, verifier })
      : publish(null, 'pair-extended', { code, verifier, shareDays: days }));
    const { token, shareDays } = await paired.json();
    assert.equal(shareDays, days === 7 ? undefined : days);
    const data = {
      version: 1,
      scope: { tag: '資料', memos: true, files: false, allowed: ['note'] },
      items: [],
    };
    const update = () => publish(token, 'publish', data);
    const invite = async () => (await (await publish(token, 'invite')).json()).code;
    const age = (n) => {
      const published = Date.now() - n * day;
      return db
        .prepare('UPDATE connections SET published=?, active_until=?')
        .bind(published, published + 90 * day)
        .run();
    };
    assert.equal((await update()).status, 200);
    const active = await db.prepare('SELECT published, active_until, share_days FROM connections').first();
    assert.equal(active.share_days, days);
    assert.equal(active.active_until - active.published, 90 * day);
    const writer = await authorize(await invite(), true);
    const search = () => call(writer, 'tools/call', { name: 'search_bookmarks', arguments: {} });
    await age(days - 1);
    assert.equal((await search()).status, 200);
    const beforeExpiry = await invite();
    await age(days);
    // 90日の場合は共有と同時に接続自体が失効し、更新でも復活できない。
    const expired = days === 90 ? 401 : 409;
    assert.equal((await search()).status, expired);
    assert.equal(
      (await call(writer, 'tools/call', { name: 'create_note', arguments: { memo: '期限後' } })).status,
      expired,
    );
    for (const action of ['pending', 'invite', 'remove'])
      assert.equal((await publish(token, action)).status, expired);
    await assert.rejects(
      () => authorize(beforeExpiry),
      (e) => e.actual === 400 && e.expected === 302,
    );
    if (days === 90) {
      assert.equal((await update()).status, 401);
    } else {
      assert.equal((await update()).status, 200);
      assert.equal((await search()).status, 200);
      assert.equal((await db.prepare('SELECT share_days FROM connections').first()).share_days, days);
    }
    assert.equal((await publish(token, 'disconnect')).status, 200);
  });
}

test('全文置換は読取時の版と発行元の両方を確認できる。版のない置き換えは送信しない', async (t) => {
  const { connect, publish, authorize, call, cloud, close } = await setup();
  t.after(close);
  const verifier = random();
  const code = await connect(digest(verifier));
  const { token } = await (await publish(null, 'pair', { code, verifier })).json();
  const id = 'web-' + 'a'.repeat(64);
  const date = '2026-12-16T00:00:00.000Z';
  const data = {
    version: 1,
    scope: { tag: 'AI用', memos: true, files: false, allowed: ['replace'] },
    items: [
      {
        kind: 'note',
        id,
        title: 'メモ',
        author: '',
        text: '',
        memo: '行末\n',
        tags: ['AI用'],
        savedAt: date,
        updatedAt: date,
      },
    ],
  };
  assert.equal((await publish(token, 'publish', data)).status, 200);
  const writer = await authorize((await (await publish(token, 'invite')).json()).code, true);
  const tool = async (name, args) =>
    (await (await call(writer, 'tools/call', { name, arguments: args })).json()).result;
  const read = async () => (await tool('get_bookmark', { id })).structuredContent.readVersion;
  const readVersion = await read();
  assert.ok(readVersion);
  data.items[0].memo = '更新後\n';
  assert.equal((await publish(token, 'publish', data)).status, 200);
  const args = { id, memo: '  編集後\n' };
  assert.equal((await tool('replace_memo', { ...args, readVersion })).isError, true);
  const current = await read();
  const edit = await tool('replace_memo', { ...args, readVersion: current });
  const matched = edit.structuredContent.requestId;
  assert.equal((await tool('replace_memo', args)).isError, true);
  const checked = async () => (await publish(token, 'pending', { verify: true })).json();
  const pending = await checked();
  assert.deepEqual(new Set(pending.verified), new Set([matched]));
  const base = Buffer.from(digest(JSON.stringify([matched, data.items[0].memo])), 'base64url');
  assert.deepEqual(pending.versionVerified, { [matched]: base.toString('hex') });
  assert.equal(pending.rows.length, 1);
  assert.ok(
    pending.rows.every((row) => row.memo === args.memo && !('receipt' in row) && !('readVersion' in row)),
  );
  assert.equal((await (await publish(token, 'pending')).json()).versionVerified, undefined);
  const saved = [...cloud.files.values()].find((v) => v.metadata.name.includes(matched));
  const original = JSON.parse(saved.data);
  assert.ok(!('readVersion' in original));
  assert.ok(!saved.data.includes('更新後'));
  const { receipt, ...queued } = original;
  assert.ok(Buffer.byteLength(saved.data) <= Buffer.byteLength(JSON.stringify(queued)) + 160);
  const swapped = receipt.replace(base.toString('base64'), Buffer.alloc(32).toString('base64'));
  assert.notEqual(swapped, receipt);
  saved.data = JSON.stringify({ ...original, receipt: swapped });
  const changedDigest = await checked();
  assert.deepEqual(changedDigest.verified, []);
  assert.deepEqual(changedDigest.versionVerified, {});
  saved.data = JSON.stringify({ ...original, memo: '変更した本文' });
  const tampered = await checked();
  assert.deepEqual(tampered.verified, []);
  assert.deepEqual(tampered.versionVerified, {});
});

test('Cloudflare Worker, プロバイダー認証、MCP OAuth、検索、承認待ち、停止を通す', async (t) => {
  const { db, send, post, connect, publish, authorize, call, cloud, close } = await setup();
  t.after(close);
  const challenge = await send('/mcp');
  assert.equal(challenge.status, 401);
  assert.match(challenge.headers.get('WWW-Authenticate'), /oauth-protected-resource/);
  const metadata = await (await send('/.well-known/oauth-protected-resource/mcp')).json();
  assert.equal(metadata.resource, origin + '/mcp');
  const discovery = await send('/.well-known/oauth-authorization-server');
  assert.equal(discovery.status, 200);
  const authorizationServer = await discovery.json();
  assert.equal(authorizationServer.issuer, origin);
  assert.deepEqual(metadata.authorization_servers, [origin]);
  assert.equal(authorizationServer.authorization_response_iss_parameter_supported, true);
  assert.equal(authorizationServer.registration_endpoint, origin + '/register');
  assert.ok(authorizationServer.code_challenge_methods_supported.includes('S256'));
  assert.equal(
    (await post('/register', { client_name: 'bad', redirect_uris: ['https://invalid.example/cb'] })).status,
    400,
  );
  assert.equal((await post('/mcp', {}, { Origin: 'https://invalid.example' })).status, 403);
  assert.equal((await post('/publisher/pair', {}, { Origin: 'https://invalid.example' })).status, 403);
  const verifier = random(),
    code = await connect(digest(verifier));
  assert.equal((await publish(null, 'pair', { code, verifier: random() })).status, 403);
  const auth = await publish(null, 'pair', { code, verifier });
  assert.equal(auth.status, 200);
  assert.equal(auth.headers.get('Access-Control-Allow-Origin'), app);
  const { token } = await auth.json();
  assert.equal((await publish(null, 'pair', { code, verifier })).status, 403);
  assert.equal((await call(token, 'ping')).status, 401);
  const date = '2026-12-16T00:00:00.000Z';
  const data = {
    version: 1,
    scope: { tag: 'AI用', memos: true, files: false, allowed: ['note', 'bookmark', 'tags'] },
    items: [
      {
        kind: 'note',
        id: 'web-' + 'a'.repeat(64),
        title: '架空の本',
        author: '',
        text: '',
        memo: 'favorite-blue',
        tags: ['AI用'],
        savedAt: date,
        updatedAt: date,
      },
    ],
  };
  assert.equal((await publish(token, 'publish', data)).status, 200);
  const invite = async () => (await (await publish(token, 'invite')).json()).code;
  const first = await invite();
  const reader = await authorize(first);
  await assert.rejects(
    () => authorize(first, true),
    (error) => error.actual === 400 && error.expected === 302,
  );
  const read = await call(reader, 'tools/list');
  assert.equal(read.status, 200);
  assert.ok(!(await read.json()).result.tools.find((t) => t.name === 'create_note'));
  const denied = await call(reader, 'tools/call', {
    name: 'create_note',
    arguments: { memo: 'read-only' },
  });
  assert.ok((await denied.json()).error);
  assert.deepEqual((await (await publish(token, 'pending')).json()).rows, []);
  const writer = await authorize(await invite(), true);
  const query = async () =>
    call(writer, 'tools/call', { name: 'search_bookmarks', arguments: { query: 'favorite-blue' } });
  const found = await query();
  assert.equal(found.status, 200);
  assert.equal((await found.json()).result.structuredContent.total, 1);
  assert.equal((await publish(writer, 'pending')).status, 401);
  const result = await call(writer, 'tools/call', {
    name: 'create_note',
    arguments: { memo: 'cloud-inbox' },
  });
  assert.equal(result.status, 200);
  const { status, requestId } = (await result.json()).result.structuredContent;
  assert.equal(status, 'queued');
  const waiting = async () => (await (await publish(token, 'pending')).json()).rows;
  assert.equal((await waiting())[0].memo, 'cloud-inbox');
  const checked = async () => (await publish(token, 'pending', { verify: true })).json();
  assert.deepEqual((await checked()).verified, [requestId]);
  assert.equal((await waiting())[0].receipt, undefined);
  const clock = await (await publish(token, 'pending', { clock: true })).json();
  assert.ok(clock.serverTime >= Date.parse((await waiting())[0].createdAt));
  assert.equal(clock.rows, undefined);
  const saved = [...cloud.files.values()].find((v) => v.metadata.name.includes(requestId));
  const originalRequest = JSON.parse(saved.data);
  assert.ok(originalRequest.receipt);
  saved.data = JSON.stringify({ ...originalRequest, memo: 'changed in cloud' });
  assert.deepEqual((await checked()).verified, []);
  assert.equal((await waiting())[0].memo, 'changed in cloud');
  delete originalRequest.receipt;
  saved.data = JSON.stringify(originalRequest);
  assert.deepEqual((await checked()).verified, []);
  assert.equal((await waiting())[0].memo, 'cloud-inbox');
  assert.equal((await publish(token, 'remove', { id: requestId })).status, 200);
  assert.deepEqual(await waiting(), []);
  for (const [name, args] of [
    ['create_bookmark', { url: 'https://example.org/book' }],
    ['add_tags', { id: data.items[0].id, tags: ['資料'] }],
  ]) {
    const added = await call(writer, 'tools/call', { name, arguments: args });
    const item = (await added.json()).result.structuredContent;
    assert.equal(item.status, 'queued');
    assert.deepEqual((await checked()).verified, [item.requestId]);
    assert.equal((await waiting())[0].receipt, undefined);
    assert.equal((await publish(token, 'remove', { id: item.requestId })).status, 200);
  }
  assert.deepEqual(await waiting(), []);
  const state = JSON.stringify(await db.prepare('SELECT * FROM connections').all());
  for (const secret of ['favorite-blue', 'cloud-inbox', 'cloud-refresh', writer, first, token, code])
    assert.ok(!state.includes(secret));
  const file = [...cloud.files.values()].find((v) => v.metadata.name === 'snapshot.json');
  file.data = file.data.replace('favorite-blue', 'favorite-red');
  assert.equal((await query()).status, 503);
  assert.equal((await publish(token, 'publish', data)).status, 200);
  assert.equal((await query()).status, 200);
  assert.equal((await publish(token, 'publish', { ...data, extra: 'not-an-index' })).status, 400);
  assert.equal((await query()).status, 409);
  assert.equal((await publish(token, 'publish', data)).status, 200);
  await db.prepare('UPDATE connections SET published=1').run();
  assert.equal((await query()).status, 409);
  assert.equal((await publish(token, 'publish', data)).status, 200);
  // 送信が遅れてタイムアウト後の休止を追い越しても、再開しない。
  const original = cloud.handle;
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  cloud.handle = async (request) => {
    if (request.url.endsWith('/files/upload')) {
      started.resolve();
      await release.promise;
    }
    return original(request);
  };
  const delayed = publish(token, 'publish', data);
  await started.promise;
  try {
    assert.equal((await publish(token, 'suspend')).status, 200);
  } finally {
    release.resolve();
  }
  assert.equal((await delayed).status, 409);
  assert.equal((await query()).status, 409);
  const stop = await publish(token, 'disconnect');
  assert.deepEqual(await stop.json(), { ok: true, cleared: true });
  assert.equal((await query()).status, 401);
  assert.equal((await publish(token, 'publish', data)).status, 401);
  assert.equal((await db.prepare('SELECT * FROM connections').all()).results.length, 0);
  assert.equal([...cloud.files.values()].filter((f) => f.metadata['.tag'] === 'file').length, 0);
});

test('共有範囲を全件に切り替え、別タグや新しいタグなしカードの検索、再絞り込みを確認する', async (t) => {
  const { connect, publish, authorize, call, close } = await setup();
  t.after(close);
  const verifier = random();
  const code = await connect(digest(verifier));
  const { token } = await (await publish(null, 'pair', { code, verifier })).json();
  const tagged = { tag: '資料', memos: false, files: false, allowed: [] };
  const all = { ...tagged, all: true, tag: '' };
  const date = '2026-12-16T00:00:00.000Z';
  const card = (key, tags) => ({
    kind: 'bookmark',
    id: 'web-' + key.repeat(64),
    url: 'https://books.example/' + key,
    site: 'books.example',
    title: '架空の本 ' + key,
    author: '',
    text: '',
    tags,
    savedAt: date,
    updatedAt: date,
  });
  const first = card('a', ['資料', '読書']);
  const other = card('b', ['趣味']);
  const next = card('c', []);
  const send = (scope, items) => publish(token, 'publish', { version: 1, scope, items });

  // 以前の形式のまま接続し、同じAIの権限で更新後の範囲だけを読めることを確認する。
  assert.equal((await send(tagged, [first])).status, 200);
  const invite = await (await publish(token, 'invite')).json();
  const reader = await authorize(invite.code);
  const search = (args = {}) => call(reader, 'tools/call', { name: 'search_bookmarks', arguments: args });
  const found = async (args) => (await (await search(args)).json()).result.structuredContent;
  const get = async (id) =>
    (await (await call(reader, 'tools/call', { name: 'get_bookmark', arguments: { id } })).json()).result;
  assert.deepEqual(
    (await found()).items.map((item) => item.tags),
    [first.tags],
  );
  assert.equal((await send(all, [first, other])).status, 200);
  assert.equal((await found()).total, 2);
  assert.deepEqual((await get(other.id)).structuredContent, other);
  assert.equal((await send(all, [next, first, other])).status, 200);
  assert.equal((await found()).total, 3);
  assert.deepEqual((await get(next.id)).structuredContent, next);
  assert.deepEqual(
    (await found({ tag: '趣味' })).items.map((item) => item.id),
    [other.id],
  );

  // 空のタグは明示的な全件指定のときだけ許可。失敗した更新で以前の全件共有を残さない。
  for (const scope of [
    { ...tagged, tag: '' },
    { ...tagged, all: true },
    { ...all, all: 'true' },
    { ...all, all: false },
  ]) {
    assert.equal((await send(scope, [])).status, 400);
    assert.equal((await search()).status, 409);
  }
  for (const row of [other, next]) assert.equal((await send(tagged, [row])).status, 400);
  // 全件指定はメモ、ファイル、記事本文、添付画像を送る権限を増やさない。
  for (const row of [
    { ...next, memo: '非共有' },
    { ...next, kind: 'note', memo: '非共有', url: undefined, site: undefined },
    { ...next, kind: 'file', fileName: '資料.pdf', url: undefined, site: undefined },
    { ...next, article: '非共有' },
    { ...next, images: [] },
  ])
    assert.equal((await send(all, [row])).status, 400);

  assert.equal((await send(tagged, [first])).status, 200);
  assert.equal((await found()).total, 1);
  assert.equal((await get(next.id)).isError, true);
  assert.equal((await get(other.id)).isError, true);
});

test('同じクラウドアカウントに複数の接続を作っても、依頼先、検索、解除は各接続に限定する', async (t) => {
  const { db, publish, authorize, connect, call, close } = await setup();
  t.after(close);
  async function pair(shareDays) {
    const verifier = random(),
      code = await connect(digest(verifier));
    const { token } = await (
      await publish(null, shareDays ? 'pair-extended' : 'pair', { code, verifier, shareDays })
    ).json();
    const data = {
      version: 1,
      scope: { tag: '資料', memos: false, files: false, allowed: ['note'] },
      items: [],
    };
    assert.equal((await publish(token, 'publish', data)).status, 200);
    const invite = await (await publish(token, 'invite')).json();
    const ai = await authorize(invite.code, true);
    return { token, ai };
  }
  const a = await pair(),
    b = await pair(30);
  const w = await call(a.ai, 'tools/call', { name: 'create_note', arguments: { memo: '1台目だけ' } });
  assert.equal(w.status, 200);
  const { requestId } = (await w.json()).result.structuredContent;
  const pending = async (key) => (await (await publish(key, 'pending', { id: requestId })).json()).rows;
  assert.deepEqual(await pending(b.token), []);
  assert.equal((await publish(b.token, 'remove', { id: requestId })).status, 200);
  assert.equal((await pending(a.token))[0].memo, '1台目だけ');
  await db
    .prepare('UPDATE connections SET published=?')
    .bind(Date.now() - 9 * day)
    .run();
  assert.equal((await call(a.ai, 'tools/list')).status, 409);
  assert.equal((await call(b.ai, 'tools/list')).status, 200);
  assert.equal((await publish(a.token, 'disconnect')).status, 200);
  assert.equal((await call(a.ai, 'tools/list')).status, 401);
  assert.equal((await call(b.ai, 'tools/list')).status, 200);
});

test('認証と管理の上限に達しても、共有の休止と接続解除はそれぞれ実行できる', async (t) => {
  const { db, publish, connect, close } = await setup({ authLimit: 5, toolLimit: 2 });
  t.after(close);
  const verifier = random();
  const code = await connect(digest(verifier));
  const { token } = await (await publish(null, 'pair', { code, verifier })).json();
  assert.ok(token);

  // 検査中に時間枠が切り替わっても、429を確認してから次の操作に進む。
  async function exhaust(send, status) {
    for (let i = 0; i < 12; i++) {
      const response = await send();
      if (response.status === 429) return;
      assert.equal(response.status, status);
    }
    assert.fail('通信制限が適用されませんでした');
  }
  await exhaust(() => publish(null, 'pair', { code, verifier }), 403);
  const data = { version: 1, scope: { tag: '資料', memos: false, files: false, allowed: [] }, items: [] };
  assert.equal((await publish(token, 'publish', data)).status, 200);
  await exhaust(() => publish(token, 'pending'), 200);
  assert.equal((await publish(token, 'suspend')).status, 200);
  assert.equal((await db.prepare('SELECT digest FROM connections').first()).digest, null);
  await exhaust(() => publish(token, 'suspend'), 200);
  assert.deepEqual(await (await publish(token, 'disconnect')).json(), { ok: true, cleared: true });
  assert.equal(await db.prepare('SELECT id FROM connections').first(), null);
});
