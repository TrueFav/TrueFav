import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

type MockItem = {
  '.tag': 'file' | 'folder';
  id: string;
  path_lower: string;
  name: string;
  rev: string;
  content_hash?: string;
  sharing_info?: object;
};

// メモリー内の架空のアプリフォルダーだけで OAuth から受信箱まで試す。
export function dropboxFixture(pageSize = 1000) {
  const files = new Map<string, { metadata: MockItem; data: string }>();
  let serial = 0;
  function create(path: string, tag: 'folder' | 'file', data = '') {
    const content = createHash('sha256');
    const bytes = Buffer.from(data);
    for (let offset = 0; offset < bytes.length; offset += 4194304)
      content.update(
        createHash('sha256')
          .update(bytes.subarray(offset, offset + 4194304))
          .digest(),
      );
    const metadata: MockItem = {
      '.tag': tag,
      path_lower: path,
      name: path.split('/').at(-1)!,
      id: files.get(path)?.metadata.id ?? 'id:' + crypto.randomUUID(),
      rev: (++serial).toString(16).padStart(10, '0'),
      ...(tag === 'file' && { content_hash: content.digest('hex') }),
    };
    files.set(path, { metadata, data });
    return metadata;
  }

  async function handle(req: Request) {
    const url = new URL(req.url);
    assert.equal(req.method, 'POST');
    if (req.url === 'https://api.dropboxapi.com/oauth2/token') {
      const args = new URLSearchParams(await req.text());
      assert.ok(args.get('client_id'));
      const token = { token_type: 'bearer', access_token: 'cloud-access' };
      if (args.get('grant_type') === 'authorization_code') {
        assert.ok(args.get('code_verifier') && args.get('code') && args.get('redirect_uri'));
        return Response.json({
          ...token,
          refresh_token: 'cloud-refresh',
          scope: 'files.content.read files.content.write files.metadata.read',
        });
      }
      assert.equal(args.get('grant_type'), 'refresh_token');
      assert.equal(args.get('refresh_token'), 'cloud-refresh');
      return Response.json(token);
    }
    assert.equal(req.headers.get('Authorization'), 'Bearer cloud-access');
    if (url.origin === 'https://content.dropboxapi.com') {
      const arg = JSON.parse(req.headers.get('Dropbox-API-Arg')!);
      if (url.pathname === '/2/files/upload') {
        assert.equal(req.headers.get('Content-Type'), 'application/octet-stream');
        assert.equal(arg.strict_conflict, true);
        const old = files.get(arg.path);
        assert.deepEqual(arg.mode, old ? { '.tag': 'update', update: old.metadata.rev } : 'add');
        assert.ok(files.has(arg.path.slice(0, arg.path.lastIndexOf('/'))));
        return Response.json(create(arg.path, 'file', await req.text()));
      }
      assert.equal(url.pathname, '/2/files/download');
      const item = [...files.values()].find((f) => f.metadata.id === arg.path)!;
      return new Response(item.data, { headers: { 'Dropbox-API-Result': JSON.stringify(item.metadata) } });
    }
    assert.equal(url.origin, 'https://api.dropboxapi.com');
    const arg = JSON.parse(await req.text());
    switch (url.pathname) {
      case '/2/files/get_metadata': {
        const file = files.get(arg.path);
        return file
          ? Response.json(file.metadata)
          : Response.json({ error: { '.tag': 'path', path: { '.tag': 'not_found' } } }, { status: 409 });
      }
      case '/2/files/create_folder_v2':
        assert.equal(files.has(arg.path), false);
        return Response.json({ metadata: create(arg.path, 'folder') });
      case '/2/files/list_folder':
      case '/2/files/list_folder/continue': {
        const [path, start] = arg.cursor ? JSON.parse(arg.cursor) : [arg.path, 0];
        const list = [...files.values()]
          .map((f) => f.metadata)
          .filter((f) => f.path_lower.startsWith(path + '/'));
        const end = start + pageSize;
        return Response.json({
          entries: list.slice(start, end),
          has_more: end < list.length,
          cursor: JSON.stringify([path, end]),
        });
      }
      case '/2/files/delete_v2': {
        const item = [...files.values()].find((f) => f.metadata.id === arg.path)!;
        assert.equal(item.metadata['.tag'], 'file');
        assert.equal(item.metadata.rev, arg.parent_rev);
        files.delete(item.metadata.path_lower);
        return Response.json({ metadata: item.metadata });
      }
      default:
        assert.fail('Unexpected mock endpoint');
    }
  }
  return { handle, files };
}
