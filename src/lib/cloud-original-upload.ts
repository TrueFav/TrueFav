import {
  createDriveItemOnce,
  findDriveChild,
  findDriveId as findId,
  isDriveId as validId,
  driveFolderType as folderType,
} from './drive-creation';

// 原本は新規作成と読み取りだけ。端末間の予約に限り、非共有フォルダーのアプリ属性を使う。
export type DriveRequest = (path: string, options?: RequestInit) => Promise<Response>;

const files = '/drive/v3/files';
const upload = '/upload/drive/v3/files';
const folderName = 'TrueFav Originals';

const fields = 'id,name,mimeType,parents,ownedByMe,shared,trashed,appProperties,size,sha256Checksum';

// Google が新規作成用に発行したセッションに限り、本文を送る。
function uploadSession(response: Response) {
  const location = new URL(response.headers.get('Location') ?? '');
  const ids = location.searchParams.getAll('upload_id');
  if (
    location.origin !== 'https://www.googleapis.com' ||
    location.username ||
    location.password ||
    location.pathname !== upload ||
    location.hash ||
    location.searchParams.get('uploadType') !== 'resumable' ||
    ids.length !== 1 ||
    !ids[0]
  )
    throw new Error();
  return upload + location.search;
}

interface Destination {
  name: string;
  mimeType: string;
  parents: string[];
  appProperties: Record<string, string>;
}

async function create(request: DriveRequest, item: Destination, markSending: () => void, file?: File) {
  const { ids } = await (await request(files + '/generateIds?count=1&space=drive')).json();
  if (!Array.isArray(ids) || ids.length !== 1 || !validId(ids[0])) throw new Error();
  const id = ids[0];

  // 組織内に既定で公開する設定を適用しない。親フォルダーの共有状態は別途確認する。
  const path = file ? upload + '?uploadType=resumable&' : files + '?';
  const options = {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      ...(file && { 'X-Upload-Content-Type': item.mimeType, 'X-Upload-Content-Length': String(file.size) }),
    },
    body: JSON.stringify({ id, ...item }),
  };
  const start = () => request(path + 'ignoreDefaultVisibility=true&fields=id', options);
  const session = file ? uploadSession(await start()) : undefined;
  markSending();
  try {
    if (file && session) {
      await request(session, {
        method: 'PUT',
        headers: { 'Content-Type': item.mimeType },
        body: file,
      });
    } else await start();
  } catch {
    // 作成済みでも応答が途切れることがある。再送せず、事前に発行した ID で照合する。
    await privateItem(request, id);
  }
  return id;
}

async function privateItem(request: DriveRequest, id: string) {
  const info = await (await request(files + '/' + id + '?fields=' + fields)).json();
  if (info.id !== id || info.ownedByMe !== true || info.shared !== false || info.trashed !== false)
    throw new Error();
  return info;
}

async function privateFolder(request: DriveRequest, signal: AbortSignal) {
  const query =
    `'root' in parents and name = '${folderName}' and mimeType = '${folderType}' ` +
    "and appProperties has { key='truefavRole' and value='originals' }";
  const find = () => findId(request, query);
  let id = await find();
  if (!id) {
    // 最初の原本フォルダーにはまだ予約を書けない。接続時に作られた
    // TrueFav の同期フォルダーをこの一度だけ使う。マイドライブ直下の属性は変更しない。
    const base = await findDriveChild(request, 'root', 'remotestorage', true);
    const home = base && (await findDriveChild(request, base, 'truefav', true));
    if (!home) throw new Error();
    const result = await createDriveItemOnce({
      request,
      folder: { id: home, name: 'truefav' },
      target: folderName,
      find,
      signal,
      create: (markSending) =>
        create(
          request,
          {
            name: folderName,
            mimeType: folderType,
            parents: ['root'],
            appProperties: { truefavRole: 'originals' },
          },
          markSending,
        ),
    });
    id = result.id;
  }
  const info = await privateItem(request, id);
  if (
    info.name !== folderName ||
    info.mimeType !== folderType ||
    info.appProperties?.truefavRole !== 'originals'
  )
    throw new Error();
  return id;
}

async function save(request: DriveRequest, file: File, sha256: string, signal: AbortSignal) {
  const folder = await privateFolder(request, signal);
  const query = `'${folder}' in parents and appProperties has { key='truefavSha256' and value='${sha256}' }`;
  const find = () => findId(request, query);
  let id = await find();
  if (!id) {
    const item = {
      name: file.name,
      mimeType: file.type || 'application/octet-stream',
      parents: [folder],
      appProperties: { truefavSha256: sha256 },
    };
    const result = await createDriveItemOnce({
      request,
      folder: { id: folder, name: folderName, role: 'originals' },
      target: sha256,
      find,
      signal,
      create: (markSending) => create(request, item, markSending, file),
    });
    id = result.id;
  }

  // アプリ属性は Drive 上で本文が差し替わっても残る。Google が計算した現在の値も必ず照合する。
  const info = await privateItem(request, id);
  if (
    !Array.isArray(info.parents) ||
    info.parents.length !== 1 ||
    info.parents[0] !== folder ||
    info.appProperties?.truefavSha256 !== sha256 ||
    info.sha256Checksum !== sha256 ||
    info.size !== String(file.size)
  )
    throw new Error();
  return id;
}

// 複数のタブから同時に選択されても「検索 → 作成」が交差しないようにする。
let pending = Promise.resolve();
export function savePrivateFile(request: DriveRequest, file: File, sha256: string, signal: AbortSignal) {
  const run = () => save(request, file, sha256, signal);
  if (globalThis.navigator?.locks) return navigator.locks.request('truefav-drive-original', { signal }, run);
  const task = pending.then(run);
  pending = task.then(
    () => {},
    () => {},
  );
  return task;
}
