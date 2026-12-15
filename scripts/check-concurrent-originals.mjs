// node scripts/check-concurrent-originals.mjs （Node.js 22.18 以上）
// 実装の保存処理を端末ごとに別の Worker で実行する。Drive はメモリー上だけで模擬する。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { registerHooks } from 'node:module';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

const sample = 'Sample field notes';
const folderType = 'application/vnd.google-apps.folder';
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function saveOnDevice({ name, text }) {
  // Worker の中だけで相対 import の拡張子を補い、Node 単体でソースを実行する。
  registerHooks({
    resolve(specifier, context, next) {
      return next(/^\.\/[\w-]+$/.test(specifier) ? specifier + '.ts' : specifier, context);
    },
  });
  const { savePrivateFile } = await import('../src/lib/cloud-original-upload.ts');
  const file = new File([text], name, { type: 'text/plain' });
  const request = async (path, { method = 'GET', body } = {}) => {
    parentPort.postMessage({ path, method, body });
    const [{ data, headers }] = await once(parentPort, 'message');
    return Response.json(data, { headers });
  };

  const signal = new AbortController().signal;
  const id = await savePrivateFile(request, file, digest(text), signal).catch(() => null);
  parentPort.postMessage({ id });
}

function startDevice(drive, name, text) {
  const worker = new Worker(import.meta.filename, {
    workerData: { name, text },
    // Node 24 の Web Locks は Worker 間でも共有される。各端末内の待ち行列だけを使う。
    execArgv: ['--no-experimental-global-navigator'],
  });
  let timer;
  return new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(name + ' の保存がタイムアウトしました')), 10000);
    worker.once('error', reject);
    worker.once('exit', () => reject(new Error(name + ' が応答せずに終了しました')));
    worker.on('message', (message) => {
      if ('id' in message) return resolve(message.id);
      drive
        .request(message)
        .then((reply) => worker.postMessage(reply))
        .catch(reject);
    });
  }).finally(() => {
    clearTimeout(timer);
    return worker.terminate();
  });
}

