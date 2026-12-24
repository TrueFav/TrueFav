// Web版とモバイル版で、同じDrive APIの原本保存・読み取りだけを許可する。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const api = 'https://www.googleapis.com';
const folderType = 'application/vnd.google-apps.folder';
export const privateItem = { trashed: false, ownedByMe: true, shared: false };

export function driveOriginals(text) {
  const files = new Map();
  // 接続時に見つかった同期用フォルダーは、原本用の採番に含めない。
  function syncFolder(name, parent) {
    const id = 'sync-' + name;
    assert.ok(!files.has(id));
    const item = { ...privateItem, id, name, parents: [parent], mimeType: folderType, appProperties: {} };
    files.set(id, item);
    return item;
  }
  syncFolder('remotestorage', 'root');
  syncFolder('truefav', 'sync-remotestorage');

  const sha = createHash('sha256').update(text).digest('hex');
  const size = Buffer.byteLength(text);
  let ids = 0;
  const stats = { uploads: 0, downloads: 0, originalCalls: 0 };
  async function serve(route, headers) {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    function json(value, extra = {}) {
      return route.fulfill({ headers: { ...headers, ...extra }, json: value });
    }
    if (path === '/drive/v3/files/generateIds' && method === 'GET') {
      stats.originalCalls++;
      return json({ ids: ['item' + ++ids] });
    }
    if (path === '/drive/v3/files' && method === 'GET') {
      const query = url.searchParams.get('q');
      const parent = /^trashed = false and '([\w-]+)' in parents/.exec(query)?.[1];
      const title = /name = '([^']+)'/.exec(query)?.[1];
      const mimeType = /mimeType = '([^']+)'/.exec(query)?.[1];
      const property = /key='(\w+)' and value='([^']+)'/.exec(query);
      assert.ok(parent && (title || property));
      if (property || title === 'TrueFav Originals') stats.originalCalls++;
      const matches = [...files.values()].filter(
        (item) =>
          !item.trashed &&
          item.parents.includes(parent) &&
          (!title || title === item.name) &&
          (!mimeType || item.mimeType === mimeType) &&
          (!property || item.appProperties?.[property[1]] === property[2]),
      );
      return json({ files: matches.map(({ id }) => ({ id })) });
    }
    if (method === 'POST' && ['/drive/v3/files', '/upload/drive/v3/files'].includes(path)) {
      stats.originalCalls++;
      assert.equal(url.searchParams.get('ignoreDefaultVisibility'), 'true');
      const item = request.postDataJSON();
      files.set(item.id, { ...item, ...privateItem });
      if (item.id === 'item1') {
        assert.equal(item.name, 'TrueFav Originals');
        assert.deepEqual(item.parents, ['root']);
        return json({ id: item.id });
      }
      assert.equal(item.id, 'item2');
      assert.deepEqual(item.parents, ['item1']);
      assert.equal(item.appProperties.truefavSha256, sha);
      return json({}, { Location: api + path + '?uploadType=resumable&upload_id=fixture' });
    }
    if (method === 'PUT' && path === '/upload/drive/v3/files') {
      stats.originalCalls++;
      assert.equal(url.searchParams.get('upload_id'), 'fixture');
      assert.equal(request.postDataBuffer().toString(), text);
      stats.uploads++;
      Object.assign(files.get('item2'), {
        size: String(size),
        sha256Checksum: sha,
        isAppAuthorized: true,
        capabilities: { canDownload: true },
      });
      return json({ id: 'item2' });
    }
    if ((method === 'GET' || method === 'PATCH') && path.startsWith('/drive/v3/files/')) {
      const item = files.get(path.split('/').at(-1));
      assert.ok(item);
      if (!item.id.startsWith('sync-')) stats.originalCalls++;
      if (method === 'PATCH') {
        assert.equal(item.mimeType, folderType);
        const patch = request.postDataJSON();
        assert.deepEqual(Object.keys(patch), ['appProperties']);
        for (const [key, value] of Object.entries(patch.appProperties)) {
          if (value === null) delete item.appProperties[key];
          else {
            assert.equal(typeof value, 'string');
            item.appProperties[key] = value;
          }
        }
      }
      if (url.searchParams.get('alt') === 'media') {
        assert.equal(item.id, 'item2');
        stats.downloads++;
        return route.fulfill({ headers, body: text });
      }
      return json(item);
    }
    throw new Error('Unexpected request ' + method + ' ' + path);
  }

  return { serve, stats, files, syncFolder };
}
