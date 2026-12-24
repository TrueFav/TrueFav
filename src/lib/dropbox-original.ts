import { CloudUnauthorized, type CloudCredentials } from './cloud-auth';
import { readBytes, validName } from './cloud-original-common';
import { headerJSON } from './dropbox-compat';
import { dropboxReference, dropboxReferenceId } from './file-links';
import { UserError } from './user-error';
import { uiText } from './i18n';
import { FILE_INPUT_LIMIT } from './local-file-formats';

// App Folder 内の同期データ・プロファイルと別の場所に、原本だけを置く。
const folder = '/TrueFav Originals';
const blockSize = 4 * 1024 * 1024;
const digestPattern = /^[a-f0-9]{64}$/;
type Route = 'get_metadata' | 'create_folder_v2' | 'upload' | 'download';

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Could not verify Dropbox original');
}

// 共有 API を使わない。カードに含まれる URL は送信先にもパスにも使わない。
function transport(account: CloudCredentials, signal: AbortSignal) {
  check(account.provider === 'dropbox' && account.token);
  return async (route: Route, args: object, file?: File) => {
    signal.throwIfAborted();
    const content = route === 'upload' || route === 'download';
    const host = content ? 'content.dropboxapi.com' : 'api.dropboxapi.com';
    const headers = new Headers({ Authorization: 'Bearer ' + account.token });
    if (content) headers.set('Dropbox-API-Arg', headerJSON(args));
    if (route !== 'download')
      headers.set('Content-Type', content ? 'application/octet-stream' : 'application/json');
    const response = await fetch('https://' + host + '/2/files/' + route, {
      method: 'POST',
      headers,
      body: content ? file : JSON.stringify(args),
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal,
    });
    if (response.status === 401)
      throw new CloudUnauthorized(
        uiText(
          '保存先の認証が切れました。もう一度接続してください。',
          'Authorization expired. Reconnect to storage.',
        ),
      );
    check(!response.redirected);
    return response;
  };
}
type Send = ReturnType<typeof transport>;

async function metadata(send: Send, path: string) {
  const response = await send('get_metadata', { path, include_has_explicit_shared_members: true });
  if (response.status === 409) {
    const { error } = await response.json();
    check(error?.['.tag'] === 'path' && error.path?.['.tag'] === 'not_found');
    return;
  }
  check(response.status === 200);
  const item = await response.json();
  // 欠落は明示的な not_found に限る。空や壊れた応答では新規作成しない。
  check(item?.['.tag'] === 'folder' || item?.['.tag'] === 'file');
  return item;
}

// 共同編集者と共有フォルダーの検査。利用者が別途作った閲覧リンクはこの権限では調べられない。
function privateItem(item: Record<string, unknown>) {
  check(
    typeof item.id === 'string' &&
      /^id:[\w-]{1,100}$/.test(item.id) &&
      !item.sharing_info &&
      !item.shared_folder_id &&
      !item.parent_shared_folder_id &&
      (item.has_explicit_shared_members === undefined || item.has_explicit_shared_members === false) &&
      !item.symlink_info,
  );
  return item.id;
}

async function directory(send: Send, create: boolean) {
  let info = await metadata(send, folder);
  if (!info && create) {
    const response = await send('create_folder_v2', { path: folder, autorename: false });
    // 別の端末が先に同じフォルダーを作成した場合も、実際の保存先を確認する。
    check(response.status === 200 || response.status === 409);
    info = await metadata(send, folder);
  }
  check(
    info?.['.tag'] === 'folder' && info.path_lower === folder.toLowerCase() && info.name === folder.slice(1),
  );
  return privateItem(info);
}

