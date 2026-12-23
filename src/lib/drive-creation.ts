import { checkCloudStatus } from './sync-recovery';

// Drive は同じフォルダーに同名のファイルを複数作れる。端末内の Web Locks に加え、
// 新規作成の間だけ、親フォルダーの非公開アプリ属性を使って端末間で順番を決める。
const files = '/drive/v3/files';
export const driveFolderType = 'application/vnd.google-apps.folder';
const folderFields = 'id,name,mimeType,ownedByMe,shared,trashed,appProperties';
const ticketLife = 15 * 60_000; // 原本送信の上限10分と同期の上限90秒より長く取る。
const ticketKey = /^tfq1-[a-f0-9]{32}-[a-f0-9]{32}$/;

type Properties = Record<string, string>;
export type DriveMetadata = (
  path: string,
  options?: RequestInit,
) => Promise<{
  json(): Promise<unknown>;
  headers?: Pick<Headers, 'get'>;
}>;
export interface DriveFolder {
  id: string;
  name: string;
  role?: string;
}

export function isDriveId(id: unknown): id is string {
  return typeof id === 'string' && /^[\w-]+$/.test(id);
}

// 同期ライブラリも原本の保存処理も、同じ v3 のメタデータを使う。
// 認証や通信のタイムアウトはそれぞれの既存のリクエスト処理に任せる。
export function driveMetadata(backend: {
  _request(
    method: string,
    url: string,
    options: Record<string, unknown>,
  ): Promise<{ status: number; responseText: string; getResponseHeader?(key: string): string | null }>;
}): DriveMetadata {
  return async (path, options = {}) => {
    const response = await backend._request(options.method ?? 'GET', 'https://www.googleapis.com' + path, {
      headers: options.headers ?? {},
      ...(options.body && { body: options.body }),
    });
    if (response?.status !== 200) {
      if (response) checkCloudStatus(response.status, response.responseText);
      throw new Error('Drive metadata ' + (response?.status ?? 0));
    }
    return {
      json: async () => JSON.parse(response.responseText),
      headers: { get: (key) => response.getResponseHeader?.(key) ?? null },
    };
  };
}

// 同期キャッシュを経由せず、保存先の現在の件数を確かめる。曖昧な候補に書き込まない。
export async function findDriveId(request: DriveMetadata, query: string) {
  const params = new URLSearchParams({
    q: 'trashed = false and ' + query,
    spaces: 'drive',
    fields: 'files(id),nextPageToken,incompleteSearch',
    pageSize: '2',
  });
  const result = (await (await request(files + '?' + params)).json()) as {
    files?: { id?: unknown }[];
    nextPageToken?: string;
    incompleteSearch?: boolean;
  };
  if (
    result.incompleteSearch ||
    result.nextPageToken ||
    !Array.isArray(result.files) ||
    result.files.length > 1
  )
    throw new Error('Drive lookup is ambiguous');
  if (!result.files.length) return;
  const id = result.files[0].id;
  if (!isDriveId(id)) throw new Error('Invalid Drive ID');
  return id;
}

export function findDriveChild(request: DriveMetadata, parent: string, name: string, folder = false) {
  if (!isDriveId(parent) || !/^[\w.-]+$/.test(name)) throw new Error('Invalid Drive path');
  return findDriveId(
    request,
    "'" +
      parent +
      "' in parents and name = '" +
      name +
      "'" +
      (folder ? " and mimeType = '" + driveFolderType + "'" : ''),
  );
}

async function readFolder(request: DriveMetadata, folder: DriveFolder) {
  if (!isDriveId(folder.id) || folder.id === 'root') throw new Error('Invalid Drive parent');
  const response = await request(files + '/' + folder.id + '?fields=' + folderFields);
  const data = (await response.json()) as {
    id: string;
    name: string;
    ownedByMe: boolean;
    shared: boolean;
    trashed: boolean;
    mimeType: string;
    appProperties?: Properties;
  };
  if (
    data.id !== folder.id ||
    data.name !== folder.name ||
    data.mimeType !== driveFolderType ||
    data.ownedByMe !== true ||
    data.shared !== false ||
    data.trashed !== false ||
    (folder.role && data.appProperties?.truefavRole !== folder.role)
  )
    throw new Error('Unsafe Drive parent');
  // 端末の時計に差があっても、取得できる環境ではサーバー時刻を優先する。
  const serverTime = Date.parse(response.headers?.get('Date') ?? '');
  return { properties: data.appProperties ?? {}, now: Number.isFinite(serverTime) ? serverTime : Date.now() };
}

