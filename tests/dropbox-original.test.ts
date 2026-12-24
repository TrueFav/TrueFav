import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { type CloudCredentials, CloudUnauthorized } from '../src/lib/cloud-auth';
import { canReadOriginal, canUploadOriginal, readOriginal, uploadOriginal } from '../src/lib/cloud-original';
import { dropboxReference, dropboxReferenceId, fileLink } from '../src/lib/file-links';
import { FILE_INPUT_LIMIT } from '../src/lib/local-file-formats';

const account: CloudCredentials = {
  provider: 'dropbox',
  clientId: 'test',
  address: 'demo@example.invalid',
  token: 'test-only',
};
const signal = new AbortController().signal;
const root = '/TrueFav Originals';
const folder = { '.tag': 'folder', name: root.slice(1), id: 'id:folder', path_lower: root.toLowerCase() };
const name = '資料 📎.txt';
const url = 'https://files.truefav.invalid/dropbox/Original_12-A';
const id = 'id:Original_12-A';

// Dropbox の 4 MiB 単位の照合値を、アプリとは別の実装で用意する。
function sample(bytes = new Uint8Array([65, 66, 67])) {
  const file = new File([bytes], name, { type: 'text/plain' });
  const sha = createHash('sha256').update(bytes).digest('hex');
  const hash = createHash('sha256');
  for (let i = 0; i < bytes.length; i += 4194304)
    hash.update(
      createHash('sha256')
        .update(bytes.subarray(i, i + 4194304))
        .digest(),
    );
  const path = root + '/' + sha + '_' + name;
  const item = {
    '.tag': 'file',
    id,
    name: sha + '_' + name,
    path_lower: path.toLowerCase(),
    size: file.size,
    rev: '01abc',
    content_hash: hash.digest('hex'),
  };
  return { file, sha, item, path };
}
const { file, sha, item, path } = sample();

function missing() {
  return Response.json({ error: { '.tag': 'path', path: { '.tag': 'not_found' } } }, { status: 409 });
}

function download(data: Blob, result: object) {
  const encoded = JSON.stringify(result).replace(
    /[^ -~]/g,
    (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
  );
  return new Response(data, { headers: { 'Dropbox-API-Result': encoded } });
}

function mock(t: TestContext) {
  const replies: (Response | Error)[] = [];
  const calls: { route: string; args: Record<string, unknown>; options: RequestInit }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    const headers = new Headers(options.headers);
    const route = new URL(url).pathname.split('/').at(-1)!;
    const args = headers.get('Dropbox-API-Arg') ?? String(options.body);
    calls.push({ route, args: JSON.parse(args), options });
    assert.match(
      url,
      /^https:\/\/(?:api\.dropboxapi\.com\/2\/files\/(?:get_metadata|create_folder_v2)|content\.dropboxapi\.com\/2\/files\/(?:upload|download))$/,
    );
    const response = replies.shift();
    if (response instanceof Error) throw response;
    assert.ok(response, 'unexpected request: ' + route);
    return response;
  });
  t.after(() => {
    assert.equal(replies.length, 0);
    for (const { route, options, args } of calls) {
      const headers = new Headers(options.headers);
      assert.equal(options.method, 'POST');
      assert.equal(options.redirect, 'error');
      assert.equal(options.cache, 'no-store');
      assert.equal(options.credentials, 'omit');
      assert.equal(options.referrerPolicy, 'no-referrer');
      assert.equal(headers.get('Authorization'), 'Bearer test-only');
      if (route === 'get_metadata') assert.equal(args.include_has_explicit_shared_members, true);
      if (route === 'upload') {
        assert.equal(headers.get('Content-Type'), 'application/octet-stream');
        assert.match(headers.get('Dropbox-API-Arg')!, /^[ -~]+$/);
        assert.equal(args.mode, 'add');
        assert.equal(args.autorename, false);
        assert.equal(args.strict_conflict, true);
      }
    }
  });
  return { calls, replies };
}

