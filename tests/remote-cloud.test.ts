import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { authorizeUrl, exchangeCode, openCloud, type Provider } from '../remote/cloud';
import { dropboxFixture } from '../remote/test/dropbox-fixture';
import type { McpRequest } from '../src/lib/mcp-request';

const config = {
  clientId: 'test-id',
  clientSecret: 'never-print-me',
  redirectUri: 'https://worker.example/callback/test',
};
const scope = 'https://www.googleapis.com/auth/drive.file';
const row = (): McpRequest => ({
  requestId: crypto.randomUUID(),
  createdAt: new Date().toISOString(),
  op: 'note',
  memo: '新しいメモ',
});

// トークンを含む通信は全て差し替える。外部のサービスには接続しない。
function intercept(t: TestContext, handle: (req: Request) => Promise<Response>) {
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const req = new Request(input, init);
    calls.push(req.url);
    assert.equal(req.redirect, 'manual');
    assert.equal(req.cache, 'no-store');
    assert.doesNotMatch(req.url, /never-print-me|cloud-refresh|cloud-access|test-code/);
    return handle(req);
  });
  return calls;
}

function driveFixture() {
  const checksum = (text: string) => createHash('sha256').update(text).digest('hex');
  const files = new Map<string, { metadata: Record<string, any>; data: string }>();
  function add(metadata: Record<string, any>, data: string) {
    const id = crypto.randomUUID();
    const item = {
      metadata: {
        ...metadata,
        id,
        version: '1',
        trashed: false,
        ownedByMe: true,
        shared: false,
        ...(data && { sha256Checksum: checksum(data) }),
      },
      data,
    };
    files.set(id, item);
    return Response.json(item.metadata);
  }
  async function handle(req: Request) {
    if (req.url === 'https://oauth2.googleapis.com/token') {
      const params = new URLSearchParams(await req.text());
      assert.equal(params.get('client_id'), config.clientId);
      assert.equal(params.get('client_secret'), config.clientSecret);
      const tokens = { token_type: 'Bearer', access_token: 'cloud-access', scope };
      if (params.get('grant_type') === 'authorization_code') {
        assert.equal(params.get('code_verifier'), 'verifier');
        assert.equal(params.get('redirect_uri'), config.redirectUri);
        assert.equal(params.get('code'), 'test-code');
        return Response.json({ ...tokens, refresh_token: 'cloud-refresh' });
      }
      assert.equal(params.get('grant_type'), 'refresh_token');
      assert.equal(params.get('refresh_token'), 'cloud-refresh');
      return Response.json(tokens);
    }
    const { origin, pathname, searchParams } = new URL(req.url);
    assert.equal(origin, 'https://www.googleapis.com');
    assert.equal(req.headers.get('authorization'), 'Bearer cloud-access');
    const id = pathname.split('/').at(-1)!;
    if (pathname === '/drive/v3/files') {
      if (req.method === 'POST') return add(await req.json(), '');
      const query = searchParams.get('q')!;
      const parent = query.match(/'([\w-]+)' in parents/)![1];
      const names = [...query.matchAll(/name = '([^']+)'/g)].map((match) => match[1]);
      const namespace = query.match(/key='truefavMcp' and value='([^']+)'/)![1];
      const list = [...files.values()]
        .map((f) => f.metadata)
        .filter(
          (f) =>
            f.parents[0] === parent &&
            !f.trashed &&
            f.appProperties.truefavMcp === namespace &&
            (names.length ? names.includes(f.name) : f.name.startsWith('request-')),
        );
      // Drive は次ページがあっても空のページを返し得る。
      if (!names.length && !searchParams.has('pageToken'))
        return Response.json({ files: [], nextPageToken: 'next' });
      return Response.json({ files: list });
    }
    if (pathname === '/upload/drive/v3/files') {
      assert.equal(searchParams.get('uploadType'), 'multipart');
      const boundary = req.headers.get('content-type')!.split('boundary=')[1];
      const [, first, second] = (await req.text()).split('--' + boundary);
      const value = (part: string) => part.slice(part.indexOf('\r\n\r\n') + 4, -2);
      const metadata = JSON.parse(value(first));
      assert.equal(metadata.mimeType, 'application/json');
      assert.ok(second.startsWith('\r\nContent-Type: application/json\r\n\r\n'));
      return add(metadata, value(second));
    }
    const item = files.get(id)!;
    if (req.method === 'GET') {
      assert.equal(searchParams.get('alt'), 'media');
      return new Response(item.data);
    }
    assert.equal(req.method, 'PATCH');
    if (searchParams.get('uploadType') === 'media') {
      assert.equal(req.headers.get('content-type'), item.metadata.mimeType);
      item.data = await req.text();
      item.metadata.sha256Checksum = checksum(item.data);
      item.metadata.version = String(Number(item.metadata.version) + 1);
    } else {
      assert.deepEqual(await req.json(), { trashed: true });
      item.metadata.trashed = true;
    }
    return Response.json(item.metadata);
  }
  return { files, handle };
}

