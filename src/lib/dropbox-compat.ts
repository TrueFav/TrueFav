import { UserError } from './user-error';
import { checkCloudStatus } from './sync-recovery';
import { uiText } from './i18n';

// remotestoragejs 2.0.0-beta.10 で Dropbox へ保存するときの補正。
interface PutOptions {
  ifMatch?: string;
  ifNoneMatch?: string;
}

interface Result {
  statusCode: number;
  revision?: string;
}

interface Metadata {
  rev: string;
}

interface FolderBackend {
  _initialFetchDone: boolean;
  _fetchDeltaPromise: Promise<unknown> | null;
  _getFolder(path: string): Promise<Result>;
  _revCache: {
    get(path: string): string;
    deactivatePropagation(): void;
    activatePropagation(): void;
  };
}

// rs.js の初回一覧では1件ごとに親フォルダーの全リビジョンをソートする。
// 最初のカード一覧だけ、同ライブラリの初回差分取得と同じ一括計算を使う。
function batchFirstListing(backend: FolderBackend) {
  const cache = backend._revCache;
  const get = backend._getFolder;
  if (
    typeof get !== 'function' ||
    typeof cache.get !== 'function' ||
    typeof cache.deactivatePropagation !== 'function' ||
    typeof cache.activatePropagation !== 'function'
  )
    return;

  let first = true;
  backend._getFolder = async function (path) {
    if (!first || path !== '/truefav/posts/' || this._initialFetchDone || this._fetchDeltaPromise)
      return get.call(this, path);
    first = false;
    cache.deactivatePropagation();
    let result: Result;
    try {
      result = await get.call(this, path);
    } finally {
      // ページの途中で失敗しても、その後の更新が反映される状態に戻す。
      cache.activatePropagation();
    }
    return result.statusCode === 200 ? { ...result, revision: cache.get(path) } : result;
  };
}

interface DropboxBackend {
  connected: boolean;
  put(path: string, body: unknown, contentType: string, options?: PutOptions): Promise<Result>;
  _getMetadata(path: string): Promise<Metadata | undefined>;
  _uploadSimple(params: {
    path: string;
    body: unknown;
    contentType: string;
    ifMatch?: string;
  }): Promise<Result>;
  _request(
    method: string,
    url: string,
    options: { body: unknown; headers: Record<string, string> },
  ): Promise<{ status: number; responseText: string }>;
  _revCache: { set(path: string, rev: string): void };
  _shareIfNeeded(path: string): unknown;
}

const installed = new WeakSet<object>();

// 初回の全件照合でカードがすべて一致すると、rs.js の初回差分取得は最初の
// 編集まで遅れる。次のカード一覧を読む「前」の位置を控え、全ページの照合後に
// 採用する。読んでいる間の他端末の変更も、削除を含めて差分に残す。
export async function prepareDropboxCursor(value: object) {
  if (!installed.has(value)) return;
  const backend = value as DropboxBackend &
    FolderBackend & {
      _fetchDeltaCursor: string | null;
      token: string;
    };
  const token = backend.token;
  const available = () =>
    backend.connected &&
    token &&
    token === backend.token &&
    backend._initialFetchDone === false &&
    backend._fetchDeltaPromise === null &&
    backend._fetchDeltaCursor === null;
  if (!available()) return;

  // fetchDelta と同じ範囲。記事本文は常に専用の一覧で別途確認する。
  const response = await backend._request(
    'POST',
    'https://api.dropboxapi.com/2/files/list_folder/get_latest_cursor',
    {
      body: { path: '/remotestorage', recursive: true, include_deleted: true },
      headers: {},
    },
  );
  if (response.status !== 200) return;
  let cursor: unknown;
  try {
    cursor = JSON.parse(response.responseText)?.cursor;
  } catch {
    return;
  }
  if (typeof cursor !== 'string' || !cursor) return;
  return () => {
    if (available()) backend._fetchDeltaCursor = cursor;
  };
}