test('Dropboxの原本参照はIDのみ。共有URLや任意のパスはダウンロード対象にしない', async (t) => {
  const { calls } = mock(t);
  assert.equal(canUploadOriginal('dropbox'), true);
  assert.equal(dropboxReference(id), url);
  assert.equal(dropboxReferenceId(url), id);
  assert.equal(canReadOriginal('dropbox', url), true);
  assert.equal(canReadOriginal('googledrive', url), false);
  assert.equal(fileLink(url)?.provider, 'dropbox');
  for (const invalid of [
    url + '?dl=1',
    url + '#extra',
    url + '/../other',
    url + '%2Fother',
    'https://www.dropbox.com/scl/fi/demo/a.pdf',
    'https://files.truefav.invalid/dropbox/',
  ]) {
    assert.equal(canReadOriginal('dropbox', invalid), false);
    await assert.rejects(readOriginal(account, invalid, signal));
  }
  await assert.rejects(
    uploadOriginal(
      account,
      new File(['{"app":"TrueFav","version":1,"format":"library"}'], 'backup.txt'),
      sha,
      signal,
    ),
  );
  await assert.rejects(uploadOriginal(account, new File(['x'], '../file.txt'), sha, signal));
  await assert.rejects(
    uploadOriginal(account, new File(['x'], 'a'.repeat(187) + '.txt'), sha, signal),
    /190/,
  );
  await assert.rejects(uploadOriginal(account, file, 'untrusted', signal));
  await assert.rejects(uploadOriginal(account, file, sha, AbortSignal.abort()));
  assert.equal(calls.length, 0);
});

