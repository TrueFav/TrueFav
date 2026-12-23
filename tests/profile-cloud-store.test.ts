import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { CloudUnauthorized, type CloudCredentials } from '../src/lib/cloud-auth';
import { profileStore } from '../src/lib/profile-cloud-store';

const account: CloudCredentials = {
  provider: 'googledrive',
  address: 'profile@example.invalid',
  clientId: 'profile',
  token: 'mock-access',
};
const folder = 'TrueFav-Profiles';
const profile = crypto.randomUUID();
const manifest = profile + '.profile';
const snapshot = profile + '.' + crypto.randomUUID() + '.data';
const other = crypto.randomUUID() + '.profile';

function connect(t: TestContext, handler: (req: Request) => Promise<Response> | Response) {
  return t.mock.method(globalThis, 'fetch', (url: string, init: RequestInit) => {
    assert.equal(init.redirect, 'error');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.referrerPolicy, 'no-referrer');
    assert.equal(init.credentials, 'omit');
    assert.ok(init.signal && !init.signal.aborted);
    const req = new Request(url, init);
    assert.equal(req.headers.get('authorization'), 'Bearer mock-access');
    return handler(req);
  });
}

function google() {
  const files = new Map<
    string,
    { id: string; name: string; parents: string[]; shared: boolean; size?: string }
  >();
  const values = new Map<string, string>();
  const events: string[] = [];
  let sequence = 0;
  let pending = '';
  const state = { badHost: false, duplicate: false, late: false };
  function create(item: { name: string; parents: string[] }) {
    const id = 'drive-' + ++sequence;
    const created = { ownedByMe: true, shared: false, trashed: false, ...item, id };
    files.set(id, created);
    return id;
  }
  async function handle(req: Request) {
    const { origin, pathname, searchParams: params } = new URL(req.url);
    assert.equal(origin, 'https://www.googleapis.com');
    const api = '/drive/v3/files';
    if (pathname === api) {
      if (req.method === 'POST') {
        assert.equal(params.get('ignoreDefaultVisibility'), 'true');
        const body = await req.json();
        assert.equal(body.name, folder);
        assert.deepEqual(body.parents, ['root']);
        return Response.json(files.get(create(body)));
      }
      const q = params.get('q')!;
      const parent = /^'([\w-]+)' in parents/.exec(q)![1];
      const name = /name = '([^']+)'/.exec(q)?.[1];
      assert.ok(parent === 'root' ? name === folder : files.get(parent)?.name === folder);
      const selected = [...files.values()].filter(
        (item) => item.parents[0] === parent && (!name || item.name === name),
      );
      if (state.duplicate && selected.length) selected.push(selected[0]);
      if (state.late && name === manifest && selected.length) {
        state.late = false;
        return Response.json({ files: [] });
      }
      const offset = Number(params.get('pageToken'));
      return Response.json({
        files: selected.slice(offset, offset + 1),
        nextPageToken: offset + 1 < selected.length ? String(offset + 1) : undefined,
      });
    }
    if (pathname.startsWith(api + '/')) {
      const id = pathname.split('/').at(-1)!;
      assert.equal(params.get('alt'), 'media');
      events.push('read ' + files.get(id)!.name);
      return new Response(values.get(id));
    }
    assert.ok(pathname.startsWith('/upload' + api));
    assert.equal(params.get('uploadType'), 'resumable');
    if (req.method !== 'PUT') {
      if (req.method === 'POST') {
        assert.equal(params.get('ignoreDefaultVisibility'), 'true');
        pending = create(await req.json());
      } else {
        assert.equal(req.method, 'PATCH');
        pending = pathname.split('/').at(-1)!;
        assert.ok(files.has(pending));
      }
      const host = state.badHost ? 'https://wrong.example.invalid' : origin;
      return new Response(null, {
        headers: { location: host + pathname + '?uploadType=resumable&upload_id=temp' },
      });
    }
    assert.equal(params.get('upload_id'), 'temp');
    const item = files.get(pending)!;
    const body = await req.text();
    item.size = String(Buffer.byteLength(body));
    events.push('write ' + item.name);
    values.set(item.id, body);
    return Response.json(item);
  }
  return { handle, events, files, state };
}

