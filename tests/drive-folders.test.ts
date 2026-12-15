import { test } from 'node:test';
import assert from 'node:assert/strict';
import RemoteStorage from 'remotestoragejs';
import { installDriveFolderFix } from '../src/lib/drive-folders';

const posts = '/remotestorage/truefav/posts/';
const success = { status: 201, responseText: '{"id":"new-folder"}' };
const folderType = 'application/vnd.google-apps.folder';
const reply = (status: number, data: unknown) =>
  ({ status, responseText: JSON.stringify(data) }) as XMLHttpRequest;

// v2で作ったフォルダーを、v3の再検索と親フォルダーの予約にも反映する。
function driveFolders() {
  const entries = new Map<string, { name: string; parent: string; appProperties: Record<string, string> }>();
  function add(id: string, name: string, parent: string) {
    entries.set(id, { name, parent, appProperties: {} });
  }

  function request(method: string, url: URL, body: unknown) {
    assert.equal(url.origin, 'https://www.googleapis.com');
    if (url.pathname === '/drive/v3/files') {
      assert.equal(method, 'GET');
      const query = url.searchParams.get('q') ?? '';
      const filter =
        /^trashed = false and '([\w-]+)' in parents and name = '([^']+)' and mimeType = '([^']+)'$/.exec(
          query,
        );
      assert.ok(filter, query);
      const [, parent, name, mimeType] = filter;
      assert.equal(mimeType, folderType);
      const files = [...entries]
        .filter(([, folder]) => folder.name === name && folder.parent === parent)
        .map(([id]) => ({ id }));
      return reply(200, { files });
    }

    assert.match(url.pathname, /^\/drive\/v3\/files\/[\w-]+$/);
    const id = url.pathname.split('/').at(-1)!;
    const folder = entries.get(id);
    assert.ok(folder);
    const { name, parent, appProperties } = folder;
    if (method === 'PATCH') {
      const patch = JSON.parse(String(body));
      assert.deepEqual(Object.keys(patch), ['appProperties']);
      for (const [key, value] of Object.entries(patch.appProperties)) {
        if (value === null) delete appProperties[key];
        else {
          assert.ok(typeof value === 'string');
          appProperties[key] = value;
        }
      }
    } else assert.equal(method, 'GET');
    return reply(200, {
      id,
      name,
      mimeType: folderType,
      parents: [parent],
      ownedByMe: true,
      shared: false,
      trashed: false,
      appProperties,
    });
  }
  return { add, request };
}

function fixture(response = success) {
  const cache = new Map<string, string>();
  const requests: string[] = [];
  const folders = driveFolders();
  folders.add('parent', 'truefav', 'base');
  const backend = {
    _getFileId: async (path: string) => {
      requests.push(path);
      return cache.get(path);
    },
    _createFolder: async (_path: string): Promise<string> => assert.fail('Unpatched creation'),
    _getParentId: async (path: string) => {
      requests.push(path);
      return 'parent';
    },
    _request: async (method: string, url: string, options: { body?: unknown }) => {
      const target = new URL(url);
      if (target.pathname.startsWith('/drive/v3/')) return folders.request(method, target, options.body);
      assert.equal(method, 'POST');
      assert.equal(url, 'https://www.googleapis.com/drive/v2/files');
      if (response === success) {
        const { title, parents } = JSON.parse(String(options.body));
        folders.add('new-folder', title, parents[0].id);
      }
      return response;
    },
    _fileIdCache: cache,
  };
  installDriveFolderFix(backend);
  return { backend, cache, requests };
}

