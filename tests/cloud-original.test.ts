import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { CloudUnauthorized, type CloudCredentials } from '../src/lib/cloud-auth';
import { canReadOriginal, canUploadOriginal, readOriginal, uploadOriginal } from '../src/lib/cloud-original';

const account: CloudCredentials = {
  provider: 'googledrive',
  address: 'demo@example.invalid',
  token: 'test-only',
  clientId: 'demo',
};
const signal = new AbortController().signal;
const text = 'sample';
const file = new File([text], "メモ 'A'.txt", { type: 'text/plain' });
const sha = createHash('sha256').update(text).digest('hex');
const url = 'https://drive.google.com/file/d/file-1/view';
const backup = JSON.stringify({ app: 'TrueFav', version: 1, format: 'library' });
const api = 'https://www.googleapis.com';
const files = '/drive/v3/files';
const session = api + '/upload/drive/v3/files?uploadType=resumable&upload_id=example';
const folder = {
  id: 'folder-1',
  name: 'TrueFav Originals',
  mimeType: 'application/vnd.google-apps.folder',
  appProperties: { truefavRole: 'originals' },
  ownedByMe: true,
  trashed: false,
  shared: false,
};
const original = {
  ...folder,
  id: 'file-1',
  name: file.name,
  mimeType: file.type,
  parents: [folder.id],
  appProperties: { truefavSha256: sha },
  size: String(file.size),
  sha256Checksum: sha,
  isAppAuthorized: true,
  capabilities: { canDownload: true },
};

function list(...ids: string[]) {
  return Response.json({ files: ids.map((id) => ({ id })) });
}

// すべてのリクエストをここで止める。成功・失敗を問わず、実際の送信先とオプションを検査する。
type DriveCall = { url: URL; options: RequestInit };
function mockDrive(t: TestContext, handle?: (request: DriveCall) => Response | undefined) {
  const replies: (Response | Error)[] = [];
  const calls: DriveCall[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string, options: RequestInit) => {
    const request = { url: new URL(input), options };
    calls.push(request);
    const next = handle?.(request) ?? replies.shift();
    if (!next || next instanceof Error) throw next ?? new Error('Unexpected request');
    return next;
  });
  t.after(() => {
    assert.equal(replies.length, 0);
    for (const { url, options } of calls) {
      assert.equal(url.origin, api);
      assert.match(url.pathname, /^\/(?:upload\/)?drive\/v3\/files(?:\/[\w-]+)?$/);
      assert.equal(url.href.includes('test-only'), false);
      assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer test-only');
      assert.equal(options.redirect, 'error');
      assert.equal(options.credentials, 'omit');
      assert.equal(options.referrerPolicy, 'no-referrer');
      assert.equal(options.cache, 'no-store');
      assert.equal(options.signal, signal);
    }
  });
  return { replies, calls };
}

// 順番の確認中はフォルダーを何度も読む。実際の作成と本文送信は従来どおり個別に検査する。
function mockCreation(t: TestContext, hasFolder: boolean) {
  const sync = { ...folder, id: 'sync', name: 'truefav', parents: ['storage'], appProperties: { keep: '1' } };
  const parents = [structuredClone(folder), structuredClone(sync)];
  let hasFile = false;
  const { replies, calls } = mockDrive(t, ({ url, options }) => {
    const query = url.searchParams.get('q') ?? '';
    if (url.pathname === files && query) {
      if (query.includes("name = 'remotestorage'") && query.includes("'root' in parents"))
        return list('storage');
      if (query.includes("name = 'truefav'") && query.includes("'storage' in parents")) return list(sync.id);
      if (query.includes('truefavRole')) return hasFolder ? list(folder.id) : list();
      if (query.includes('truefavSha256')) return hasFile ? list(original.id) : list();
    }
    if (url.pathname === files + '/' + original.id && !options.method)
      return hasFile ? Response.json(original) : new Response(null, { status: 404 });

    const parent = parents.find((item) => url.pathname === files + '/' + item.id);
    if (parent) {
      if (options.method === 'PATCH') {
        const properties: Record<string, string> = parent.appProperties;
        const patch = JSON.parse(String(options.body));
        for (const [key, value] of Object.entries<string | null>(patch.appProperties)) {
          if (value === null) delete properties[key];
          else properties[key] = value;
        }
      }
      return Response.json(parent);
    }
    if (options.method === 'POST' && url.pathname === files) hasFolder = true;
    if (options.method === 'PUT' && url.href === session) hasFile = true;
  });
  t.after(() => {
    for (const { url, options } of calls.filter(({ options }) => options.method === 'PATCH')) {
      assert.ok(parents.some((item) => url.pathname === files + '/' + item.id));
      const patch = JSON.parse(String(options.body));
      assert.deepEqual(Object.keys(patch), ['appProperties']);
      assert.ok(!('keep' in patch.appProperties || 'truefavRole' in patch.appProperties));
    }
  });
  return { replies, calls, parents };
}