for (const provider of ['google', 'dropbox'] as const) {
  test(provider + ' は作成と更新の応答が消えても、同じファイルを再送せずIDと内容を再照合する', async (t) => {
    const fixture = provider === 'google' ? driveFixture() : dropboxFixture();
    const writes: string[] = [];
    const checkpoints: string[] = [];
    let hidden = 0;
    let marker: unknown;
    let stale = false;
    intercept(t, async (request) => {
      const response = await fixture.handle(request);
      if (request.url.includes('/upload')) {
        const saved = await response.json();
        writes.push(saved.id);
        if (writes.length === 1) marker = saved;
        if (writes.length === 2) throw new Error('模擬回線切断');
        return new Response(null, { status: 503 });
      }
      if (writes.length === 1 && !hidden && response.ok) {
        const data = await response.clone().json();
        if (data.files?.[0]?.name === 'index-0.json') {
          hidden++;
          return Response.json({ files: [] });
        }
        if (data.name === 'index-0.json') {
          hidden++;
          return Response.json({ error: { '.tag': 'path', path: { '.tag': 'not_found' } } }, { status: 409 });
        }
      }
      if (writes.length === 2 && !stale && response.ok) {
        const data = await response.clone().json();
        if ((data.files?.[0] ?? data).name === 'index-0.json') {
          stale = true;
          return Response.json(data.files ? { files: [marker] } : marker);
        }
      }
      return response;
    });
    const store = await openCloud(provider, config, 'cloud-refresh', crypto.randomUUID());
    async function checkpoint(owner: string) {
      const file = [...fixture.files.values()].find((f) => f.metadata.name === 'index-0.json')!;
      assert.match(file.data, /^\{"reservation":"[a-f0-9-]+"\}$/);
      assert.equal(createHash('sha256').update(file.metadata.id).digest('hex'), owner);
      checkpoints.push(owner);
    }
    const { owner } = await store.writePart(8, '初回本文', undefined, checkpoint);
    assert.equal(hidden, 1);
    assert.equal(stale, true);
    assert.equal(await store.readPart(8, owner), '初回本文');
    assert.equal((await store.writePart(8, '更新本文', owner, checkpoint)).owner, owner);
    assert.equal(await store.readPart(8, owner), '更新本文');
    assert.deepEqual(checkpoints, [owner]);
    assert.equal(writes.length, 3);
    assert.equal(new Set(writes).size, 1);
  });

  test(provider + ' は作成応答を失っても、同名で確認印の異なるファイルを引き取らない', async (t) => {
    const fixture = provider === 'google' ? driveFixture() : dropboxFixture();
    let writes = 0,
      downloads = 0,
      checkpoints = 0;
    intercept(t, async (request) => {
      if (request.url.includes('/download') || request.url.includes('alt=media')) downloads++;
      const response = await fixture.handle(request);
      if (!request.url.includes('/upload')) return response;
      writes++;
      const file = [...fixture.files.values()].find((f) => f.metadata.name === 'snapshot.json')!;
      file.data = '無関係なデータ';
      Object.assign(file.metadata, { sha256Checksum: '0'.repeat(64), content_hash: '0'.repeat(64) });
      return new Response(null, { status: 503 });
    });
    const store = await openCloud(provider, config, 'cloud-refresh', crypto.randomUUID());
    const save = () =>
      store.write('共有本文', '', async () => {
        checkpoints++;
      });
    await assert.rejects(save());
    await assert.rejects(save());
    assert.deepEqual([writes, downloads, checkpoints], [1, 0, 0]);
    assert.equal(
      [...fixture.files.values()].find((f) => f.metadata.name === 'snapshot.json')!.data,
      '無関係なデータ',
    );
  });

  test(provider + ' は詳細を番号別に検証し、別接続・同名の別ファイル・受信箱に干渉しない', async (t) => {
    const fixture = provider === 'google' ? driveFixture() : dropboxFixture(1);
    const calls = intercept(t, fixture.handle);
    const ns = crypto.randomUUID();
    const store = await openCloud(provider, config, 'cloud-refresh', ns);
    const other = await openCloud(provider, config, 'cloud-refresh', crypto.randomUUID());
    const before = calls.length;
    for (const invalid of [-1, 16, 0.5, '../other' as unknown as number]) {
      await assert.rejects(store.writePart(invalid, 'no'));
      await assert.rejects(store.inspectParts([invalid]));
      await assert.rejects(store.readPart(invalid, 'no'));
      await assert.rejects(store.readParts({ [invalid]: 'no' }, [invalid]));
      await assert.rejects(store.clearPart(invalid, 'no'));
      await assert.rejects(store.clearParts({}, [invalid]));
    }
    await assert.rejects(store.writePart(1, 'あ'.repeat(1_400_000)));
    assert.equal(calls.length, before);
    const snapshot = await store.write('index', '');
    assert.equal(await store.read(snapshot), 'index');
    await assert.rejects(store.write('unrelated', ''));
    await assert.rejects(store.clear('unknown'));
    await assert.rejects(store.read('unknown'));
    const first = await store.writePart(0, 'detail a');
    const last = await store.writePart(7, 'detail b');
    const { owner: a } = first;
    const { owner: b } = last;
    const { owner: c } = await other.writePart(0, 'other');
    assert.ok(first.revision && last.revision);
    assert.deepEqual(
      await store.inspectParts([0, 3, 7]),
      new Map([
        [0, first],
        [7, last],
      ]),
    );
    assert.match(a, /^[a-f0-9]{64}$/);
    assert.equal(await store.readPart(0, a), 'detail a');
    const changed = await store.writePart(0, 'updated', a);
    assert.equal(changed.owner, a);
    assert.notEqual(changed.revision, first.revision);
    assert.deepEqual((await store.inspectParts([0])).get(0), changed);
    assert.equal(await store.readPart(0, a), 'updated');
    assert.equal(await other.readPart(0, c), 'other');
    await assert.rejects(store.readPart(0, b));
    await assert.rejects(store.readPart(0, c));
    await assert.rejects(store.writePart(0, 'unrelated'));
    await assert.rejects(store.writePart(0, 'unrelated', c));
    await assert.rejects(store.clearPart(0, c));
    assert.equal(await store.readPart(0, a), 'updated');
    assert.deepEqual(await store.pending(), []);
    await store.clearPart(0, a);
    await assert.rejects(store.readPart(0, a));
    assert.equal(await store.readPart(7, b), 'detail b');
    assert.equal(await store.read(), 'index');
    const { owner: replacement } = await store.writePart(0, 'unrelated file');
    assert.notEqual(replacement, a);
    await assert.rejects(store.clearPart(0, a));
    assert.equal(await store.readPart(0, replacement), 'unrelated file');
    assert.equal(await other.readPart(0, c), 'other');
  });

  test(provider + ' は読み取った版が一致した置き換えだけを識別し、受領証の付け替えも拒否する', async (t) => {
    const fixture = provider === 'google' ? driveFixture() : dropboxFixture();
    intercept(t, fixture.handle);
    const proofs = new Map<string, string>();
    const store = await openCloud(provider, config, 'cloud-refresh', crypto.randomUUID(), {
      async issue(text) {
        const proof = crypto.randomUUID();
        proofs.set(proof, text);
        return proof;
      },
      async verify(text, receipt) {
        return proofs.get(receipt) === text;
      },
    });
    const change = (): McpRequest => ({
      ...row(),
      op: 'replace',
      id: 'sample',
      base: '2026-12-16T00:00:00.000Z',
      memo: '  保存後\r\n',
    });
    const matched = change();
    const ordinary = change();
    const original = '  以前の本文\r\n';
    const digest = (id: string, memo: string) =>
      createHash('sha256')
        .update(JSON.stringify([id, memo]))
        .digest('hex');
    const expected = digest(matched.requestId, original);
    await assert.rejects(store.enqueue(row(), original));
    await store.enqueue(matched, original);
    await store.enqueue(ordinary);
    const inspect = async (id: string) => {
      const verified = new Set<string>();
      const versionVerified: Record<string, string> = {};
      const [item] = await store.pending(id, verified, versionVerified);
      assert.ok(!('receipt' in item));
      return { verified: verified.has(id), version: versionVerified[id] };
    };
    const file = (id: string) => [...fixture.files.values()].find((f) => f.metadata.name.includes(id))!;
    const current = file(matched.requestId);
    const old = file(ordinary.requestId);
    const before = JSON.parse(current.data);
    const legacy = JSON.parse(old.data);
    assert.deepEqual(await store.pending(matched.requestId), [matched]);
    assert.deepEqual(await inspect(matched.requestId), { verified: true, version: expected });
    assert.deepEqual(await inspect(ordinary.requestId), { verified: true, version: undefined });
    assert.ok(!current.data.includes('以前の本文'));
    const empty = change();
    await store.enqueue(empty, '');
    assert.deepEqual(await inspect(empty.requestId), {
      verified: true,
      version: digest(empty.requestId, ''),
    });
    const [marker, encoded, proof] = before.receipt.split('.');
    const altered = Buffer.from(digest(matched.requestId, original.trim()), 'hex').toString('base64');
    for (const edit of [
      { memo: before.memo.trim() },
      { base: '2026-12-17T00:00:00.000Z' },
      { receipt: legacy.receipt },
      { receipt: marker + '.' + altered + '.' + proof },
      { receipt: marker + '.bad-digest.' + proof },
      { receipt: proof },
      { receipt: undefined },
    ]) {
      current.data = JSON.stringify({ ...before, ...edit });
      assert.deepEqual(await inspect(matched.requestId), { verified: false, version: undefined });
    }
    old.data = JSON.stringify({ ...legacy, receipt: marker + '.' + encoded + '.' + legacy.receipt });
    assert.deepEqual(await inspect(ordinary.requestId), { verified: false, version: undefined });
  });

  test(provider + ' は PKCE とオフライン許可を使い、接続ごとに検索データと受信箱を分離する', async (t) => {
    const fixture = provider === 'google' ? driveFixture() : dropboxFixture(1);
    intercept(t, fixture.handle);
    const url = new URL(authorizeUrl(provider, config, 'state', 'challenge'));
    assert.equal(
      url.origin,
      provider === 'google' ? 'https://accounts.google.com' : 'https://www.dropbox.com',
    );
    assert.equal(url.searchParams.get('code_challenge'), 'challenge');
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(url.searchParams.get('state'), 'state');
    assert.equal(
      url.searchParams.get('scope'),
      provider === 'google' ? scope : 'files.content.read files.content.write files.metadata.read',
    );
    assert.equal(
      url.searchParams.get(provider === 'google' ? 'access_type' : 'token_access_type'),
      'offline',
    );
    assert.ok(!url.href.includes(config.clientSecret));
    const refresh = await exchangeCode(provider, config, 'test-code', 'verifier');
    assert.equal(refresh, 'cloud-refresh');
    const ns = crypto.randomUUID();
    const first = await openCloud(provider, config, refresh, ns);
    const other = await openCloud(provider, config, refresh, crypto.randomUUID());
    assert.equal(await first.read(), null);
    assert.deepEqual(await first.pending(), []);
    await first.write('複数行\r\nのテスト\n');
    assert.equal(await first.read(), '複数行\r\nのテスト\n');
    await other.write('別の接続');
    await first.write('更新');
    const a = row(),
      b = row();
    await first.enqueue(a);
    await first.enqueue(b);
    await assert.rejects(first.enqueue(a));
    assert.deepEqual(new Set(await first.pending()), new Set([a, b]));
    assert.deepEqual(await first.pending(a.requestId), [a]);
    assert.equal(await first.read(), '更新');
    assert.deepEqual(await other.pending(), []);
    await first.remove(a.requestId);
    await first.remove(a.requestId);
    await first.clear();
    const again = await openCloud(provider, config, refresh, ns);
    assert.equal(await again.read(), null);
    assert.deepEqual(await again.pending(), [b]);
    assert.equal(await other.read(), '別の接続');
  });
}

