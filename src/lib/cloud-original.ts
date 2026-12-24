import { UserError } from './user-error';
import { CloudUnauthorized, type CloudCredentials } from './cloud-auth';
import { savePrivateFile, type DriveRequest } from './cloud-original-upload';
import { dropboxReferenceId, fileLink } from './file-links';
import { readBytes, validName } from './cloud-original-common';
import { readDropboxOriginal, uploadDropboxOriginal } from './dropbox-original';
import { uiText } from './i18n';
import { checkLocalFileFormat, FILE_INPUT_LIMIT } from './local-file-formats';

const readLimit = 16 * 1024 * 1024;

// 接続中の同期先だけを候補にする。Dropbox では共有リンクを発行しない。
export function canUploadOriginal(provider: string): boolean {
  return provider === 'googledrive' || provider === 'dropbox';
}

function driveId(url: string) {
  if (fileLink(url)?.provider !== 'drive') return;
  const { hostname, pathname, searchParams } = new URL(url);
  if (hostname === 'docs.google.com') return;

  // fileLink が認識したファイル URL から ID だけを取り出す。共有キーなどは送らない。
  const ids = searchParams.getAll('id');
  if (pathname.startsWith('/file/')) {
    if (!ids.length) return /\/d\/([\w-]+)/.exec(pathname)?.[1];
  } else if (ids.length === 1) return ids[0];
}

export function canReadOriginal(provider: string, url: string): boolean {
  if (provider === 'dropbox') return Boolean(dropboxReferenceId(url));
  return provider === 'googledrive' && Boolean(driveId(url));
}

// ブラウザに登録されたアカウントや、カードの URL を通信先に使わない。
function driveRequest(account: CloudCredentials, signal: AbortSignal): DriveRequest {
  if (account.provider !== 'googledrive' || !account.token) throw new Error();
  let rejected: CloudUnauthorized | undefined;
  return async (path, options = {}) => {
    signal.throwIfAborted();
    // 送信後の照合や予約の解除にも、拒否された認証情報を使わない。
    if (rejected) throw rejected;
    const headers = new Headers(options.headers);
    headers.set('Authorization', 'Bearer ' + account.token);
    const response = await fetch('https://www.googleapis.com' + path, {
      ...options,
      headers,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal,
    });
    if (response.status === 401) {
      rejected = new CloudUnauthorized(
        uiText('Google Driveにもう一度接続してください。', 'Reconnect to Google Drive.'),
      );
      throw rejected;
    }
    if (response.redirected || (response.status !== 200 && response.status !== 201)) throw new Error();
    return response;
  };
}

export async function uploadOriginal(
  account: CloudCredentials,
  file: File,
  sha256: string,
  signal: AbortSignal,
): Promise<string> {
  try {
    signal.throwIfAborted();
    if (
      !validName(file.name) ||
      file.size > FILE_INPUT_LIMIT ||
      /^application\/vnd\.google-apps\./i.test(file.type) ||
      !/^[a-f0-9]{64}$/.test(sha256)
    )
      throw new Error();

    await checkLocalFileFormat(file);
    signal.throwIfAborted();
    if (account.provider === 'dropbox') return await uploadDropboxOriginal(account, file, sha256, signal);
    const id = await savePrivateFile(driveRequest(account, signal), file, sha256, signal);
    return 'https://drive.google.com/file/d/' + id + '/view';
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof CloudUnauthorized || (account.provider === 'dropbox' && error instanceof UserError))
      throw error;
    if (account.provider === 'dropbox')
      throw new UserError(
        uiText(
          'Dropboxに保存できませんでした。空き容量と保存先の共有設定を確認してください。',
          'Could not save to Dropbox. Check free space and folder sharing settings.',
        ),
      );
    throw new UserError(
      uiText(
        'Google Driveにファイルを非公開で保存できませんでした。',
        'Could not save the file privately to Google Drive.',
      ),
    );
  }
}

export async function readOriginal(
  account: CloudCredentials,
  url: string,
  signal: AbortSignal,
): Promise<File> {
  try {
    signal.throwIfAborted();
    if (account.provider === 'dropbox') {
      if (!dropboxReferenceId(url)) throw new Error();
      const original = await readDropboxOriginal(account, url, signal);
      await checkLocalFileFormat(original);
      signal.throwIfAborted();
      return original;
    }
    const request = driveRequest(account, signal);
    const id = driveId(url);
    if (!id) throw new Error();
    const path = '/drive/v3/files/' + id;
    const fields = 'id,name,trashed,mimeType,size,isAppAuthorized,capabilities(canDownload)';
    const info = await (await request(path + '?fields=' + fields)).json();

    // drive.file で既に許可された通常ファイルだけ。同期用のカードと記事は本文を取得しない。
    if (
      info.id !== id ||
      info.trashed !== false ||
      info.isAppAuthorized !== true ||
      info.capabilities?.canDownload !== true ||
      !validName(info.name) ||
      /^(?:web-[a-f0-9]{64}|\d{1,30})\.json$/i.test(info.name) ||
      /^truefav-.*\.(?:jsonl?|csv)$/i.test(info.name) ||
      typeof info.mimeType !== 'string' ||
      !info.mimeType ||
      /^application\/vnd\.google-apps\./i.test(info.mimeType) ||
      typeof info.size !== 'string' ||
      !/^\d+$/.test(info.size) ||
      Number(info.size) > readLimit
    )
      throw new Error();

    const bytes = await readBytes(await request(path + '?alt=media'), Number(info.size));
    const file = new File([bytes], info.name, { type: info.mimeType });
    await checkLocalFileFormat(file);
    signal.throwIfAborted();
    return file;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof CloudUnauthorized) throw error;
    if (account.provider === 'dropbox')
      throw new UserError(
        uiText(
          'Dropboxから原本を取得できませんでした。保存したアカウントとファイルの場所を確認してください。',
          'Could not retrieve the original. Check the Dropbox account and file location.',
        ),
      );
    throw new UserError(
      uiText(
        'Google Driveから読み取れませんでした。アクセス権とファイルの大きさ（16 MiBまで）を確認してください。',
        'Could not read this file from Google Drive. Check its permissions and the 16 MB limit.',
      ),
    );
  }
}