function dropbox() {
  type Metadata = {
    id: string;
    rev: string;
    name: string;
    path_lower: string;
    '.tag': string;
    size: number;
    has_explicit_shared_members?: boolean;
  };
  const root = '/' + folder;
  const files = new Map<string, Metadata>();
  const values = new Map<string, string>();
  const events: string[] = [];
  let serial = 0;
  function put(path: string, text = '') {
    const item: Metadata = {
      id: files.get(path)?.id ?? 'id:' + crypto.randomUUID(),
      '.tag': path === root ? 'folder' : 'file',
      path_lower: path.toLowerCase(),
      rev: (++serial).toString(16),
      name: path.split('/').at(-1)!,
      size: Buffer.byteLength(text),
    };
    files.set(path, item);
    values.set(item.id, text);
    return item;
  }
  const state = { stale: false };
  async function handle(req: Request) {
    const { origin, pathname } = new URL(req.url);
    assert.equal(req.method, 'POST');
    if (origin === 'https://content.dropboxapi.com') {
      const arg = JSON.parse(req.headers.get('Dropbox-API-Arg')!);
      if (pathname === '/2/files/upload') {
        const old = files.get(arg.path);
        assert.equal(arg.strict_conflict, true);
        assert.equal(arg.autorename, false);
        assert.deepEqual(arg.mode, old ? { '.tag': 'update', update: old.rev } : 'add');
        assert.equal(files.get(root)?.['.tag'], 'folder');
        const item = put(arg.path, await req.text());
        events.push('write ' + item.name);
        return Response.json(item);
      }
      assert.equal(pathname, '/2/files/download');
      const item = [...files.values()].find((entry) => entry.id === arg.path)!;
      events.push('read ' + item.name);
      return new Response(values.get(item.id), {
        headers: { 'Dropbox-API-Result': JSON.stringify(state.stale ? { ...item, rev: 'ffff' } : item) },
      });
    }
    assert.equal(origin, 'https://api.dropboxapi.com');
    const { path, cursor } = await req.json();
    assert.ok(cursor || path === root || path.startsWith(root + '/'));
    switch (pathname) {
      case '/2/files/get_metadata':
        return files.has(path)
          ? Response.json(files.get(path))
          : Response.json({ error: { '.tag': 'path', path: { '.tag': 'not_found' } } }, { status: 409 });
      case '/2/files/create_folder_v2':
        assert.equal(path, root);
        return Response.json({ metadata: put(path) });
      case '/2/files/list_folder':
      case '/2/files/list_folder/continue': {
        const offset = Number(cursor ?? 0);
        const data = [...files.values()].slice(1);
        return Response.json({
          entries: data.slice(offset, offset + 1),
          has_more: offset + 1 < data.length,
          cursor: String(offset + 1),
        });
      }
      default:
        assert.fail('Unexpected route');
    }
  }
  return { handle, events, files, state };
}

for (const provider of ['googledrive', 'dropbox'] as const) {
  test(
    provider + ' プロファイルは複数ページの一覧から選択したものだけを読み、端末のデータだけ更新する',
    async (t) => {
      const mock = provider === 'googledrive' ? google() : dropbox();
      connect(t, mock.handle);
      const sizes: number[] = [];
      const store = profileStore({ ...account, provider }, undefined, (bytes) => sizes.push(bytes));
      assert.deepEqual(await store.list(), []);
      assert.equal(await store.read(snapshot), undefined);
      assert.equal(mock.files.size, 0);
      if (provider === 'googledrive') Object.assign(mock.state, { late: true });
      await store.write(manifest, '目録');
      await store.write(snapshot, '第1版');
      await store.write(other, 'ほかの目録');
      assert.deepEqual(sizes, [Buffer.byteLength('第1版')]);
      mock.events.length = 0;
      assert.deepEqual(await store.list(), [manifest, snapshot, other]);
      assert.deepEqual(mock.events, []);
      assert.equal(await store.read(manifest), '目録');
      await store.write(manifest, '目録');
      await assert.rejects(store.write(manifest, '上書き'));
      await store.write(snapshot, '第2版');
      assert.equal(await store.read(snapshot), '第2版');
      assert.deepEqual(mock.events, [
        'read ' + manifest,
        'read ' + manifest,
        'read ' + manifest,
        'write ' + snapshot,
        'read ' + snapshot,
      ]);
    },
  );
}

test('専用名以外・上限超過・ロック後はクラウドへ送らない。401では再認証を促す', async (t) => {
  const fetch = connect(t, () => new Response(null, { status: 401 }));
  const lock = new AbortController();
  const store = profileStore(account, lock.signal);
  for (const name of [
    '../' + manifest,
    manifest.toUpperCase(),
    'foo.data',
    'posts/1.json',
    profile + '.data',
    snapshot + '?a=1',
  ]) {
    await assert.rejects(store.write(name, 'a'));
    await assert.rejects(store.read(name));
  }
  await assert.rejects(store.write(snapshot, 'x'.repeat(64 * 1024 * 1024 + 1)), /64 MiB/);
  assert.equal(fetch.mock.callCount(), 0);
  await assert.rejects(store.list(), CloudUnauthorized);
  lock.abort();
  await assert.rejects(store.read(manifest));
  assert.equal(fetch.mock.callCount(), 1);
});

test('Drive の共有フォルダー・共有ファイル・同名重複・外部の送信先は使わない', async (t) => {
  const mock = google();
  connect(t, mock.handle);
  const store = profileStore(account);
  await store.write(manifest, 'test');
  mock.events.length = 0;
  for (const item of mock.files.values()) {
    item.shared = true;
    await assert.rejects(store.read(manifest));
    await assert.rejects(store.list());
    item.shared = false;
  }
  mock.state.duplicate = true;
  await assert.rejects(store.read(manifest));
  mock.state.duplicate = false;
  mock.state.badHost = true;
  await assert.rejects(store.write(snapshot, 'private'));
  assert.deepEqual(mock.events, []);
});

test('Dropbox の共有フォルダー・明示の共有・ダウンロード中の更新は拒否する', async (t) => {
  const mock = dropbox();
  connect(t, mock.handle);
  const store = profileStore({ ...account, provider: 'dropbox' });
  await store.write(manifest, 'test');
  mock.events.length = 0;
  for (const item of mock.files.values()) {
    item.has_explicit_shared_members = true;
    await assert.rejects(store.read(manifest));
    await assert.rejects(store.list());
    item.has_explicit_shared_members = false;
  }
  assert.deepEqual(mock.events, []);
  mock.state.stale = true;
  await assert.rejects(store.read(manifest));
});