async function changeTickets(request: DriveMetadata, id: string, changes: Record<string, string | null>) {
  // PATCH は指定したキーだけを変更する。他の端末の予約やフォルダーの用途は残す。
  await request(files + '/' + id + '?fields=id', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({ appProperties: changes }),
  });
}

async function prefixFor(target: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(target));
  return (
    'tfq1-' +
    Array.from(new Uint8Array(hash, 0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('') +
    '-'
  );
}

function parseTicket(value: string) {
  const parts = /^(\d{1,9}):(\d{1,15})$/.exec(value);
  if (!parts) throw new Error('Invalid Drive reservation');
  return { number: Number(parts[1]), expires: Number(parts[2]) };
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface DriveCreation {
  request: DriveMetadata;
  folder: DriveFolder;
  target: string;
  find: () => Promise<string | undefined>;
  // 送信開始前の失敗なら、予約をすぐに解放して再試行できる。
  create: (markSending: () => void) => Promise<string>;
  signal?: AbortSignal;
}

// 作成応答が届いても一覧への反映が遅れることがある。ほかの端末からも
// 同じ ID が見つかるまで予約を残す。応答が途切れても別の ID で再送しない。
export async function waitForDriveId(find: DriveCreation['find'], id: string) {
  if (!isDriveId(id)) throw new Error('Invalid Drive ID');
  for (const ms of [0, 200, 500, 1000, 2000, 4000]) {
    if (ms) await pause(ms);
    const found = await find();
    if (found === id) return;
    if (found) throw new Error('Drive ID mismatch');
  }
  throw new Error('Drive listing is not ready');
}

export async function createDriveItemOnce({ request, folder, target, find, create, signal }: DriveCreation) {
  // Lamport のパン屋のアルゴリズム。端末ごとに異なるキーを使い、
  // 採番中を 0 で知らせてから、同じ対象で見えている最大の番号の次を取る。
  const prefix = await prefixFor(target);
  const key = prefix + crypto.randomUUID().replaceAll('-', '');
  signal?.throwIfAborted();
  const { properties: current, now } = await readFolder(request, folder);
  const expires = now + ticketLife;
  const changes: Record<string, string | null> = { [key]: '0:' + expires };
  for (const [other, value] of Object.entries(current)) {
    if (ticketKey.test(other) && parseTicket(value).expires <= now) changes[other] = null;
  }

  let release = true;
  await changeTickets(request, folder.id, changes);
  try {
    async function peers(number: number) {
      signal?.throwIfAborted();
      const { properties: all, now } = await readFolder(request, folder);
      if (now >= expires || all[key] !== number + ':' + expires) throw new Error('Drive reservation lost');
      return Object.entries(all)
        .filter(([other]) => other !== key && other.startsWith(prefix) && ticketKey.test(other))
        .map(([other, value]) => ({ key: other, ...parseTicket(value) }))
        .filter((ticket) => ticket.expires > now);
    }
    const number = 1 + Math.max(0, ...(await peers(0)).map((other) => other.number));
    await changeTickets(request, folder.id, { [key]: number + ':' + expires });

    // 同じ番号になったらキーの辞書順で決める。先行端末が採番中なら確定を待つ。
    const ahead = (other: { number: number; key: string }) =>
      other.number < number || (other.number === number && other.key < key);
    for (let attempt = 0; ; attempt++) {
      if (!(await peers(number)).some(ahead)) break;
      if (attempt >= 60) throw new Error('Drive is busy');
      await pause(Math.min(150 * (attempt + 1), 750));
    }
    // 最初の検索と順番が来た時点の検索は別。待っている間に作成済みなら再利用する。
    const existing = await find();
    if (existing) return { id: existing, created: false };
    // 検索中に予約が失われたり、親が共有に変わった場合も本文を送らない。
    // 後から採番を始めた端末（0）は自分の番号を見てから並ぶ。
    const finalPeers = await peers(number);
    if (finalPeers.some((other) => other.number > 0 && ahead(other)))
      throw new Error('Drive reservation changed');
    signal?.throwIfAborted();
    const id = await create(() => {
      release = false;
    });
    release = false;
    await waitForDriveId(find, id);
    release = true;
    return { id, created: true };
  } finally {
    // 確定前の通信断や画面終了では有効期限まで予約を残す。次の保存で期限切れを回収する。
    if (release) await changeTickets(request, folder.id, { [key]: null });
  }
}