// 日本語のファイル名も HTTP ヘッダーに入るよう、ASCII の範囲外の文字を変換する。
export function headerJSON(value: unknown): string {
  return JSON.stringify(value).replace(
    /[\u007f-\uffff]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

export function installDropboxPutFix(value: unknown): void {
  if (!value || typeof value !== 'object')
    throw new Error(uiText('Dropbox連携の初期化に失敗しました。', 'Dropbox initialization failed.'));

  // ライブラリの内部メソッドを使うため、必要な機能が揃ってから置き換える。
  const backend = value as DropboxBackend;
  if (
    typeof backend.put !== 'function' ||
    typeof backend._getMetadata !== 'function' ||
    typeof backend._uploadSimple !== 'function' ||
    typeof backend._request !== 'function' ||
    typeof backend._revCache?.set !== 'function' ||
    typeof backend._shareIfNeeded !== 'function'
  ) {
    throw new Error(
      uiText(
        'Dropbox連携の内部形式が変わっています。連携機能の更新が必要です。',
        'Dropbox adapter format changed.',
      ),
    );
  }

  if (installed.has(value)) return;
  batchFirstListing(value as FolderBackend);

  backend.put = async function putConditionally(path, body, contentType, options = {}) {
    if (!this.connected)
      throw new UserError(uiText('Dropboxに接続していません。', 'Connect to Dropbox first.'));
    if (!path.startsWith('/') || path.endsWith('/'))
      throw new Error(uiText('Dropboxの保存先が不正です。', 'Invalid Dropbox path.'));
    if (options.ifMatch && options.ifNoneMatch)
      throw new Error(uiText('Dropboxの保存条件が不正です。', 'Invalid Dropbox upload conditions.'));

    // オブジェクトのまま渡すと _request が Content-Type を変更する。
    // ファイルとして送信するため、ここで JSON を文字列にしておく。
    const uploadBody =
      /^application\/json\b/i.test(contentType) && typeof body === 'object' ? JSON.stringify(body) : body;
    if (typeof uploadBody === 'string' && new TextEncoder().encode(uploadBody).byteLength > 150 * 1024 * 1024)
      throw new UserError(
        uiText('Dropboxに保存できるサイズを超えています。', 'File exceeds the Dropbox size limit.'),
      );

    // 版の確認が不要な書き込みは、ライブラリの通常の処理に任せる。
    if (!options.ifMatch && options.ifNoneMatch !== '*') {
      const result = await this._uploadSimple({ path, body: uploadBody, contentType });
      this._shareIfNeeded(path);
      return result;
    }

    // すでに競合していれば、大きなファイルを送る前に結果を返せる。
    const existing = await this._getMetadata(path);
    if (options.ifNoneMatch === '*' && existing) return { statusCode: 412, revision: existing.rev };
    if (options.ifMatch && (!existing || existing.rev !== options.ifMatch))
      return { statusCode: 412, revision: existing?.rev ?? 'conflict' };

    // 事前確認から送信までの間にも、別の端末がファイルを変えることがある。
    // 作成と更新の条件を Dropbox にも渡し、保存時にもう一度判定してもらう。
    const mode = options.ifMatch ? { '.tag': 'update', update: options.ifMatch } : { '.tag': 'add' };
    const response = await this._request('POST', 'https://content.dropboxapi.com/2/files/upload', {
      body: uploadBody,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Dropbox-API-Arg': headerJSON({
          path: `/remotestorage${path}`,
          mode,
          autorename: false,
          strict_conflict: true,
          mute: true,
        }),
      },
    });

    checkCloudStatus(response.status, response.responseText);
    if (response.status !== 200 && response.status !== 409) return { statusCode: response.status };

    let data: {
      rev?: unknown;
      error?: { '.tag'?: string; path?: { '.tag'?: string; reason?: { '.tag'?: string } } };
    };
    try {
      data = JSON.parse(response.responseText);
    } catch {
      throw new UserError(
        uiText('Dropboxの保存結果を確認できませんでした。', 'Couldn’t verify the Dropbox upload.'),
      );
    }

    if (response.status === 409) {
      // 409 には容量不足なども含まれる。新旧どちらの応答形式でも、
      // 明示的に conflict と返された場合だけ、同期側に競合（412）を知らせる。
      const reason = data.error?.path?.reason?.['.tag'] ?? data.error?.path?.['.tag'];
      if (data.error?.['.tag'] === 'path' && reason === 'conflict') {
        const latest = await this._getMetadata(path);
        return { statusCode: 412, revision: latest?.rev ?? 'conflict' };
      }

      throw new UserError(
        uiText(
          'Dropboxに保存できませんでした。保存先の容量と権限を確認してください。',
          'Dropbox upload failed. Check storage space and permissions.',
        ),
      );
    }

    if (typeof data.rev !== 'string' || !data.rev)
      throw new Error(
        uiText('Dropboxの保存結果に必要な情報がありません。', 'Missing Dropbox upload details.'),
      );

    this._revCache.set(path, data.rev);
    this._shareIfNeeded(path);
    return { statusCode: 200, revision: data.rev };
  };

  installed.add(value);
}