for (const provider of ['google', 'dropbox'] as const) {
  test(provider + ' は索引と詳細16件の版と所有者を一括取得し、共有状態の変更を見逃さない', async (t) => {
    const fixture = provider === 'google' ? driveFixture() : dropboxFixture();
    const calls = intercept(t, fixture.handle);
    const store = await openCloud(provider, config, 'cloud-refresh', crypto.randomUUID());
    const numbers = Array.from({ length: 16 }, (_, i) => i);
    for (const n of numbers) await store.writePart(n, 'part ' + n);
    const start = calls.length;
    assert.equal((await store.inspectParts(numbers)).size, 16);
    assert.equal(calls.length - start, 2);
    const file = [...fixture.files.values()].find((f) => f.metadata.name === 'detail-3.json')!;
    if (provider === 'google') {
      assert.match(calls.at(-1)!, /sha256Checksum/);
      const metadata = file.metadata as Record<string, unknown>;
      delete metadata.sha256Checksum;
      assert.equal((await store.inspectParts(numbers)).get(3)?.revision, undefined);
      metadata.shared = true;
    } else file.metadata.sharing_info = {};
    await assert.rejects(store.inspectParts(numbers));
  });

  test(provider + ' は必要な索引だけを最大3ファイルずつ読み、16件の解除にも一覧を1回だけ使う', async (t) => {
    const fixture = provider === 'google' ? driveFixture() : dropboxFixture();
    let downloads = 0;
    let active = 0;
    let peak = 0;
    const calls = intercept(t, async (req) => {
      if (!(req.url.endsWith('?alt=media') || req.url.endsWith('/download'))) return fixture.handle(req);
      downloads++;
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setTimeout(resolve, 0));
      active--;
      return fixture.handle(req);
    });
    const ns = crypto.randomUUID();
    const store = await openCloud(provider, config, 'cloud-refresh', ns);
    const snapshot = await store.write('snapshot', '');
    const owners: Record<number, string> = {};
    const slots = Array.from({ length: 16 }, (_, i) => i);
    for (const slot of slots) owners[slot] = (await store.writePart(slot, 'slot ' + slot)).owner;
    const names = [...fixture.files.values()].map((f) => f.metadata.name);
    assert.ok(
      names.includes('detail-7.json') && names.includes('index-0.json') && names.includes('index-7.json'),
    );
    const request = row();
    await store.enqueue(request);
    assert.equal(await store.readPart(15, owners[15]), 'slot 15');
    downloads = 0;
    const before = calls.length;
    assert.deepEqual(await store.readParts({}, []), new Map());
    await store.clearParts({}, slots);
    await assert.rejects(store.readParts(owners, [8, 8]));
    await assert.rejects(store.readParts({}, [8]));
    await assert.rejects(store.clearParts(owners, [8, 8]));
    assert.equal(calls.length, before);
    const pages = [15, 10, 8, 12, 9];
    const result = await store.readParts(owners, pages);
    assert.deepEqual(
      [...result],
      pages.map((n) => [n, 'slot ' + n]),
    );
    assert.equal(downloads, pages.length);
    assert.equal(peak, 3);
    assert.equal(calls.length - before, 2 + pages.length);
    const start = calls.length;
    const reconnect = await openCloud(provider, config, 'cloud-refresh', ns);
    await reconnect.clearParts(owners, slots);
    await reconnect.clear(snapshot);
    assert.equal(calls.length - start, 22);
    assert.deepEqual(await store.inspectParts(slots), new Map());
    assert.deepEqual(await store.pending(), [request]);
  });

  test(provider + ' は索引の合計4 MiBを守り、ファイルの欠落・別ID・重複を拒否する', async (t) => {
    const fixture = provider === 'google' ? driveFixture() : dropboxFixture(1);
    const calls = intercept(t, fixture.handle);
    const store = await openCloud(provider, config, 'cloud-refresh', crypto.randomUUID());
    const size = 2 * 1024 * 1024;
    const text = 'あ'.repeat(Math.floor(size / 3)) + 'ab';
    const first = await store.writePart(8, text);
    const second = await store.writePart(9, text);
    const owners = { 8: first.owner, 9: second.owner };
    assert.equal((await store.readParts(owners, [8, 9])).size, 2);
    await store.writePart(9, text + '!', second.owner);
    await assert.rejects(store.readParts(owners, [8, 9]));
    const find = (name: string) => [...fixture.files.values()].find((f) => f.metadata.name === name)!;
    const page = find('index-1.json');
    const original = { ...page.metadata };
    const otherPage = find('index-0.json');
    page.metadata.id = otherPage.metadata.id;
    await assert.rejects(store.inspectParts([8, 9]));
    await assert.rejects(store.clearParts(owners, [8, 9]));
    // 同じ名前でIDだけ違う結果が別ページから返っても、どちらも採用しない。
    Object.assign(page.metadata, otherPage.metadata, { id: original.id });
    await assert.rejects(store.inspectParts([8, 9]));
    await assert.rejects(store.clearParts(owners, [8, 9]));
    Object.assign(page.metadata, original);
    await store.clearPart(9, second.owner);
    const before = calls.length;
    await assert.rejects(store.readParts(owners, [8, 9]));
    assert.equal(calls.length - before, 2);
    await store.clearParts(owners, [9]);
    const other = await store.writePart(9, '別IDのファイル');
    await assert.rejects(store.readParts(owners, [8, 9]));
    await assert.rejects(store.clearParts(owners, [8, 9]));
    await assert.rejects(store.readPart(8, first.owner));
    assert.equal(await store.readPart(9, other.owner), '別IDのファイル');
  });
}

