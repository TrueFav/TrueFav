import { UserError } from './user-error';
import { checkCloudStatus } from './sync-recovery';
import { uiText } from './i18n';
import { pinDirectory, pinFiles, pinFolder } from './pin-path';

/**
 * remotestoragejs 2.0.0-beta.10 の Google Drive 連携は、最初の1ページ（最大1,000件）しか読まない。
 * 全ページが揃ってから一覧を同期処理に渡す。
 * ライブラリを更新するときは、この補正がまだ必要か確認する。
 */
interface DriveResponse {
  status: number;
  responseText: string;
}

interface DriveBackend {
  _getFolder(path: string): Promise<FolderResponse>;
  _getFileId(path: string): Promise<string | null | undefined>;
  _request(method: string, url: string, options: Record<string, unknown>): Promise<DriveResponse>;
  _fileIdCache: { set(path: string, id: string): void };
  stripQuotes(value: string): string;
}

interface FolderEntry {
  ETag: string;
  'Content-Type'?: string;
  'Content-Length'?: string | number;
}

interface FolderResponse {
  statusCode: number;
  body?: Record<string, FolderEntry>;
  contentType?: string;
  revision?: undefined;
}

interface DriveItem {
  id: string;
  title: string;
  mimeType: string;
  etag: string;
  fileSize?: string | number;
  labels?: { trashed?: boolean };
}

const installed = new WeakSet<object>();
// 完成した一覧とファイルIDの対応。rs.js の公開レスポンスや短命のIDキャッシュは変更しない。
const postIds = new WeakMap<object, ReadonlyMap<string, string>>();

export function drivePostIds(listing: object) {
  return postIds.get(listing);
}

// beta.10 のファイルIDは300msで失効する。今回の完全な一覧で確認したIDに限り、
// 取得の直前に戻す。保存先からの本文と版のチェックは通常どおり行う。
export function useListedDriveId(remote: object, path: string, id?: string) {
  if (!id) return;
  const cache = (remote as Partial<DriveBackend>)._fileIdCache;
  cache?.set('/remotestorage' + path, id);
}

const FOLDER_MIME = 'application/vnd.google-apps.folder';
const LISTING_MIME = 'application/json; charset=UTF-8';
const MAX_PAGES = 10_000;

// ここではライブラリの内部メソッドを使うため、置き換え前に互換性を確かめる。
function assertBackend(value: unknown): asserts value is DriveBackend {
  if (!value || typeof value !== 'object')
    throw new Error(uiText('Google Drive連携の初期化に失敗しました。', 'Couldn’t initialize Google Drive.'));

  const backend = value as Partial<DriveBackend>;
  if (
    typeof backend._getFolder !== 'function' ||
    typeof backend._getFileId !== 'function' ||
    typeof backend._request !== 'function' ||
    typeof backend.stripQuotes !== 'function' ||
    typeof backend._fileIdCache?.set !== 'function'
  ) {
    throw new Error(
      uiText(
        'Google Drive連携の内部形式が変わっています。連携機能の更新が必要です。',
        'Google Drive adapter format changed.',
      ),
    );
  }
}

// パスをキャッシュするときは、引用符も含めてライブラリの util.cleanPath と同じ表記に揃える。
export function cleanTitle(title: string): string {
  return title.replace(/\/+/g, '/').split('/').map(encodeURIComponent).join('/').replace(/'/g, '%27');
}

// 同期先の直下にはカードと記事のフォルダーがあり、その中にIDごとのJSONが入る。
function isSyncEntry(path: string, name: string): boolean {
  if (path === '/remotestorage/truefav/posts/' && name === pinFolder) return true;
  if (path === '/remotestorage' + pinDirectory && pinFiles.includes(name)) return true;
  if (/^\/remotestorage\/[^/]+\/$/.test(path)) return name === 'posts/' || name === 'articles/';
  return (
    /^\/(?:remotestorage\/[^/]+\/)?(?:posts|articles)\/$/.test(path) &&
    /^(?:\d{1,30}|web-[a-f0-9]{64}|pack-v1-[0-3][a-f0-9])\.json$/.test(name)
  );
}

function parsePage(response: DriveResponse): {
  items: DriveItem[];
  nextPageToken?: string;
} {
  if (!response || response.status !== 200) {
    if (response) checkCloudStatus(response.status, response.responseText);
    throw new Error(
      uiText(
        'Google Driveの一覧を取得できませんでした（{0}）。',
        'Couldn’t list Drive files ({0}).',
        response?.status ?? uiText('応答なし', 'no response'),
      ),
    );
  }

  let value: unknown;
  try {
    value = JSON.parse(response.responseText);
  } catch {
    throw new Error(
      uiText('Google Driveの一覧の応答が正しくありません。', 'Invalid Drive listing response.'),
    );
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(uiText('Google Driveの一覧形式が正しくありません。', 'Invalid Drive list format.'));

  const data = value as { items?: unknown; nextPageToken?: unknown };
  // 空のページでは items が省略されることがある。続きがあれば次のページも取得する。
  const items = data.items === undefined ? [] : data.items;
  if (!Array.isArray(items))
    throw new Error(uiText('Google Driveのファイル一覧が正しくありません。', 'Invalid Drive file list.'));

  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item))
      throw new Error(
        uiText('Google Driveのファイル情報が正しくありません。', 'Invalid Drive file metadata.'),
      );
    if (item.labels?.trashed === true) continue;
    if (
      typeof item.id !== 'string' ||
      !item.id ||
      typeof item.title !== 'string' ||
      typeof item.mimeType !== 'string' ||
      !item.mimeType ||
      typeof item.etag !== 'string' ||
      (item.fileSize !== undefined && typeof item.fileSize !== 'string' && typeof item.fileSize !== 'number')
    ) {
      throw new Error(
        uiText('Google Driveのファイル情報に必要な項目がありません。', 'Missing Drive metadata.'),
      );
    }
  }

  if (
    data.nextPageToken !== undefined &&
    (typeof data.nextPageToken !== 'string' || data.nextPageToken.length > 16_384)
  ) {
    throw new Error(
      uiText('Google Driveの続きの取得情報が正しくありません。', 'Invalid Drive pagination token.'),
    );
  }

  return {
    items,
    ...(data.nextPageToken ? { nextPageToken: data.nextPageToken as string } : {}),
  };
}

