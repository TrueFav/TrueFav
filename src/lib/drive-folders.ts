import { createDriveItemOnce, driveMetadata, findDriveChild, waitForDriveId } from './drive-creation';
import { uiText } from './i18n';
import { pinDirectory } from './pin-path';

const home = '/remotestorage/truefav/';
const folders = new Set([
  '/remotestorage/',
  home,
  home + 'posts/',
  home + 'articles/',
  '/remotestorage' + pinDirectory,
]);
const installed = new WeakSet<object>();

interface FolderBackend {
  _createFolder(path: string): Promise<string>;
  _getFileId(path: string): Promise<string | null | undefined>;
  _getParentId(path: string): Promise<string>;
  _request(
    method: string,
    url: string,
    options: Record<string, unknown>,
  ): Promise<{ status: number; responseText: string }>;
  _fileIdCache: {
    get(path: string): unknown;
    set(path: string, id: string): void;
  };
}

function assertBackend(value: unknown): asserts value is FolderBackend {
  const backend = value as Partial<FolderBackend> | null;
  if (
    !backend ||
    typeof backend !== 'object' ||
    typeof backend._createFolder !== 'function' ||
    typeof backend._getFileId !== 'function' ||
    typeof backend._getParentId !== 'function' ||
    typeof backend._request !== 'function' ||
    typeof backend._fileIdCache?.get !== 'function' ||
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

function validId(id: unknown): id is string {
  return typeof id === 'string' && id.trim().length > 0;
}

function invalidFolder() {
  return new Error(
    uiText('Google Driveのフォルダ情報が正しくありません。', 'Invalid Drive folder metadata.'),
  );
}

async function postFolder(backend: FolderBackend, parentId: string, title: string) {
  const response = await backend._request('POST', 'https://www.googleapis.com/drive/v2/files', {
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({
      title,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [{ id: parentId }],
    }),
  });
  if (response?.status !== 200 && response?.status !== 201) {
    throw new Error(
      uiText(
        'Google Driveに保存できませんでした（{0}）。',
        'Google Drive upload failed ({0}).',
        response?.status ?? uiText('応答なし', 'no response'),
      ),
    );
  }

  let id: unknown;
  try {
    id = JSON.parse(response.responseText)?.id;
  } catch {
    throw invalidFolder();
  }
  if (!validId(id)) throw invalidFolder();

  return id;
}

async function createFolder(backend: FolderBackend, path: string): Promise<string> {
  const parentId = await backend._getParentId(path);
  if (!validId(parentId)) throw invalidFolder();
  const name = path.split('/').at(-2)!;
  const request = driveMetadata(backend);
  const find = () => findDriveChild(request, parentId, name, true);
  const create = () => postFolder(backend, parentId, name);
  let id: string;
  if (path === '/remotestorage/') {
    // 最上位には予約を書けるアプリ専用の親がない。マイドライブ自体は変更せず、
    // 作成の前後で一意性を照合し、同名の保存先があれば子を作らず停止する。
    if (parentId !== 'root') throw invalidFolder();
    const existing = await find();
    id = existing ?? (await create());
    if (!existing) await waitForDriveId(find, id);
  } else {
    const folder = { id: parentId, name: path.split('/').at(-3)! };
    const result = await createDriveItemOnce({
      request,
      folder,
      target: name,
      find,
      create: (markSending) => {
        markSending();
        return create();
      },
    });
    id = result.id;
  }

  backend._fileIdCache.set(path, id);
  if (backend._fileIdCache.get(path) !== id) throw invalidFolder();
  return id;
}

/**
 * remotestoragejs 2.0.0-beta.10 はフォルダー作成後に同じパスを再検索する。
 * 作成失敗を見逃すと「見つからない → 作成」を繰り返すため、失敗時はその場で止める。
 */
export function installDriveFolderFix(value: unknown): void {
  assertBackend(value);
  if (installed.has(value)) return;

  // beta.10 の ID キャッシュはミリ秒で比較され、300ms で切れる。
  // 一度の同期で何度もルートまで遡らないよう、同期フォルダーのIDだけを短時間再利用する。
  // 一覧、ファイルID、版は保存しない。30秒後の自動同期では親から確認し直す。
  const recent = new Map<string, { id: string; expires: number }>();
  const lookup = value._getFileId.bind(value);
  value._getFileId = async (path) => {
    if (!folders.has(path)) return lookup(path);
    const cached = recent.get(path);
    if (cached && Date.now() < cached.expires) return cached.id;
    const id = await lookup(path);
    if (validId(id)) recent.set(path, { id, expires: Date.now() + 15_000 });
    return id;
  };

  // 同じ接続先で複数のカードが親フォルダーを同時に必要とするときも、作成は一度で済ませる。
  const pending = new Map<string, Promise<string>>();
  value._createFolder = async (path) => {
    if (!folders.has(path)) throw invalidFolder();
    const cached = value._fileIdCache.get(path);
    if (validId(cached)) return cached;

    const existing = pending.get(path);
    if (existing) return existing;

    const creation = createFolder(value, path);
    pending.set(path, creation);
    try {
      return await creation;
    } finally {
      pending.delete(path);
    }
  };
  installed.add(value);
}