test('Drive の分割ファイルは版番号だけの変化を許し、本文の変化と不正なチェックサムを検出する', async (t) => {
  const { handle, files } = driveFixture();
  intercept(t, async (request) => {
    const response = await handle(request);
    if (!request.url.includes('uploadType=multipart')) return response;
    const data = await response.json();
    // 作成応答ではまだチェックサムがなく、一覧からは取得できる。
    delete data.sha256Checksum;
    return Response.json(data);
  });
  const store = await openCloud('google', config, 'cloud-refresh', crypto.randomUUID());
  const initial = await store.writePart(8, '本文');
  const file = [...files.values()].find((f) => f.metadata.name === 'index-0.json')!;
  const inspect = async () => (await store.inspectParts([8])).get(8);
  file.metadata.version = '29';
  assert.deepEqual(await inspect(), initial);
  file.metadata.sha256Checksum = createHash('sha256').update('変更後').digest('hex');
  assert.notEqual((await inspect())?.revision, initial.revision);
  file.metadata.sha256Checksum = 'invalid';
  await assert.rejects(inspect);
});

test('Drive の書き込み応答が送信本文と異なる場合は分割ファイルを採用しない', async (t) => {
  const { handle } = driveFixture();
  intercept(t, async (request) => {
    const response = await handle(request);
    if (!request.url.includes('uploadType=multipart')) return response;
    return Response.json({ ...(await response.json()), sha256Checksum: '0'.repeat(64) });
  });
  const store = await openCloud('google', config, 'cloud-refresh', crypto.randomUUID());
  await assert.rejects(store.writePart(0, '本文'));
});

