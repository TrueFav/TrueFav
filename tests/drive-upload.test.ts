import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDrivePutFix } from '../src/lib/drive-upload';

const path = '/truefav/posts/123.json';
const upload = 'https://www.googleapis.com/upload/drive/v2/files';
const location = upload + '?uploadType=resumable&upload_id=fixture';
const session = { status: 200, getResponseHeader: (key: string) => (key === 'Location' ? location : null) };
const saved = {
  status: 200,
  responseText: JSON.stringify({ id: 'created', etag: '"after-upload"', mimeType: 'application/json' }),
};
type Options = { ifMatch?: string; ifNoneMatch?: string };

function fixture(id: string | null = null, start: unknown = session, result: unknown = saved) {
  const requests: { method: string; url: string; headers: Record<string, string>; body: string }[] = [];
  const properties: Record<string, string> = {};
  const metadata = (body: unknown) => ({ status: 200, responseText: JSON.stringify(body) });
  const backend = {
    put: async (_path: string, _body: unknown, _type: string, _options?: Options): Promise<unknown> =>
      assert.fail('Unpatched put'),
    _getFileId: async (fullPath: string) => {
      assert.equal(fullPath, '/remotestorage' + path);
      return id;
    },
    _getParentId: async (fullPath: string) => {
      assert.equal(id, null);
      assert.equal(fullPath, '/remotestorage' + path);
      return 'parent';
    },
    _request: async (
      method: string,
      url: string,
      options: { headers: Record<string, string>; body: string },
    ) => {
      const { pathname } = new URL(url);
      if (pathname === '/drive/v3/files/parent') {
        if (method === 'PATCH') {
          for (const [key, value] of Object.entries(JSON.parse(options.body).appProperties)) {
            if (value === null) delete properties[key];
            else properties[key] = String(value);
          }
        } else assert.equal(method, 'GET');
        return metadata({
          id: 'parent',
          name: 'posts',
          mimeType: 'application/vnd.google-apps.folder',
          ownedByMe: true,
          shared: false,
          trashed: false,
          appProperties: properties,
        });
      }
      if (pathname === '/drive/v3/files') {
        assert.equal(method, 'GET');
        return metadata({ files: requests.length === 2 ? [{ id: 'created' }] : [] });
      }
      requests.push({ method, url, ...options });
      return requests.length === 1 ? start : result;
    },
    addQuotes: (value: string) => '"' + value + '"',
    stripQuotes: (value: string) => value.slice(1, -1),
  };
  installDrivePutFix(backend);
  return {
    backend,
    requests,
    send: (options?: Options) =>
      backend.put(path, { hello: 'world' }, 'application/json; charset=UTF-8', options),
  };
}

test('Drive starts a create with POST and sends the JSON once with PUT to the returned session', async () => {
  const { send, requests } = fixture();
  assert.deepEqual(await send({ ifNoneMatch: '*' }), {
    statusCode: 200,
    contentType: 'application/json',
    revision: 'after-upload',
  });
  assert.deepEqual(
    requests.map((r) => [r.method, r.url]),
    [
      ['POST', upload + '?uploadType=resumable'],
      ['PUT', location],
    ],
  );
  assert.deepEqual(JSON.parse(requests[0].body), {
    mimeType: 'application/json',
    parents: [{ id: 'parent' }],
    title: '123.json',
  });
  assert.equal(requests[0].headers['X-Upload-Content-Type'], 'application/json');
  assert.equal(requests[1].headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(requests[1].body), { hello: 'world' });
});

test('Drive starts an update with the prior ETag and leaves the file name and parent alone', async () => {
  const { send, requests } = fixture('existing');
  await send({ ifMatch: 'prior-revision' });
  assert.deepEqual(
    requests.map((r) => r.method),
    ['PUT', 'PUT'],
  );
  assert.equal(requests[0].url, upload + '/existing?uploadType=resumable');
  assert.equal(requests[0].headers['If-Match'], '"prior-revision"');
  assert.deepEqual(JSON.parse(requests[0].body), { mimeType: 'application/json' });
});

test('Drive detects conflicts before creation, at session start and during upload', async () => {
  const conflict = { statusCode: 412, revision: 'conflict' };
  const existing = fixture('existing'),
    missing = fixture();
  assert.deepEqual(await existing.send({ ifNoneMatch: '*' }), conflict);
  assert.deepEqual(await missing.send({ ifMatch: 'gone' }), conflict);
  assert.equal(existing.requests.length + missing.requests.length, 0);
  for (const atStart of [true, false]) {
    const { send, requests } = fixture('existing', atStart ? { status: 412 } : session, { status: 412 });
    assert.deepEqual(await send({ ifMatch: 'old' }), conflict);
    assert.equal(requests.length, atStart ? 1 : 2);
  }
});

test('Drive never sends card data on an invalid or rejected session', async () => {
  for (const value of [
    null,
    '',
    'broken',
    location.replace('https:', 'http:'),
    location.replace('www.googleapis.com', 'www.googleapis.com.example.org'),
    location.replace('www.', 'user@www.'),
    location.replace('/upload/', '/other/'),
    upload,
  ]) {
    const { send, requests } = fixture(null, { status: 200, getResponseHeader: () => value });
    await assert.rejects(send(), /保存結果/);
    assert.equal(requests.length, 1);
  }
  for (const start of [
    { ...session, status: 403, responseText: 'private' },
    { status: 500 },
    { status: 200 },
  ]) {
    const { send, requests } = fixture(null, start);
    await assert.rejects(send(), (error: Error) => {
      assert.doesNotMatch(error.message, /private/);
      if (start.status !== 200) assert.match(error.message, new RegExp(String(start.status)));
      return true;
    });
    assert.equal(requests.length, 1);
  }
});

test('Drive rejects failed uploads, incomplete metadata, and incompatible backend shapes', async () => {
  const { send, backend } = fixture(null, session, { status: 503 });
  await assert.rejects(send(), /503/);
  for (const responseText of ['bad', '{}', 'null', '{"mimeType":"application/json","etag":""}']) {
    await assert.rejects(fixture(null, session, { status: 200, responseText }).send(), /保存結果/);
  }
  const installed = backend.put;
  installDrivePutFix(backend);
  assert.equal(backend.put, installed);
  assert.throws(() => installDrivePutFix({}), /保存形式/);
});

test('Drive leaves serialized JSON, scalars, and plain text untouched for both creates and updates', async () => {
  const document = { id: '123', text: '日本語と改行\n本文', tags: ['読書', 'あとで 読む'] };
  for (const id of [null, 'existing']) {
    for (const value of [document, 'a string', 42, null, true]) {
      const { backend, requests } = fixture(id);
      await backend.put(path, JSON.stringify(value), 'application/json; charset=UTF-8');
      assert.deepEqual(JSON.parse(requests[1].body), value);
    }
    for (const type of ['text/plain', 'application/json']) {
      const { backend, requests } = fixture(id);
      await backend.put(path, 'plain text', type);
      assert.equal(requests[1].body, 'plain text');
    }
  }
});
