import { UserError } from './user-error';
import { checkCloudStatus } from './sync-recovery';
import { createDriveItemOnce, driveMetadata, findDriveChild } from './drive-creation';
import { uiText } from './i18n';
import { cleanTitle } from './drive-pagination';
import { packName } from './packed-format';
import { pinDirectory, pinFiles } from './pin-path';

const installed = new WeakSet<object>();
const uploadRoot = 'https://www.googleapis.com/upload/drive/v2/files';

interface PutOptions {
  ifMatch?: string;
  ifNoneMatch?: string;
}

interface PutResponse {
  statusCode: number;
  contentType?: string;
  revision?: string;
}

interface DriveResponse {
  status: number;
  responseText: string;
  getResponseHeader?(header: string): string | null;
}

interface DriveBackend {
  put(path: string, body: unknown, contentType: string, options?: PutOptions): Promise<PutResponse>;
  _getFileId(path: string): Promise<string | null | undefined>;
  _getParentId(path: string): Promise<string>;
  _request(method: string, url: string, options: Record<string, unknown>): Promise<DriveResponse>;
  _fileIdCache?: { set(path: string, id: string): void };
  addQuotes(value: string): string;
  stripQuotes(value: string): string;
}

function assertBackend(value: unknown): asserts value is DriveBackend {
  const backend = value as Partial<DriveBackend> | null;
  if (
    !backend ||
    typeof backend.put !== 'function' ||
    typeof backend._getFileId !== 'function' ||
    typeof backend._getParentId !== 'function' ||
    typeof backend._request !== 'function' ||
    typeof backend.addQuotes !== 'function' ||
    typeof backend.stripQuotes !== 'function'
  ) {
    throw new Error(
      uiText(
        'Google Drive連携の保存形式が変わっています。連携機能の更新が必要です。',
        'Drive upload format changed.',
      ),
    );
  }
}

function invalidResponse() {
  return new UserError(
    uiText('Google Driveの保存結果を確認できませんでした。', 'Couldn’t verify the Drive upload.'),
  );
}

function checkStatus(response: DriveResponse) {
  if (response?.status !== 200 && response?.status !== 201) {
    if (response) checkCloudStatus(response.status, response.responseText);
    throw new Error(
      uiText(
        'Google Driveに保存できませんでした（{0}）。',
        'Google Drive upload failed ({0}).',
        response?.status ?? uiText('応答なし', 'no response'),
      ),
    );
  }
}

// _request は認証情報も送る。送信先を Google のアップロード用URLに限定し、
// 開始に失敗した場合や Location が欠けた場合は本文を送らない。
function sessionUrl(response: DriveResponse) {
  const location = response.getResponseHeader?.('Location');
  if (!location) throw invalidResponse();
  let url: URL;
  try {
    url = new URL(location);
  } catch {
    throw invalidResponse();
  }
  if (
    url.origin !== 'https://www.googleapis.com' ||
    url.username ||
    url.password ||
    !/^\/upload\/drive\/v2\/files(?:\/[\w-]+)?$/.test(url.pathname) ||
    !url.searchParams.get('upload_id')
  )
    throw invalidResponse();
  return url.href;
}

function savedFile(backend: DriveBackend, response: DriveResponse) {
  let metadata;
  try {
    metadata = JSON.parse(response.responseText);
  } catch {
    throw invalidResponse();
  }
  if (
    typeof metadata?.etag !== 'string' ||
    !metadata.etag ||
    typeof metadata.mimeType !== 'string' ||
    !metadata.mimeType
  ) {
    throw new Error(
      uiText('Google Driveの保存結果に必要な項目がありません。', 'Missing Drive upload details.'),
    );
  }
  return {
    id: metadata.id as string,
    saved: {
      statusCode: 200,
      contentType: metadata.mimeType,
      revision: backend.stripQuotes(metadata.etag),
    },
  };
}

/**
 * remotestoragejs 2.0.0-beta.10 は新規作成時の本文も POST で送り、
 * 完了処理では this を失う。ここで開始、本文送信、保存結果の確認を順に行う。
 */
export function installDrivePutFix(value: unknown): void {
  assertBackend(value);
  if (installed.has(value)) return;

  value.put = async (path, body, contentType, options = {}) => {
    const fullPath = cleanTitle(`/remotestorage/${path}`);
    // 新規グループは作成予約の中で同名ファイルを直接検索する。
    // 既に一覧で未作成を確認した名前を探すために全ページを再取得しない。
    const newGroup =
      options.ifNoneMatch === '*' &&
      path.startsWith('/truefav/posts/') &&
      packName.test(path.slice('/truefav/posts/'.length));
    const id = newGroup ? undefined : await value._getFileId(fullPath);
    const conflict = { statusCode: 412, revision: 'conflict' };
    if ((id && options.ifNoneMatch === '*') || (!id && options.ifMatch)) return conflict;

    const mimeType = contentType.split(';')[0].trim();
    const metadata: {
      mimeType: string;
      title?: string;
      parents?: { id: string }[];
    } = { mimeType };
    const headers: Record<string, string> = {
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': mimeType,
    };

    if (id) {
      // 読み込み後に他の端末が書き換えていたら、上書きせず再照合する。
      if (options.ifMatch) headers['If-Match'] = value.addQuotes(options.ifMatch);
    } else {
      const parent = await value._getParentId(fullPath);
      if (!parent) throw invalidResponse();
      metadata.parents = [{ id: parent }];
      metadata.title = decodeURIComponent(fullPath.slice(fullPath.lastIndexOf('/') + 1));
    }

    const send = async (markSending?: () => void) => {
      const target = id ? uploadRoot + '/' + encodeURIComponent(id) : uploadRoot;
      const session = await value._request(id ? 'PUT' : 'POST', target + '?uploadType=resumable', {
        headers,
        body: JSON.stringify(metadata),
      });
      if (session?.status === 412 || session?.status === 409) return;
      checkStatus(session);

      // storeObject と記事本文は JSON 文字列を渡す。その場合は再び文字列化しない。
      const payload =
        mimeType === 'application/json' && typeof body !== 'string' ? JSON.stringify(body) : body;
      const destination = sessionUrl(session);
      markSending?.();
      const result = await value._request('PUT', destination, {
        headers: { 'Content-Type': mimeType },
        body: payload,
      });
      if (result?.status === 412 || result?.status === 409) return;
      checkStatus(result);
      return savedFile(value, result);
    };

    if (id) return (await send())?.saved ?? conflict;

    const request = driveMetadata(value);
    const parent = metadata.parents![0].id;
    const title = metadata.title!;
    const folder = { id: parent, name: fullPath.split('/').at(-2)! };
    if (
      !['posts', 'articles'].includes(folder.name) &&
      !pinFiles.some((name) => path === pinDirectory + name)
    )
      throw invalidResponse();
    let saved: PutResponse | undefined;
    try {
      const outcome = await createDriveItemOnce({
        request,
        folder,
        target: title,
        find: () => findDriveChild(request, parent, title),
        create: async (markSending) => {
          const uploaded = await send(markSending);
          if (!uploaded) throw conflict;
          saved = uploaded.saved;
          return uploaded.id;
        },
      });
      // 先行した端末の内容を送信済みと誤認せず、rs.js の競合処理で読み直す。
      value._fileIdCache?.set(fullPath, outcome.id);
      return saved ?? conflict;
    } catch (error) {
      if (error === conflict) return conflict;
      throw error;
    }
  };

  installed.add(value);
}