test('Drive は旧形式の JSON も同じ ID のまま更新し、他の MIME 型は拒否する', async (t) => {
  const { handle, files } = driveFixture();
  intercept(t, handle);
  const store = await openCloud('google', config, 'cloud-refresh', crypto.randomUUID());
  await store.write('original');
  const [folder, snapshot] = [...files.values()];
  const id = snapshot.metadata.id;
  snapshot.metadata.mimeType = 'application/octet-stream';
  assert.equal(await store.read(), 'original');
  await store.write('updated');
  assert.equal(files.size, 2);
  assert.equal(files.get(id)?.data, 'updated');
  for (const type of ['text/plain', 'application/vnd.google-apps.shortcut', undefined]) {
    snapshot.metadata.mimeType = type;
    await assert.rejects(store.read());
    await assert.rejects(store.write('unsafe'));
    await assert.rejects(store.clear());
  }
  snapshot.metadata.mimeType = 'application/json';
  folder.metadata.mimeType = 'application/json';
  await assert.rejects(store.read());
  assert.equal(snapshot.data, 'updated');
  assert.equal(snapshot.metadata.trashed, false);
});

test('Drive の作成直後に検索結果が一度空でも、フォルダーやファイルを再作成しない', async (t) => {
  const { handle, files } = driveFixture();
  let creates = 0;
  const hidden = new Set<string>();
  intercept(t, async (req) => {
    const response = await handle(req);
    if (req.method === 'POST' && req.url.startsWith('https://www.googleapis.com/')) creates++;
    if (req.method !== 'GET' || !new URL(req.url).searchParams.has('q')) return response;
    const data = await response.json();
    const id = data.files[0]?.id;
    if (id && !hidden.has(id)) {
      hidden.add(id);
      return Response.json({ files: [] });
    }
    return Response.json(data);
  });
  const store = await openCloud('google', config, 'cloud-refresh', crypto.randomUUID());
  await store.write('saved');
  assert.equal(hidden.size, 2);
  assert.equal(creates, 2);
  assert.equal(files.size, 2);
  assert.equal(await store.read(), 'saved');
});

