import type { Remote } from 'remotestoragejs/release/types/remote';
import { isDriveId } from './drive-creation';
import { checkPack, type FileStamp, singleName } from './packed-format';
import { checkCloudStatus } from './sync-recovery';

interface Backend extends Remote {
  _request(
    method: 'PATCH' | 'POST',
    url: string,
    options: { headers: Record<string, string>; body: string | Record<string, string> },
  ): Promise<{ status: number; responseText: string }>;
}

type Result = 'done' | 'changed';

// rs.js の delete は版の確認と削除が別のリクエストになる。
// 新形式と照合した版をサービス側で削除時にも検査し、無条件の削除には切り替えない。
export async function retireCardFile(
  remote: Remote,
  drive: boolean,
  id: string,
  stamp: FileStamp,
  alive: () => void,
): Promise<Result> {
  alive();
  const backend = remote as Backend;
  checkPack(remote.connected !== false && typeof backend._request === 'function');
  const name = id + '.json';
  checkPack(typeof id === 'string' && singleName.test(name));
  const { file, revision } = stamp;
  checkPack(typeof revision === 'string' && /^[\w.:+=/-]+$/.test(revision));

  const result = drive
    ? await trashDriveFile(backend, name, file, revision)
    : await deleteDropboxFile(backend, name, file, revision);
  alive();
  return result;
}

// ファイル名で再検索せず、今回の一覧で確認したIDだけをゴミ箱に移す。
async function trashDriveFile(
  backend: Backend,
  name: string,
  file: string | undefined,
  revision: string,
): Promise<Result> {
  checkPack(isDriveId(file) && file !== 'root');
  const url = 'https://www.googleapis.com/drive/v2/files/' + file + '?fields=id,title,labels(trashed)';
  const response = await backend._request('PATCH', url, {
    headers: { 'Content-Type': 'application/json', 'If-Match': '"' + revision + '"' },
    body: JSON.stringify({ labels: { trashed: true } }),
  });
  if (response.status === 412 || response.status === 404) return 'changed';
  checkCloudStatus(response.status, response.responseText);
  checkPack(response.status === 200);
  const item = JSON.parse(response.responseText);
  checkPack(item?.id === file && item.title === name && item.labels?.trashed === true);
  return 'done';
}

async function deleteDropboxFile(
  backend: Backend,
  name: string,
  file: string | undefined,
  revision: string,
): Promise<Result> {
  checkPack(file === undefined);
  const path = '/remotestorage/truefav/posts/' + name;
  const response = await backend._request('POST', 'https://api.dropboxapi.com/2/files/delete_v2', {
    headers: {},
    body: { path, parent_rev: revision },
  });
  checkCloudStatus(response.status, response.responseText);
  checkPack(response.status === 200 || response.status === 409);
  const result = JSON.parse(response.responseText);
  if (response.status === 409) {
    // 書き込み制限やアクセス拒否も409になるため、版の競合と区別する。
    const error = result?.error;
    if (
      (error?.['.tag'] === 'path_lookup' && error.path_lookup?.['.tag'] === 'not_found') ||
      (error?.['.tag'] === 'path_write' && error.path_write?.['.tag'] === 'conflict')
    )
      return 'changed';
  }
  const item = result?.metadata;
  checkPack(
    response.status === 200 && item?.['.tag'] === 'file' && item.path_lower === path && item.rev === revision,
  );
  return 'done';
}
