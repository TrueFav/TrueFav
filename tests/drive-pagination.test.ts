import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDrivePagination } from '../src/lib/drive-pagination';
import { userErrorMessage } from '../src/lib/user-error';

function item(index: number, title = `${index}.json`) {
  return {
    id: `file-${index}`,
    title,
    mimeType: 'application/json',
    etag: `"revision-${index}"`,
    fileSize: '128',
  };
}

function mockBackend(
  pages: Array<{ status: number; responseText: string }>,
  id: string | null = 'parent-id',
) {
  const requests: URL[] = [];
  const cache = new Map<string, string>();
  const backend = {
    _getFolder: async (
      _path: string,
    ): Promise<{
      statusCode: number;
      body?: Record<
        string,
        {
          ETag: string;
          'Content-Type'?: string;
          'Content-Length'?: string | number;
        }
      >;
    }> => {
      throw new Error('Unpatched listing should not execute');
    },
    _getFileId: async (_path: string) => id,
    _request: async (method: string, url: string, _options: Record<string, unknown>) => {
      assert.equal(method, 'GET');
      requests.push(new URL(url));
      const response = pages[requests.length - 1];
      assert.ok(response, 'Unexpected extra request');
      return response;
    },
    _fileIdCache: {
      set: (path: string, fileId: string) => {
        cache.set(path, fileId);
      },
    },
    stripQuotes: (value: string) => value.replace(/^["']|["']$/g, ''),
  };
  installDrivePagination(backend);
  return { backend, requests, cache };
}

const response = (value: unknown) => ({
  status: 200,
  responseText: JSON.stringify(value),
});

test('Drive folder discovery only requests the visible remotestorage/truefav path', async () => {
  for (const [path, name] of [
    ['/', 'remotestorage'],
    ['/remotestorage/', 'truefav'],
  ]) {
    const folder = {
      ...item(1, name),
      mimeType: 'application/vnd.google-apps.folder',
    };
    const { backend, requests, cache } = mockBackend([
      response({
        items: [folder, item(2, name), { ...folder, title: 'other' }],
      }),
    ]);
    const listing = await backend._getFolder(path);
    assert.equal(
      requests[0].searchParams.get('q'),
      "'parent-id' in parents and trashed = false and mimeType = 'application/vnd.google-apps.folder' and title = '" +
        name +
        "'",
    );
    assert.deepEqual(Object.keys(listing.body!), [name + '/']);
    assert.deepEqual([...cache.keys()], [path + name + '/']);
  }
});

test('Google Drive listing follows nextPageToken beyond 1,000 files and populates the complete cache', async () => {
  const first = Array.from({ length: 1000 }, (_, index) => item(index));
  const folder = {
    ...item(1002, '日本語 folder'),
    mimeType: 'application/vnd.google-apps.folder',
  };
  const { backend, requests, cache } = mockBackend([
    response({ items: first, nextPageToken: 'page +/2=' }),
    response({ items: [item(1000), item(1001), folder] }),
  ]);
  const listing = await backend._getFolder('/remotestorage/truefav/posts/');
  assert.equal(listing.statusCode, 200);
  assert.equal(Object.keys(listing.body!).length, 1003);
  assert.equal(listing.body!['1001.json'].ETag, 'revision-1001');
  assert.deepEqual(listing.body!['日本語 folder/'], { ETag: 'revision-1002' });
  assert.equal(cache.get('/remotestorage/truefav/posts/%E6%97%A5%E6%9C%AC%E8%AA%9E%20folder/'), 'file-1002');
  assert.equal(cache.size, 1003);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].searchParams.get('pageToken'), null);
  assert.equal(requests[1].searchParams.get('pageToken'), 'page +/2=');
  assert.equal(requests[0].searchParams.get('maxResults'), '1000');
  assert.match(requests[0].searchParams.get('fields')!, /nextPageToken/);
  for (const page of requests) {
    const fields = page.searchParams.get('fields')!;
    assert.match(fields, /labels\(trashed\)/);
    assert.doesNotMatch(fields, /downloadUrl/);
  }
  assert.equal(requests[0].searchParams.get('q'), "'parent-id' in parents and trashed = false");
});

test('同期用のフォルダーが同名で複数ある場合は、どちらのIDも採用しない', async () => {
  for (const [path, name] of [
    ['/', 'remotestorage'],
    ['/remotestorage/', 'truefav'],
    ['/remotestorage/truefav/', 'posts'],
    ['/remotestorage/trial/', 'articles'],
  ]) {
    const first = {
      ...item(1, name),
      mimeType: 'application/vnd.google-apps.folder',
    };
    const { backend, cache } = mockBackend([response({ items: [first, { ...first, id: 'other' }] })]);
    await assert.rejects(backend._getFolder(path), (error) => {
      assert.match(userErrorMessage(error, '同期できませんでした。'), /同名/);
      return true;
    });
    assert.equal(cache.size, 0);
  }
});