test('Drive stops after a denied folder creation and retries only on the next lookup', async (context) => {
  const rs = new RemoteStorage({
    logging: false,
    changeEvents: { local: false, window: false, remote: true, conflict: true },
  });
  rs.stopSync();
  await new Promise<void>((resolve) => rs.on('ready', () => resolve()));
  context.after(() => {
    rs.stopSync();
    (rs.local as { closeDB?: () => void })?.closeDB?.();
  });
  rs.setApiKeys({ googledrive: 'fixture-client' });
  const drive = rs.googledrive;
  installDriveFolderFix(drive);

  // 実際の _getFileId の再検索まで通す。作成直後のv2一覧にはまだ何も見えない状態を再現する。
  const created: string[] = [];
  const folders = driveFolders();
  let denied = true;
  drive._request = async (method, url, options) => {
    const target = new URL(url);
    if (target.pathname.startsWith('/drive/v3/')) return folders.request(method, target, options.body);
    if (method === 'GET') return reply(200, { items: [] });
    assert.equal(method, 'POST');
    assert.equal(url, 'https://www.googleapis.com/drive/v2/files');
    const folder = JSON.parse(String(options.body));
    assert.equal(folder.mimeType, 'application/vnd.google-apps.folder');
    created.push(folder.title);
    assert.ok(created.length <= 4, 'folder creation must not loop');
    if (denied) return reply(403, { error: { message: 'private' } });

    const parent = created.length === 2 ? 'root' : created.at(-2);
    assert.ok(parent);
    assert.deepEqual(folder.parents, [{ id: parent }]);
    folders.add(folder.title, folder.title, parent);
    return reply(200, { id: folder.title });
  };

  await assert.rejects(drive.get('/truefav/posts/'), (error: Error) => {
    assert.match(error.message, /403/);
    assert.doesNotMatch(error.message, /private/);
    return true;
  });
  assert.deepEqual(created, ['remotestorage']);

  denied = false;
  assert.equal((await drive.get('/truefav/posts/')).statusCode, 200);
  assert.deepEqual(created, ['remotestorage', 'remotestorage', 'truefav', 'posts']);
});

test('Drive shares concurrent folder creation within one backend and uses the returned ID', async () => {
  const { backend, requests, cache } = fixture();
  const original = backend._createFolder;
  installDriveFolderFix(backend);
  assert.equal(backend._createFolder, original);

  const articles = '/remotestorage/truefav/articles/';
  const ids = await Promise.all([backend._createFolder(articles), backend._createFolder(articles)]);
  assert.deepEqual(ids, ['new-folder', 'new-folder']);
  assert.equal(cache.get(articles), 'new-folder');
  assert.equal(await backend._createFolder(articles), 'new-folder');
  assert.deepEqual(requests, [articles]);
});

test('Drive rejects invalid folder IDs, broken responses and a cache that drops the new ID', async () => {
  for (const responseText of ['bad JSON', 'null', '{}', '{"id":123}', '{"id":" "}']) {
    const { backend, cache } = fixture({ status: 200, responseText });
    await assert.rejects(backend._createFolder(posts));
    assert.equal(cache.size, 0);
  }

  const { backend, cache } = fixture();
  backend._getParentId = async () => '';
  await assert.rejects(backend._createFolder(posts));
  assert.equal(cache.size, 0);

  const other = fixture();
  other.cache.set = () => other.cache;
  await assert.rejects(other.backend._createFolder(posts));
});

test('Drive reuses folder IDs for one short sync without extending the lifetime of file IDs', async (context) => {
  let now = 0;
  context.mock.method(Date, 'now', () => now);
  const { backend, cache, requests } = fixture();
  cache.set(posts, 'folder');
  assert.equal(await backend._getFileId(posts), 'folder');
  now = 1000;
  cache.clear();
  assert.equal(await backend._getFileId(posts), 'folder');
  const file = posts + '123.json';
  cache.set(file, 'first');
  assert.equal(await backend._getFileId(file), 'first');
  cache.set(file, 'second');
  assert.equal(await backend._getFileId(file), 'second');
  now = 30000;
  cache.set(posts, 'new');
  assert.equal(await backend._getFileId(posts), 'new');
  assert.deepEqual(requests, [posts, file, file, posts]);
});

test('Drive refuses unexpected paths before resolving or creating any folder', async () => {
  const { backend, requests } = fixture();
  for (const path of [
    '/',
    '/remotestorage/other/',
    posts + '../',
    posts + '%2e%2e/',
    posts + 'extra/',
    posts + '123.json',
  ]) {
    await assert.rejects(backend._createFolder(path));
  }
  assert.deepEqual(requests, []);
});

test('Drive fails early on incompatible folder APIs', () => {
  const { backend } = fixture();
  for (const key of Object.keys(backend)) {
    assert.throws(() => installDriveFolderFix({ ...backend, [key]: undefined }));
  }
  assert.throws(() => installDriveFolderFix({ ...backend, _fileIdCache: { set() {} } }));
});