test('Drive の作成後の照合は空でも打ち切り、別 ID や重複なら直ちに止まる', async (t) => {
  const { handle, files } = driveFixture();
  let attempts = 0;
  let mode = 'empty';
  intercept(t, async (req) => {
    const response = await handle(req);
    if (req.method !== 'GET' || !files.size) return response;
    attempts++;
    const { files: found } = await response.json();
    if (mode === 'empty') return Response.json({ files: [] });
    const other = { ...found[0], id: crypto.randomUUID() };
    return Response.json({ files: mode === 'duplicate' ? [...found, other] : [other] });
  });
  for (mode of ['empty', 'different', 'duplicate']) {
    files.clear();
    attempts = 0;
    const store = await openCloud('google', config, 'cloud-refresh', crypto.randomUUID());
    await assert.rejects(store.write('unsafe'));
    assert.equal(attempts, mode === 'empty' ? 3 : 1);
    assert.equal(files.size, 1);
  }
});

test('Drive は共有された親や重複ファイルを信用せず、変更も削除もしない', async (t) => {
  const { handle, files } = driveFixture();
  intercept(t, handle);
  const store = await openCloud('google', config, 'cloud-refresh', crypto.randomUUID());
  await store.write('original');
  const [folder, snapshot] = [...files.values()];
  folder.metadata.shared = true;
  await assert.rejects(store.write('unsafe'));
  await assert.rejects(store.read());
  await assert.rejects(store.clear());
  folder.metadata.shared = false;
  snapshot.metadata.ownedByMe = false;
  await assert.rejects(store.write('unsafe'));
  snapshot.metadata.ownedByMe = true;
  const id = crypto.randomUUID();
  files.set(id, { metadata: { ...snapshot.metadata, id }, data: 'other' });
  await assert.rejects(store.read());
  await assert.rejects(store.clear());
  assert.equal(snapshot.data, 'original');
  assert.equal(snapshot.metadata.trashed, false);
});