function simulatedDrive({ empty, existing, delayListing }) {
  const items = new Map();
  const sessions = new Map();
  const privateItem = { ownedByMe: true, shared: false, trashed: false };
  let issued = 0;
  let uploads = 0;
  // 原本の保存は同期の接続後に使える。接続時に用意した2つは原本フォルダー数に含めない。
  const syncFolders = new Map();
  for (const [name, parent] of [
    ['remotestorage', 'root'],
    ['truefav', 'remotestorage'],
  ]) {
    syncFolders.set(name, {
      ...privateItem,
      id: name,
      name,
      mimeType: folderType,
      parents: [parent],
      appProperties: {},
    });
  }
  if (!empty)
    items.set('folder', {
      ...privateItem,
      id: 'folder',
      name: 'TrueFav Originals',
      mimeType: folderType,
      parents: ['root'],
      appProperties: { truefavRole: 'originals' },
    });
  if (existing)
    items.set('original', {
      ...privateItem,
      id: 'original',
      name: 'existing.txt',
      mimeType: 'text/plain',
      parents: ['folder'],
      appProperties: { truefavSha256: digest(sample) },
      size: String(Buffer.byteLength(sample)),
      sha256Checksum: digest(sample),
    });

  // 両端末が最初の検索を終えるまで結果を返さない。
  const gate = Promise.withResolvers();
  let searches = 0;
  const notYetVisible = new Set();
  async function list(query) {
    const folder = query.includes('truefavRole');
    const name = /name = '([^']+)'/.exec(query)?.[1];
    const files = [];
    for (const item of [...syncFolders.values(), ...items.values()]) {
      if (!query.includes("'" + item.parents[0] + "' in parents")) continue;
      if (name ? item.name !== name : !item.sha256Checksum || !query.includes(item.sha256Checksum)) continue;
      if (folder && item.appProperties.truefavRole !== 'originals') continue;
      if (notYetVisible.delete(item.id)) continue;
      files.push({ id: item.id });
    }
    if ((empty ? folder : query.includes('truefavSha256')) && searches < 2) {
      if (++searches === 2) gate.resolve();
      await gate.promise;
    }
    return { data: { files } };
  }

  async function request({ path, method, body }) {
    const { pathname, searchParams } = new URL(path, 'https://www.googleapis.com');
    if (method === 'GET') {
      if (pathname === '/drive/v3/files') return list(searchParams.get('q'));
      if (pathname === '/drive/v3/files/generateIds') return { data: { ids: ['new-' + ++issued] } };
      const id = pathname.split('/').at(-1);
      const item = items.get(id) ?? syncFolders.get(id);
      assert.ok(item, '取得対象の ID が見つかりません');
      return { data: structuredClone(item) };
    }
    if (method === 'PATCH') {
      const id = pathname.split('/').at(-1);
      const parent = items.get(id) ?? syncFolders.get(id);
      assert.equal(parent?.mimeType, folderType);
      assert.ok(['truefav', 'TrueFav Originals'].includes(parent.name));
      const change = JSON.parse(body);
      assert.deepEqual(Object.keys(change), ['appProperties']);
      for (const [key, value] of Object.entries(change.appProperties)) {
        assert.notEqual(key, 'truefavRole');
        if (value === null) delete parent.appProperties[key];
        else parent.appProperties[key] = value;
      }
      return { data: structuredClone(parent) };
    }
    if (method === 'POST' && pathname === '/drive/v3/files') {
      const folder = JSON.parse(body);
      assert.equal(folder.mimeType, folderType);
      items.set(folder.id, { ...folder, ...privateItem });
      if (delayListing) notYetVisible.add(folder.id);
      return { data: { id: folder.id } };
    }
    assert.equal(pathname, '/upload/drive/v3/files');
    if (method === 'POST') {
      const item = JSON.parse(body);
      sessions.set(item.id, item);
      const location = 'https://www.googleapis.com' + pathname + '?uploadType=resumable&upload_id=' + item.id;
      return { data: {}, headers: { Location: location } };
    }
    assert.equal(method, 'PUT');
    const item = sessions.get(searchParams.get('upload_id'));
    assert.ok(item);
    const sha256Checksum = digest(new Uint8Array(await body.arrayBuffer()));
    assert.equal(sha256Checksum, item.appProperties.truefavSha256);
    uploads++;
    items.set(item.id, { ...item, ...privateItem, size: String(body.size), sha256Checksum });
    if (delayListing) notYetVisible.add(item.id);
    return { data: { id: item.id } };
  }

  function counts() {
    const folders = [...items.values()].filter((item) => item.mimeType === folderType).length;
    // 終了時は予約をすべて取り除き、元からあった印だけを残す。
    for (const item of [...syncFolders.values(), ...items.values()]) {
      if (item.mimeType === folderType)
        assert.deepEqual(
          item.appProperties,
          item.name === 'TrueFav Originals' ? { truefavRole: 'originals' } : {},
        );
    }
    return { folders, originals: items.size - folders, uploads };
  }
  return { request, counts };
}

async function check(label, options) {
  const drive = simulatedDrive(options);
  const [a, b] = await Promise.all([
    startDevice(drive, 'A.txt', sample),
    startDevice(drive, 'B.txt', options.different ? 'Different notes' : sample),
  ]);
  const { folders, originals, uploads } = drive.counts();
  const retry = await startDevice(drive, 'C.txt', sample);
  const expected = options.different ? 2 : 1;
  const ok =
    a &&
    b &&
    (options.different ? a !== b : a === b) &&
    retry === a &&
    folders === 1 &&
    originals === expected &&
    uploads === (options.existing ? 0 : expected) &&
    drive.counts().uploads === uploads;
  console.log(ok ? 'PASS' : 'FAIL', label, { a, b, folders, originals, uploads, retry });
  if (!ok) process.exitCode = 1;
}

if (isMainThread) {
  await check('同じ内容・原本あり', { existing: true });
  await check('同じ内容・フォルダーのみ', {});
  await check('同じ内容・原本フォルダーなし', { empty: true });
  await check('同じ内容・フォルダーと原本の一覧反映が遅れる', { empty: true, delayListing: true });
  await check('異なる内容・フォルダーのみ', { different: true });
} else {
  await saveOnDevice(workerData);
}
