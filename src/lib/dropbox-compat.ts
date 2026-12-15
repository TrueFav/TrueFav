import { UserError } from './user-error';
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

// 日本語のファイル名も HTTP ヘッダーに入るよう、ASCII の範囲外の文字を変換する。
function headerJSON(value: unknown): string {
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