function dropboxConflict(kind = 'file', shape = 'direct') {
  const reason = { '.tag': 'conflict', conflict: { '.tag': kind } };
  const fields = shape === 'direct' ? { reason } : { path: shape === 'nested' ? { reason } : reason };
  return Response.json({ error: { '.tag': 'path', ...fields } }, { status: 409 });
}

test('Dropbox のファイル競合は同じ版の同じ内容だけを再送せずに受け入れる', async (t) => {
  const { files, handle } = dropboxFixture();
  const ns = crypto.randomUUID();
  const path = '/truefav-mcp-' + ns + '/snapshot.json';
  const attempts: string[] = [];
  let reads = 0;
  intercept(t, async (req) => {
    if (req.url.endsWith('/download')) reads++;
    if (!req.url.endsWith('/upload') || !files.has(path)) return handle(req);
    const args = JSON.parse(req.headers.get('Dropbox-API-Arg')!);
    attempts.push(args.path);
    const { rev } = files.get(path)!.metadata;
    assert.deepEqual(args.mode, { '.tag': 'update', update: rev });
    assert.equal(args.strict_conflict, true);
    assert.equal(args.autorename, false);
    assert.equal(args.path, path);
    return dropboxConflict('file', attempts.length === 1 ? 'nested' : 'direct');
  });
  const store = await openCloud('dropbox', config, 'cloud-refresh', ns);
  const owner = await store.write('元の内容', '');
  const { rev } = files.get(path)!.metadata;
  assert.equal(await store.write('元の内容', owner), owner);
  assert.deepEqual(attempts, [path]);
  assert.equal(reads, 1);
  assert.equal(files.get(path)!.metadata.rev, rev);
  await assert.rejects(store.write('新しい内容', owner));
  assert.deepEqual(attempts, [path, path]);
  assert.equal(reads, 2);
  assert.equal(files.get(path)!.metadata.rev, rev);
  assert.equal(files.get(path)!.data, '元の内容');
});

test('Dropbox は別の競合・容量不足・版や所有ファイルの変更を拒否し、再試行しない', async (t) => {
  const { files, handle } = dropboxFixture();
  const ns = crypto.randomUUID();
  const root = '/truefav-mcp-' + ns;
  const path = root + '/index-0.json';
  let scenario = '';
  let reads = 0;
  const attempts: string[] = [];
  intercept(t, async (req) => {
    if (req.url.endsWith('/download')) reads++;
    if (!req.url.endsWith('/upload') || !scenario) return handle(req);
    const args = JSON.parse(req.headers.get('Dropbox-API-Arg')!);
    attempts.push(args.path);
    const file = files.get(path)!.metadata;
    if (scenario === 'folder' || scenario === 'file_ancestor') return dropboxConflict(scenario);
    if (scenario === 'insufficient_space' || scenario === 'no_write_permission')
      return Response.json(
        { error: { '.tag': 'path', path: { reason: { '.tag': scenario } } } },
        { status: 409 },
      );
    if (scenario === 'server') return new Response(null, { status: 503 });
    if (scenario === 'rev') file.rev = 'ffff';
    if (scenario === 'id') file.id = 'id:other';
    if (scenario === 'shared') file.sharing_info = {};
    if (scenario === 'parent') files.get(root)!.metadata.sharing_info = {};
    return dropboxConflict('file', 'path');
  });
  const store = await openCloud('dropbox', config, 'cloud-refresh', ns);
  const { owner } = await store.writePart(8, '元の索引');
  const original = { ...files.get(path)!.metadata };
  for (scenario of [
    'folder',
    'file_ancestor',
    'insufficient_space',
    'no_write_permission',
    'server',
    'rev',
    'id',
    'shared',
    'parent',
    'again',
  ]) {
    attempts.length = 0;
    reads = 0;
    await assert.rejects(store.writePart(8, '差分', owner));
    assert.deepEqual(attempts, [path], scenario);
    assert.equal(reads, scenario === 'again' ? 1 : 0, scenario);
    assert.equal(files.get(path)!.data, '元の索引');
    files.get(path)!.metadata = { ...original };
    delete files.get(root)!.metadata.sharing_info;
  }
});