test('接続先と個別ファイルを限定し、曖昧な URL・未対応サービス・バックアップには通信しない', async (t) => {
  const { calls } = mockDrive(t);
  assert.equal(canUploadOriginal('googledrive'), true);
  assert.equal(canUploadOriginal('dropbox'), true);
  assert.equal(canUploadOriginal('remotestorage'), false);
  assert.equal(canReadOriginal('dropbox', url), false);
  for (const address of [
    url,
    'https://drive.google.com/file/u/1/d/file-1/preview',
    'https://drive.google.com/uc?id=file-1',
    'https://drive.usercontent.google.com/download?id=file-1',
  ])
    assert.equal(canReadOriginal('googledrive', address), true);
  for (const address of [
    url + '?id=other',
    url.replace('.com', '.com.example.invalid'),
    url.replace('https://', 'https://user@'),
    'https://drive.google.com/uc?id=a&id=b',
    'https://drive.google.com/drive/folders/other',
    'https://docs.google.com/document/d/file-1/view',
    'https://www.dropbox.com/s/example/demo.pdf',
  ]) {
    assert.equal(canReadOriginal('googledrive', address), false);
    await assert.rejects(readOriginal(account, address, signal));
  }
  const dropbox = { ...account, provider: 'dropbox' } as const;
  await assert.rejects(uploadOriginal(dropbox, file, 'invalid', signal));
  await assert.rejects(readOriginal(dropbox, url, signal));
  await assert.rejects(uploadOriginal(account, new File([backup], '改名.txt'), sha, signal));
  await assert.rejects(uploadOriginal(account, file, "x' or 'x", signal));
  const large = Object.defineProperty(new File([], 'large.bin'), 'size', { value: 100 * 1024 ** 2 + 1 });
  await assert.rejects(uploadOriginal(account, large, sha, signal));
  await assert.rejects(readOriginal(account, url, AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(calls.length, 0);
});

test('初回は非公開で作成し、応答が途切れても生成済み ID で確認する。同じ内容の再選択で複製しない', async (t) => {
  const { replies, calls, parents } = mockCreation(t, false);
  replies.push(
    Response.json({ ids: [folder.id] }),
    Response.json({ id: folder.id }),
    Response.json({ ids: [original.id] }),
    new Response(null, { headers: { Location: session } }),
    new Error('simulated lost response'),
  );
  const renamed = new File([text], '別名.txt');
  const results = await Promise.all([
    uploadOriginal(account, file, sha, signal),
    uploadOriginal(account, renamed, sha, signal),
  ]);
  assert.deepEqual(results, [url, url]);
  assert.match(calls[0].url.searchParams.get('q')!, /'root' in parents.*TrueFav Originals.*truefavRole/);
  const searches = calls
    .map(({ url }) => url.searchParams.get('q') ?? '')
    .filter((q) => q.includes('truefavSha256'));
  assert.ok(searches.length >= 4);
  for (const query of searches) {
    assert.match(query, /'folder-1' in parents.*truefavSha256/);
    assert.ok(query.includes(sha));
  }
  for (const parent of parents) {
    assert.ok(
      calls.some(
        ({ url, options }) => options.method === 'PATCH' && url.pathname === files + '/' + parent.id,
      ),
    );
  }
  assert.deepEqual(
    parents.map((item) => item.appProperties),
    [folder.appProperties, { keep: '1' }],
  );
  const writes = calls.filter(({ options }) => options.method && options.method !== 'PATCH');
  assert.deepEqual(
    writes.map(({ options }) => options.method),
    ['POST', 'POST', 'PUT'],
  );
  assert.deepEqual(
    writes.map(({ url }) => url.pathname),
    [files, '/upload' + files, '/upload' + files],
  );
  for (const { url } of writes.slice(0, 2))
    assert.equal(url.searchParams.get('ignoreDefaultVisibility'), 'true');
  for (const [index, item, parent] of [
    [0, folder, 'root'],
    [1, original, folder.id],
  ] as const) {
    const metadata = JSON.parse(String(writes[index].options.body));
    assert.deepEqual(metadata, {
      id: item.id,
      name: item.name,
      mimeType: item.mimeType,
      parents: [parent],
      appProperties: item.appProperties,
    });
  }
  assert.equal(writes[2].url.href, session);
  assert.equal(writes[2].options.body, file);
  // 途切れた応答をIDで照合し、初回と再利用時の両方で現在の内容を検証する。
  assert.equal(calls.filter(({ url }) => url.pathname === files + '/' + original.id).length, 3);
  assert.equal(calls[calls.indexOf(writes[2]) + 1].url.pathname, files + '/' + original.id);
});

test('共有済み・内容変更済み・重複・検索途中の候補は採用せず、上書きもしない', async (t) => {
  const { replies, calls } = mockDrive(t);
  for (const response of [
    list(folder.id, 'other'),
    Response.json({ files: [], nextPageToken: 'next' }),
    Response.json({ files: [], incompleteSearch: true }),
    list('invalid/path'),
  ]) {
    replies.push(response);
    await assert.rejects(uploadOriginal(account, file, sha, signal));
  }
  for (const changes of [{ shared: true }, { ownedByMe: false }, { appProperties: {} }]) {
    replies.push(list(folder.id), Response.json({ ...folder, ...changes }));
    await assert.rejects(uploadOriginal(account, file, sha, signal));
  }
  for (const changes of [
    { appProperties: {} },
    { sha256Checksum: '0'.repeat(64) },
    { sha256Checksum: undefined },
    { parents: ['other'] },
    { shared: true },
    { size: '100' },
  ]) {
    replies.push(
      list(folder.id),
      Response.json(folder),
      list(original.id),
      Response.json({ ...original, ...changes }),
    );
    await assert.rejects(uploadOriginal(account, file, sha, signal));
  }
  assert.ok(calls.every(({ options }) => !options.method));
});

test('同期先が未作成・重複・共有済みなら予約も原本フォルダーの作成も行わない', async (t) => {
  const { replies, calls } = mockDrive(t);
  const sync = { ...folder, id: 'sync', name: 'truefav', appProperties: {} };
  for (const responses of [
    [list()],
    [list('storage'), list()],
    [list('storage'), list('sync', 'other')],
    [list('storage'), list('sync'), Response.json({ ...sync, shared: true })],
    [list('storage'), list('sync'), Response.json({ ...sync, ownedByMe: false })],
  ]) {
    replies.push(list(), ...responses);
    await assert.rejects(uploadOriginal(account, file, sha, signal));
    assert.equal(replies.length, 0);
  }
  assert.ok(calls.every(({ url, options }) => !options.method && !url.pathname.includes('generateIds')));
});

// 送信先の検証に失敗したら、本文を送らず予約をすぐに解放する。
for (const [label, location] of [
  ['外部サイト', session.replace(api, 'https://example.invalid')],
  ['既存ファイル', session.replace('files?', 'files/existing?')],
  ['アップロードIDなし', session.replace('upload_id', 'other')],
]) {
  test('不正なセッションには本文を送らない・' + label, async (t) => {
    const { replies, calls, parents } = mockCreation(t, true);
    replies.push(
      Response.json({ ids: [original.id] }),
      new Response(null, { headers: { Location: location } }),
    );
    await assert.rejects(uploadOriginal(account, file, sha, signal));
    assert.ok(calls.every(({ options }) => options.method !== 'PUT'));
    assert.deepEqual(parents[0].appProperties, folder.appProperties);
    const started = calls.findIndex(({ url }) => url.pathname === '/upload' + files);
    assert.ok(started >= 0);
    assert.ok(calls.slice(started + 1).every(({ url }) => !url.searchParams.has('q')));
  });
}

test('一時読み取りは共有キーを送らず、許可されたファイルの本文だけを File にする', async (t) => {
  const { replies, calls } = mockDrive(t);
  replies.push(Response.json(original), new Response(text));
  const result = await readOriginal(account, url + '?resourcekey=secret#other', signal);
  assert.equal(result.name, file.name);
  assert.equal(result.type, file.type);
  assert.equal(await result.text(), text);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url.href, api + files + '/' + original.id + '?alt=media');
  assert.ok(calls.every(({ url }) => !url.href.includes('secret')));
});

test('原本の送信で401を受けたら、同じ認証情報で再送も照合も行わない', async (t) => {
  const { replies, calls } = mockCreation(t, true);
  replies.push(
    Response.json({ ids: [original.id] }),
    new Response(null, { headers: { Location: session } }),
    new Response(null, { status: 401 }),
  );
  await assert.rejects(uploadOriginal(account, file, sha, signal), CloudUnauthorized);
  assert.equal(calls.at(-1)?.options.method, 'PUT');
  assert.equal(calls.filter(({ options }) => options.method === 'PUT').length, 1);
});

test('原本の読み取りでは認証切れとファイル単位の権限不足を区別する', async (t) => {
  const { replies, calls } = mockDrive(t);
  replies.push(
    new Response(null, { status: 403 }),
    Response.json(original),
    new Response(null, { status: 401 }),
  );
  await assert.rejects(readOriginal(account, url, signal), (error) => !(error instanceof CloudUnauthorized));
  await assert.rejects(readOriginal(account, url, signal), CloudUnauthorized);
  assert.equal(calls.length, 3);
});

test('許可・サイズ・形式を事前に調べ、同期ファイルやバックアップの本文は要求しない', async (t) => {
  const { replies, calls } = mockDrive(t);
  for (const changes of [
    { isAppAuthorized: false },
    { capabilities: {} },
    { trashed: true },
    { size: undefined },
    { size: String(16 * 1024 ** 2 + 1) },
    { name: 'truefav-mcp.jsonl' },
    { name: 'web-' + sha + '.json' },
    { name: '123.json' },
    { mimeType: 'application/vnd.google-apps.shortcut' },
  ]) {
    replies.push(Response.json({ ...original, ...changes }));
    await assert.rejects(readOriginal(account, url, signal));
  }
  assert.ok(calls.every(({ url }) => !url.searchParams.has('alt')));
});

test('改名されたバックアップや途中でサイズが変わった応答は破棄し、上限を超えたら転送を止める', async (t) => {
  const { replies } = mockDrive(t);
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(file.size + 1));
    },
    cancel() {
      cancelled = true;
    },
  });
  replies.push(
    Response.json({ ...original, size: String(backup.length) }),
    new Response(backup),
    Response.json(original),
    new Response('a'),
    Response.json(original),
    new Response(text, { headers: { 'Content-Length': '99999' } }),
    Response.json(original),
    new Response(stream),
  );
  for (let i = 0; i < 4; i++) await assert.rejects(readOriginal(account, url, signal));
  assert.equal(cancelled, true);
});