test('Dropboxの保存先が不明なときや、キャンセル後は作成しない', async (t) => {
  const { calls, replies } = mock(t);
  for (const failure of [
    Response.json(null),
    Response.json({}),
    Response.json({ error: { '.tag': 'path', path: { '.tag': 'restricted_content' } } }, { status: 409 }),
    new Response(null, { status: 403 }),
  ]) {
    replies.push(failure);
    await assert.rejects(uploadOriginal(account, file, sha, signal));
  }
  replies.push(Response.json(folder), Response.json(null));
  await assert.rejects(uploadOriginal(account, file, sha, signal));
  const controller = new AbortController();
  const pending = uploadOriginal(account, file, sha, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(calls.length, 6);
  assert(calls.every((c) => c.route === 'get_metadata'));
});

test('Dropboxの非共有フォルダーに新規保存し、同名・同一内容は転送せず、IDで原本を取り出す', async (t) => {
  const { calls, replies } = mock(t);
  for (const data of [sample(), sample(new Uint8Array(0)), sample(new Uint8Array(4194307).fill(77))]) {
    const { file, sha, path, item } = data;
    const begin = calls.length;
    replies.push(
      missing(),
      Response.json({ metadata: folder }),
      Response.json(folder),
      missing(),
      Response.json(item),
      Response.json(item),
    );
    assert.equal(await uploadOriginal(account, file, sha, signal), url);
    assert.deepEqual(
      calls.slice(begin).map((c) => c.route),
      ['get_metadata', 'create_folder_v2', 'get_metadata', 'get_metadata', 'upload', 'get_metadata'],
    );
    assert.deepEqual(calls[begin + 1].args, { path: root, autorename: false });
    assert.deepEqual(calls[begin + 4].args, {
      path,
      mode: 'add',
      autorename: false,
      strict_conflict: true,
      mute: true,
      content_hash: item.content_hash,
    });
    assert.equal(calls[begin + 4].options.body, file);
    replies.push(Response.json(folder), Response.json(item));
    assert.equal(await uploadOriginal(account, file, sha, signal), url);
    assert.equal(calls.slice(begin).filter((c) => c.route === 'upload').length, 1);
    replies.push(Response.json(item), Response.json(folder), download(file, item));
    const read = await readOriginal(account, url, signal);
    assert.equal(read.name, name);
    assert.deepEqual(await read.arrayBuffer(), await file.arrayBuffer());
    assert.deepEqual(calls.at(-1)?.args, { path: id });
  }
});

test('共有済み・移動済みの保存先は原本を送受信する前に拒否する', async (t) => {
  const { calls, replies } = mock(t);
  for (const bad of [
    { shared_folder_id: 'shared' },
    { sharing_info: {} },
    { parent_shared_folder_id: 'other' },
    { path_lower: '/remotestorage' },
    { id: 'malformed' },
    { symlink_info: {} },
  ]) {
    replies.push(
      Response.json({ ...folder, ...bad }),
      Response.json(item),
      Response.json({ ...folder, ...bad }),
    );
    await assert.rejects(uploadOriginal(account, file, sha, signal));
    await assert.rejects(readOriginal(account, url, signal));
  }
  for (const bad of [
    { '.tag': 'folder' },
    { sharing_info: {} },
    { has_explicit_shared_members: true },
    { parent_shared_folder_id: 'other' },
    { size: FILE_INPUT_LIMIT + 1 },
    { path_lower: '/remotestorage/truefav/sync.json' },
    { name: '../hidden' },
    { id: 'wrong' },
    { is_downloadable: false },
  ]) {
    const invalid = { ...item, ...bad };
    replies.push(Response.json(folder), Response.json(invalid), Response.json(invalid));
    await assert.rejects(uploadOriginal(account, file, sha, signal));
    await assert.rejects(readOriginal(account, url, signal));
  }
  assert(calls.every((c) => c.route === 'get_metadata'));
});

test('Dropboxの競合・応答中断では内容照合だけを行い、上書きや自動再送をしない', async (t) => {
  const { calls, replies } = mock(t);
  for (const interrupted of [new Response(null, { status: 409 }), new TypeError('offline')]) {
    replies.push(Response.json(folder), missing(), interrupted, Response.json(item));
    assert.equal(await uploadOriginal(account, file, sha, signal), url);
  }
  replies.push(
    Response.json(folder),
    missing(),
    new Response(null, { status: 409 }),
    Response.json({ ...item, content_hash: '0'.repeat(64) }),
  );
  await assert.rejects(uploadOriginal(account, file, sha, signal));
  replies.push(
    Response.json(folder),
    missing(),
    Response.json(item),
    Response.json({ ...item, id: 'id:substitute' }),
  );
  await assert.rejects(uploadOriginal(account, file, sha, signal));
  assert.equal(calls.filter((c) => c.route === 'upload').length, 4);
  assert(calls.filter((c) => c.route === 'upload').every((c) => c.args.path === path));
});

test('Dropboxの失効・容量不足は再転送せず、エラーにトークンや原文を含めない', async (t) => {
  const { calls, replies } = mock(t);
  replies.push(Response.json(folder), missing(), new Response(null, { status: 401 }));
  await assert.rejects(uploadOriginal(account, file, sha, signal), CloudUnauthorized);
  replies.push(Response.json(folder), missing(), new Response('secret', { status: 507 }));
  await assert.rejects(
    uploadOriginal(account, file, sha, signal),
    (error: Error) => !/secret|test-only/.test(error.message),
  );
  assert.equal(calls.length, 6);
});

test('Dropboxからの読み取り中に差し替わった原本・破損・過大応答は返さない', async (t) => {
  const { replies } = mock(t);
  for (const response of [
    download(file, { ...item, id: 'id:other' }),
    download(file, { ...item, rev: 'deadcafe' }),
    download(file, { ...item, sharing_info: {} }),
    download(new Blob(['xyz']), item),
    download(new Blob(['abcd']), item),
    download(new Blob(['a']), item),
  ]) {
    replies.push(Response.json(item), Response.json(folder), response);
    await assert.rejects(readOriginal(account, url, signal));
  }
});