test('別ページで同じ同期ファイル名に異なるIDが見つかると、一覧全体を破棄する', async () => {
  const bookmark = 'web-' + 'a'.repeat(64) + '.json';
  for (const [path, name] of [
    ['/remotestorage/truefav/posts/', '123.json'],
    ['/remotestorage/truefav/posts/', 'pack-v1-2f.json'],
    ['/remotestorage/truefav/posts/pins-v1/', 'state.json'],
    ['/remotestorage/truefav/posts/pins-v1/', 'appearance-v1.json'],
    ['/remotestorage/truefav/posts/pins-v1/', 'searches-v1.json'],
    ['/remotestorage/trial/posts/', bookmark],
    ['/remotestorage/truefav/articles/', bookmark],
  ]) {
    const { backend, cache } = mockBackend([
      response({ items: [item(1), item(2, name)], nextPageToken: 'second' }),
      response({ items: [item(3, name)] }),
    ]);
    await assert.rejects(backend._getFolder(path), /同名/);
    assert.equal(cache.size, 0);
  }
});

test('同じIDの再掲、ゴミ箱の同名ファイル、同期対象外の名前の重複は無視する', async () => {
  const { backend, cache } = mockBackend([
    response({
      items: [item(1), item(2, 'memo.json')],
      nextPageToken: 'second',
    }),
    response({
      items: [item(1), { ...item(3, '1.json'), labels: { trashed: true } }, item(4, 'memo.json')],
    }),
  ]);
  const listing = await backend._getFolder('/posts/');
  assert.deepEqual(Object.keys(listing.body!), ['1.json', 'memo.json']);
  assert.equal(cache.get('/posts/1.json'), 'file-1');
  assert.equal(cache.get('/posts/memo.json'), 'file-4');
});

test('a single page without nextPageToken completes, ignores trashed items and preserves unusual filenames safely', async () => {
  const { backend, requests, cache } = mockBackend([
    response({
      items: [item(1, '__proto__'), item(2, "a'b.json"), { ...item(3), labels: { trashed: true } }],
    }),
  ]);
  const listing = await backend._getFolder('/posts/');
  assert.equal(requests.length, 1);
  assert.equal(Object.keys(listing.body!).length, 2);
  assert.equal(listing.body!['__proto__'].ETag, 'revision-1');
  assert.equal(cache.get('/posts/a%27b.json'), 'file-2');
  assert.equal(cache.has('/posts/3.json'), false);
});

test('empty intermediate pages are followed and missing folders retain 404 behavior', async () => {
  const { backend, requests } = mockBackend([
    response({ nextPageToken: 'second' }),
    response({ items: [item(1)] }),
  ]);
  assert.equal(Object.keys((await backend._getFolder('/posts/')).body!).length, 1);
  assert.equal(requests.length, 2);
  const missing = mockBackend([], null);
  assert.deepEqual(await missing.backend._getFolder('/missing/'), {
    statusCode: 404,
  });
  assert.equal(missing.requests.length, 0);
});

test('repeated pagination tokens abort instead of looping or committing partial cache', async () => {
  const { backend, requests, cache } = mockBackend([
    response({ items: [item(1)], nextPageToken: 'same' }),
    response({ items: [item(2)], nextPageToken: 'same' }),
  ]);
  await assert.rejects(backend._getFolder('/posts/'), /同じ取得位置/);
  assert.equal(requests.length, 2);
  assert.equal(cache.size, 0);
});

test('later-page HTTP failures never turn a partial listing into a successful synchronization', async () => {
  const { backend, cache } = mockBackend([
    response({ items: [item(1)], nextPageToken: 'second' }),
    { status: 503, responseText: 'Unavailable' },
  ]);
  await assert.rejects(backend._getFolder('/posts/'), /503/);
  assert.equal(cache.size, 0);
});

test('malformed pages and incompatible backend shapes fail explicitly; installation is idempotent', async () => {
  assert.throws(() => installDrivePagination({}), /内部形式/);
  for (const body of [{ items: {} }, { items: [{ id: 'missing-fields' }] }, { nextPageToken: 123 }]) {
    const { backend } = mockBackend([response(body)]);
    await assert.rejects(backend._getFolder('/posts/'));
  }
  const { backend } = mockBackend([{ status: 200, responseText: 'not json' }]);
  const installedMethod = backend._getFolder;
  installDrivePagination(backend);
  assert.equal(backend._getFolder, installedMethod);
  await assert.rejects(backend._getFolder('/posts/'), /応答が正しく/);
});
