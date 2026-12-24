// Web版とモバイル版の両方で実サービスに接続せず、同じファイルと通信を確認する。
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export function profileDrive(origin, token) {
  const api = 'https://www.googleapis.com';
  const files = new Map();
  const content = new Map();
  const sessions = new Map();
  const reads = [];
  const mock = { expireNextRead: false, content, reads, drive };
  async function drive(route, { pathname, searchParams }) {
    const req = route.request();
    const method = req.method();
    const headers = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Expose-Headers': 'Location' };
    if (method === 'OPTIONS')
      return route.fulfill({
        status: 204,
        headers: {
          ...headers,
          'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, OPTIONS',
          'Access-Control-Allow-Headers': req.headers()['access-control-request-headers'] ?? '*',
        },
      });
    assert.equal(req.headers().authorization, 'Bearer ' + token);
    const json = (data) => route.fulfill({ headers, json: data });
    const create = () => ({
      ...req.postDataJSON(),
      id: 'item-' + (files.size + 1),
      ownedByMe: true,
      shared: false,
      trashed: false,
    });
    if (mock.expireNextRead && method === 'GET') {
      mock.expireNextRead = false;
      return route.fulfill({ status: 401, headers, json: { error: { code: 401 } } });
    }
    if (pathname === '/drive/v3/files') {
      if (method === 'POST') {
        const item = create();
        assert.equal(item.name, 'TrueFav-Profiles');
        assert.equal(files.size, 0);
        files.set(item.id, item);
        return json(item);
      }
      assert.equal(method, 'GET');
      const q = searchParams.get('q');
      const parent = /^'([\w-]+)' in parents/.exec(q)[1];
      const name = /name = '([^']+)'/.exec(q)?.[1];
      if (parent === 'root') assert.equal(name, 'TrueFav-Profiles');
      return json({
        files: [...files.values()].filter((f) => f.parents[0] === parent && (!name || f.name === name)),
      });
    }
    const id = pathname.split('/').at(-1);
    if (method === 'GET' && pathname === '/drive/v3/files/' + id) {
      assert.equal(searchParams.get('alt'), 'media');
      const { name } = files.get(id);
      reads.push(name);
      return route.fulfill({ headers, contentType: 'application/octet-stream', body: content.get(name) });
    }
    assert.match(pathname, /^\/upload\/drive\/v3\/files(?:\/item-\d+)?$/);
    assert.equal(searchParams.get('uploadType'), 'resumable');
    if (method === 'POST' || method === 'PATCH') {
      const item = method === 'POST' ? create() : files.get(id);
      assert.deepEqual(item.parents, ['item-1']);
      sessions.set(item.id, item);
      const Location = api + pathname + '?uploadType=resumable&upload_id=' + item.id;
      return route.fulfill({ status: 200, headers: { ...headers, Location } });
    }
    assert.equal(method, 'PUT');
    const item = sessions.get(searchParams.get('upload_id'));
    sessions.delete(item.id);
    const body = req.postDataBuffer();
    item.size = String(body.length);
    files.set(item.id, item);
    content.set(item.name, body.toString('utf8'));
    return json(item);
  }

  return mock;
}

export function profileDropbox(origin, token, hooks = {}) {
  const files = new Map();
  const events = [];
  const dropbox = 'https://api.dropboxapi.com';
  const content = 'https://content.dropboxapi.com';
  const folder = '/TrueFav-Profiles';
  let revision = 0;
  function put(path, body = '') {
    const metadata = {
      id: files.get(path)?.metadata.id ?? 'id:' + randomUUID(),
      '.tag': path === folder ? 'folder' : 'file',
      name: path.split('/').at(-1),
      path_lower: path.toLowerCase(),
      rev: (++revision).toString(16),
      size: Buffer.byteLength(body),
    };
    files.set(path, { metadata, body });
    return metadata;
  }

  put(folder);
  async function respond(device, route) {
    const request = route.request();
    const url = new URL(request.url());
    assert.ok([dropbox, content].includes(url.origin), 'Unexpected request to ' + url.origin);
    const headers = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'POST',
      'Access-Control-Allow-Headers': 'authorization, content-type, dropbox-api-arg',
      'Access-Control-Expose-Headers': 'Dropbox-API-Result',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    assert.equal(request.method(), 'POST');
    assert.equal(request.headers().authorization, 'Bearer ' + token);
    const json = (data, status = 200) => route.fulfill({ json: data, status, headers });
    const api = url.pathname;
    if (url.origin === dropbox) {
      const { path } = request.postDataJSON();
      assert.ok(path === folder || path.startsWith(folder + '/'));
      if (api === '/2/files/get_metadata') {
        return files.has(path)
          ? json(files.get(path).metadata)
          : json({ error: { '.tag': 'path', path: { '.tag': 'not_found' } } }, 409);
      }
      assert.equal(api, '/2/files/list_folder');
      assert.equal(path, folder);
      return json({ entries: [...files.values()].slice(1).map((row) => row.metadata), has_more: false });
    }
    const arg = JSON.parse(request.headers()['dropbox-api-arg']);
    if (api === '/2/files/download') {
      const file = [...files.values()].find((item) => item.metadata.id === arg.path);
      assert.ok(file);
      const { metadata, body } = file;
      events.push({ device, action: 'read', name: metadata.name });
      hooks.beforeRead?.(metadata);
      return route.fulfill({ body, headers: { ...headers, 'Dropbox-API-Result': JSON.stringify(metadata) } });
    }
    assert.equal(api, '/2/files/upload');
    assert.ok(arg.path.startsWith(folder + '/'));
    if (await hooks.block?.(device, arg.path)) return route.abort('internetdisconnected').catch(() => {});
    const old = files.get(arg.path);
    assert.deepEqual(arg.mode, old ? { '.tag': 'update', update: old.metadata.rev } : 'add');
    const text = request.postDataBuffer().toString('utf8');
    hooks.beforeWrite?.(arg.path, text);
    const metadata = put(arg.path, text);
    events.push({ device, action: 'write', name: metadata.name });
    return json(metadata);
  }

  return { put, events, respond, files };
}