test('Dropbox は共有フォルダーへの書き込みと同名フォルダーの削除を拒否する', async (t) => {
  const { handle, files } = dropboxFixture();
  intercept(t, handle);
  const store = await openCloud('dropbox', config, 'cloud-refresh', crypto.randomUUID());
  await store.write('original');
  const [folder, snapshot] = [...files.values()];
  folder.metadata.sharing_info = {};
  await assert.rejects(store.write('unsafe'));
  await assert.rejects(store.read());
  delete folder.metadata.sharing_info;
  snapshot.metadata['.tag'] = 'folder';
  await assert.rejects(store.clear());
  assert.equal(files.size, 2);
});

test('検索データの上限をバイト単位で確認し、受信箱の宛先や依頼IDの差し替えを拒否する', async (t) => {
  const { handle, files } = dropboxFixture();
  const calls = intercept(t, handle);
  await assert.rejects(openCloud('dropbox', config, 'cloud-refresh', '../other'));
  assert.equal(calls.length, 0);
  const store = await openCloud('dropbox', config, 'cloud-refresh', crypto.randomUUID());
  const tooBig = 'あ'.repeat(1400000);
  await assert.rejects(store.write(tooBig));
  await assert.rejects(store.remove('../snapshot.json'));
  await assert.rejects(store.pending('../snapshot.json'));
  assert.equal(calls.length, 1);
  await store.write('test');
  await store.enqueue(row());
  const [, snapshot, request] = [...files.values()];
  request.data = JSON.stringify(row());
  await assert.rejects(store.pending());
  snapshot.data = tooBig;
  await assert.rejects(store.read());
});

test('20件の上限を守り、次の時間帯に残りの依頼が見える。承認時に1件だけ再取得できる', async (t) => {
  const { handle } = dropboxFixture();
  intercept(t, handle);
  const store = await openCloud('dropbox', config, 'cloud-refresh', crypto.randomUUID());
  for (let i = 0; i < 21; i++) await store.enqueue(row());
  const now = t.mock.method(Date, 'now', () => 0);
  const first = await store.pending();
  assert.equal(first.length, 20);
  now.mock.mockImplementation(() => 60_000);
  const next = await store.pending();
  assert.equal(new Set([...first, ...next].map((r) => r.requestId)).size, 21);
  assert.deepEqual(await store.pending(first[0].requestId), [first[0]]);
});

test('認証エラーに資格情報を含めず、許可不足と不完全な応答を拒否する', async (t) => {
  let response: () => Response = () => Response.json({ error: 'never-print-me' }, { status: 403 });
  intercept(t, async () => response());
  const attempt = (provider: Provider) => exchangeCode(provider, config, 'test-code', 'verifier');
  await assert.rejects(attempt('google'), /^Error: Cloud storage unavailable$/);
  response = () => Response.redirect('https://unexpected.example/', 307);
  await assert.rejects(attempt('google'), /^Error: Cloud network error$/);
  response = () => new Response('never-print-me');
  await assert.rejects(attempt('google'), /^Error: Invalid cloud data$/);
  response = () =>
    Response.json({ token_type: 'bearer', scope: 'files.content.read', refresh_token: 'never-print-me' });
  await assert.rejects(attempt('dropbox'), /^Error: Cloud storage unavailable$/);
  response = () => {
    throw new Error('never-print-me');
  };
  await assert.rejects(attempt('dropbox'), /^Error: Cloud network error$/);
});