export function installDrivePagination(value: unknown): void {
  assertBackend(value);
  if (installed.has(value)) return;

  value._getFolder = async function getFolderWithPagination(path: string): Promise<FolderResponse> {
    const id = await this._getFileId(path);
    if (!id) return { statusCode: 404 };
    if (typeof id !== 'string')
      throw new Error(
        uiText('Google Driveのフォルダ情報が正しくありません。', 'Invalid Drive folder metadata.'),
      );

    const queryId = id.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    // マイドライブの直下から順に、TrueFav の保存先へ続くフォルダーだけを探す。
    const folder = path === '/' ? 'remotestorage' : path === '/remotestorage/' ? 'truefav' : undefined;
    const filter = folder ? ` and mimeType = '${FOLDER_MIME}' and title = '${folder}'` : '';

    const listing: Record<string, FolderEntry> = Object.create(null);
    const cacheEntries = new Map<string, string>();
    const seenTokens = new Set<string>();
    let pageToken: string | undefined;
    let pages = 0;

    do {
      if (++pages > MAX_PAGES)
        throw new UserError(
          uiText(
            'Google Driveの一覧が大きすぎるため、同期を中断しました。',
            'Drive listing exceeds the limit.',
          ),
        );

      const url = new URL('https://www.googleapis.com/drive/v2/files');
      url.searchParams.set('q', `'${queryId}' in parents and trashed = false${filter}`);
      // 本文を読むときに改めて取得するダウンロードURLを、全件の一覧には含めない。
      url.searchParams.set('fields', 'nextPageToken,items(etag,fileSize,id,mimeType,title,labels(trashed))');
      url.searchParams.set('maxResults', '1000');
      if (pageToken) url.searchParams.set('pageToken', pageToken);

      const page = parsePage(await this._request('GET', url.href, {}));
      for (const item of page.items) {
        if (item.labels?.trashed) continue;
        const isFolder = item.mimeType === FOLDER_MIME;
        if (folder && (!isFolder || item.title !== folder)) continue;

        const suffix = isFolder ? '/' : '';
        const name = item.title + suffix;
        const cachePath = path + cleanTitle(item.title) + suffix;
        const previous = cacheEntries.get(cachePath);

        // 別ページに同じIDが再登場することはある。異なるIDを一覧の順番で選ぶと、
        // 片方の変更を見落とすため、保存先を一意に決められない場合は同期を止める。
        if (previous && previous !== item.id && (folder || isSyncEntry(path, name)))
          throw new UserError(
            uiText(
              'Google Driveに同名の同期ファイルまたはフォルダーが複数あるため、同期を中断しました。',
              'Sync stopped because multiple Google Drive files or folders have the same sync path.',
            ),
          );

        cacheEntries.set(cachePath, item.id);
        listing[name] = {
          ETag: this.stripQuotes(item.etag),
          ...(isFolder
            ? {}
            : {
                'Content-Type': item.mimeType,
                'Content-Length': item.fileSize,
              }),
        };
      }

      // 同じ取得位置に戻ったら、繰り返し要求を送り続けないように止める。
      pageToken = page.nextPageToken;
      if (pageToken) {
        if (seenTokens.has(pageToken))
          throw new Error(
            uiText(
              'Google Driveが同じ取得位置を返したため、同期を中断しました。',
              'Drive returned the same page twice.',
            ),
          );
        seenTokens.add(pageToken);
      }
    } while (pageToken);

    // 取得途中で失敗した一覧が次回の同期に混ざらないよう、最後にまとめて記録する。
    for (const [cachePath, fileId] of cacheEntries) this._fileIdCache.set(cachePath, fileId);
    if (path === '/remotestorage/truefav/posts/') postIds.set(listing, cacheEntries);
    return {
      statusCode: 200,
      body: listing,
      contentType: LISTING_MIME,
      revision: undefined,
    };
  };

  installed.add(value);
}
