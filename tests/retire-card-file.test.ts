import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Remote } from 'remotestoragejs/release/types/remote';
import { retireCardFile } from '../src/lib/retire-card-file';

const driveStamp = { file: 'file-1', revision: 'etag_2' };
const dropboxStamp = { revision: 'abcdef123456' };
const driveResult = { id: driveStamp.file, title: '123.json', labels: { trashed: true } };
const path = '/remotestorage/truefav/posts/123.json';
const dropboxResult = { '.tag': 'file', path_lower: path, rev: dropboxStamp.revision };
const alive = () => {};

function backend(status: number, data: unknown) {
  const requests: unknown[] = [];
  const remote = {
    connected: true,
    _fileIdCache: { get: () => 'another-file' },
    _revCache: { get: () => 'another-revision' },
    async _request(...args: unknown[]) {
      requests.push(args);
      return { status, responseText: typeof data === 'string' ? data : JSON.stringify(data) };
    },
  } as unknown as Remote;
  return { remote, requests };
}

test('Drive は一覧で確認した ID と版を指定して旧ファイルだけをゴミ箱に移す', async () => {
  const { remote, requests } = backend(200, driveResult);
  assert.equal(await retireCardFile(remote, true, '123', driveStamp, alive), 'done');
  assert.deepEqual(requests, [
    [
      'PATCH',
      'https://www.googleapis.com/drive/v2/files/file-1?fields=id,title,labels(trashed)',
      {
        headers: { 'Content-Type': 'application/json', 'If-Match': '"etag_2"' },
        body: '{"labels":{"trashed":true}}',
      },
    ],
  ]);
});

test('Dropbox は確認済みの版を引用符なしの parent_rev として指定する', async () => {
  const { remote, requests } = backend(200, { metadata: dropboxResult });
  assert.equal(await retireCardFile(remote, false, '123', dropboxStamp, alive), 'done');
  assert.deepEqual(requests, [
    [
      'POST',
      'https://api.dropboxapi.com/2/files/delete_v2',
      { headers: {}, body: { path, parent_rev: dropboxStamp.revision } },
    ],
  ]);
});

test('ファイルが変わった場合も消えていた場合も無条件の削除を試さない', async () => {
  for (const status of [404, 412]) {
    const { remote, requests } = backend(status, '');
    assert.equal(await retireCardFile(remote, true, '123', driveStamp, alive), 'changed');
    assert.equal(requests.length, 1);
  }
  for (const [tag, reason] of [
    ['path_lookup', 'not_found'],
    ['path_write', 'conflict'],
  ]) {
    const { remote, requests } = backend(409, { error: { '.tag': tag, [tag]: { '.tag': reason } } });
    assert.equal(await retireCardFile(remote, false, '123', dropboxStamp, alive), 'changed');
    assert.equal(requests.length, 1);
  }
});

test('退避対象が個別カードでなければ要求しない。版やファイルIDも検証する', async () => {
  const { remote, requests } = backend(200, driveResult);
  for (const id of ['pack-v1-01', '1.json', '../123', '123/../456', 'web-a', '', '123\n']) {
    await assert.rejects(retireCardFile(remote, true, id, driveStamp, alive));
    await assert.rejects(retireCardFile(remote, false, id, dropboxStamp, alive));
  }
  for (const revision of ['', '*', '"tag"', 'a\r\nb', 'a, b']) {
    await assert.rejects(retireCardFile(remote, true, '123', { ...driveStamp, revision }, alive));
    await assert.rejects(retireCardFile(remote, false, '123', { revision }, alive));
  }
  for (const file of ['', 'root', '../x', 'folder?x', undefined])
    await assert.rejects(retireCardFile(remote, true, '123', { ...driveStamp, file }, alive));
  await assert.rejects(retireCardFile(remote, false, '123', driveStamp, alive));
  assert.equal(requests.length, 0);
});

test('権限と書き込み制限のエラー、壊れた応答、異なるファイルの結果は成功としない', async () => {
  for (const item of [
    { ...driveResult, id: 'changed' },
    { ...driveResult, title: '999.json' },
    { ...driveResult, labels: { trashed: false } },
  ])
    await assert.rejects(retireCardFile(backend(200, item).remote, true, '123', driveStamp, alive));
  for (const metadata of [
    { ...dropboxResult, '.tag': 'folder' },
    { ...dropboxResult, rev: 'stale' },
    { ...dropboxResult, path_lower: '/elsewhere' },
  ])
    await assert.rejects(
      retireCardFile(backend(200, { metadata }).remote, false, '123', dropboxStamp, alive),
    );
  for (const status of [200, 403, 409, 429, 503]) {
    const { remote } = backend(
      status,
      status === 200 ? 'bad json' : { error: { '.tag': 'too_many_write_operations' } },
    );
    await assert.rejects(retireCardFile(remote, true, '123', driveStamp, alive));
    await assert.rejects(retireCardFile(remote, false, '123', dropboxStamp, alive));
  }
});

test('接続解除後は新しい要求を出さず、転送中に接続が変われば成功を返さない', async () => {
  const { remote, requests } = backend(200, driveResult);
  let active = false;
  const check = () => {
    if (!active) throw new Error('Stopped');
    active = false;
  };
  await assert.rejects(retireCardFile(remote, true, '123', driveStamp, check), /Stopped/);
  assert.equal(requests.length, 0);
  active = true;
  await assert.rejects(retireCardFile(remote, true, '123', driveStamp, check), /Stopped/);
  assert.equal(requests.length, 1);
});