function original(item: Record<string, unknown>) {
  const id = privateItem(item);
  check(typeof item.name === 'string' && item.name[64] === '_');
  const sha256 = item.name.slice(0, 64);
  const name = item.name.slice(65);
  check(
    (item['.tag'] === undefined || item['.tag'] === 'file') &&
      digestPattern.test(sha256) &&
      validName(name) &&
      item.path_lower === (folder + '/' + item.name).toLowerCase() &&
      typeof item.rev === 'string' &&
      /^[a-f0-9]+$/.test(item.rev) &&
      typeof item.content_hash === 'string' &&
      digestPattern.test(item.content_hash) &&
      typeof item.size === 'number' &&
      Number.isSafeInteger(item.size) &&
      item.size >= 0 &&
      item.size <= FILE_INPUT_LIMIT &&
      item.is_downloadable !== false,
  );
  return { id, name, sha256, hash: item.content_hash, size: item.size, rev: item.rev };
}

function hex(digest: ArrayBuffer) {
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
}

// Dropbox の content_hash は 4 MiB ごとの SHA-256 を連結し、もう一度 SHA-256 を取った値。
async function contentHash(file: File, signal: AbortSignal) {
  const hashes = new Uint8Array(Math.ceil(file.size / blockSize) * 32);
  for (let start = 0; start < file.size; start += blockSize) {
    signal.throwIfAborted();
    const bytes = await file.slice(start, start + blockSize).arrayBuffer();
    hashes.set(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (start / blockSize) * 32);
  }
  return hex(await crypto.subtle.digest('SHA-256', hashes));
}

export async function uploadDropboxOriginal(
  account: CloudCredentials,
  file: File,
  sha256: string,
  signal: AbortSignal,
): Promise<string> {
  const send = transport(account, signal);
  check(validName(file.name) && digestPattern.test(sha256) && file.size <= FILE_INPUT_LIMIT);
  const name = file.name.normalize('NFC');
  const filename = sha256 + '_' + name;
  if (filename.length > 255)
    throw new UserError(
      uiText(
        'Dropboxに保存するには、ファイル名を190文字以内に短くしてください。',
        'Shorten the file name to 190 characters or fewer to save it to Dropbox.',
      ),
    );
  const path = folder + '/' + filename;
  const content_hash = await contentHash(file, signal);
  const parent = await directory(send, true);
  function verifiedId(item: Record<string, unknown>) {
    const saved = original(item);
    check(
      saved.id !== parent &&
        saved.name === name &&
        saved.sha256 === sha256 &&
        saved.hash === content_hash &&
        saved.size === file.size,
    );
    return saved.id;
  }

  let info = await metadata(send, path);
  let uploaded: string | undefined;
  if (!info) {
    // 同名の原本を上書きしない。競合や応答の途切れは再送せず、保存済みの内容で判定する。
    const options = { path, mode: 'add', autorename: false, strict_conflict: true, mute: true, content_hash };
    let response: Response | undefined;
    try {
      response = await send('upload', options, file);
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof CloudUnauthorized || !(error instanceof TypeError)) throw error;
    }
    if (response?.status === 200) uploaded = verifiedId(await response.json());
    else check(!response || response.status === 409);
    info = await metadata(send, path);
  }
  signal.throwIfAborted();
  check(info?.['.tag'] === 'file');
  const id = verifiedId(info);
  check(!uploaded || id === uploaded);
  return dropboxReference(id);
}

export async function readDropboxOriginal(
  account: CloudCredentials,
  url: string,
  signal: AbortSignal,
): Promise<File> {
  const send = transport(account, signal);
  const id = dropboxReferenceId(url);
  check(id);
  const info = await metadata(send, id);
  check(info?.['.tag'] === 'file');
  const saved = original(info);
  check(id === saved.id && id !== (await directory(send, false)));
  const response = await send('download', { path: id });
  check(response.status === 200);
  const actual = original(JSON.parse(response.headers.get('Dropbox-API-Result') ?? ''));
  check(
    actual.id === id &&
      actual.rev === saved.rev &&
      actual.name === saved.name &&
      actual.sha256 === saved.sha256 &&
      actual.hash === saved.hash &&
      actual.size === saved.size,
  );
  const bytes = await readBytes(response, saved.size);
  check(hex(await crypto.subtle.digest('SHA-256', bytes)) === saved.sha256);
  signal.throwIfAborted();
  return new File([bytes], saved.name, { type: 'application/octet-stream' });
}
