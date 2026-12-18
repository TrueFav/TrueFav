import { approveBatch, type BatchProgress } from './mcp-batch';
import { prepareRemoteIndex, type RemoteScope } from './mcp-remote-index';
import { shareDaysOptions, sharingExpiresAt, type ShareDays } from './mcp-duration';
import { parseMcpRequest, type McpRequest, type WriteOp } from './mcp-request';
import { commitMcpRequest, getMeta, setMeta } from './repository';
import { normalizeTags } from './validation';

const key = 'truefav-mcp-remote';
const day = 86_400_000;
const operations: WriteOp[] = ['bookmark', 'note', 'tags', 'append', 'replace'];

// 接続情報はこの端末の meta にだけ残す。同期用のクラウド資格情報とは共有しない。
export type RemotePublisher = {
  origin: string;
  token: string;
  state: Omit<RemoteScope, 'allowed'> & {
    updatedAt: number;
    shareDays?: ShareDays;
    sharedCount?: number;
    sharedBytes?: number;
    totalCount?: number;
    digest: string;
    paused: boolean;
    problem: boolean;
    unverified: boolean;
  };
  inbox: { key: string; allowed: WriteOp[]; automatic: false; done: string[] };
};

// 同じタブの連打と他のタブからの共有・停止を直列化する。メタデータ取得はロック後に行う。
let queue = Promise.resolve();
async function exclusive<T>(work: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) return navigator.locks.request(key, work);
  if (typeof window !== 'undefined') throw new Error('Web Locks unavailable');
  const result = queue.then(work);
  queue = result.then(
    () => {},
    () => {},
  );
  return result;
}

export function remoteOrigin(value: string) {
  const input = value.trim();
  if (!/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?\/?$/i.test(input)) throw new Error('HTTPS origin required');
  return new URL(input).origin;
}

function secret(value: unknown) {
  if (typeof value !== 'string' || !/^[\w-]{43}$/.test(value)) throw new Error('Invalid code');
  return value;
}

function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

// 別の端末で発行されたコードを貼っても共有先が差し替わらないよう、このタブの秘密値に結びつける。
export async function connectRemoteLinks(server: string) {
  const origin = remoteOrigin(server);
  const storage = key + ':' + origin;
  const verifier = sessionStorage.getItem(storage) ?? base64url(crypto.getRandomValues(new Uint8Array(32)));
  sessionStorage.setItem(storage, secret(verifier));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = base64url(new Uint8Array(hash));
  return {
    google: origin + '/connect/google?challenge=' + challenge,
    dropbox: origin + '/connect/dropbox?challenge=' + challenge,
  };
}

function scope(input: RemoteScope): RemoteScope {
  const tag = input.all === true ? '' : normalizeTags([input.tag])[0];
  if (
    (input.all === true ? input.tag !== '' : input.all !== undefined || !tag) ||
    typeof input.files !== 'boolean' ||
    typeof input.memos !== 'boolean' ||
    !Array.isArray(input.allowed) ||
    input.allowed.some((op) => !operations.includes(op)) ||
    (!input.memos && input.allowed.includes('replace'))
  )
    throw new Error('Invalid scope');
  return {
    tag,
    ...(input.all && { all: input.all }),
    files: input.files,
    memos: input.memos,
    allowed: [...new Set(input.allowed)],
  };
}

// 認証情報をクエリー・リダイレクト・Cookie に渡さない。失敗時の応答本文も画面に出さない。
async function send(origin: string, action: string, body: string, token?: string) {
  const response = await fetch(remoteOrigin(origin) + '/publisher/' + action, {
    method: 'POST',
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    signal: AbortSignal.timeout(40_000),
    headers: {
      'Content-Type': 'application/json',
      ...(token !== undefined && { Authorization: 'Bearer ' + secret(token) }),
    },
    body,
  });
  if (!response.ok) throw new Error('MCP connection failed');
  return (await response.json()) as Record<string, unknown>;
}

async function command(entry: RemotePublisher, action: string, body = '{}') {
  const result = await send(entry.origin, action, body, secret(entry.token));
  if (result.ok !== true) throw new Error('MCP command failed');
  return result;
}

function view(entry: RemotePublisher) {
  return { origin: entry.origin, key: entry.inbox.key, allowed: entry.inbox.allowed, ...entry.state };
}

export async function remoteState() {
  const entry = await getMeta<RemotePublisher>(key);
  if (entry) return view(entry);
}

async function requireEntry(id: string, active = true) {
  const entry = await getMeta<RemotePublisher>(key);
  if (
    !entry ||
    entry.inbox.key !== id ||
    (active &&
      (entry.state.paused ||
        entry.state.problem ||
        entry.state.unverified ||
        sharingExpiresAt(entry.state) <= Date.now()))
  )
    throw new Error('MCP not active');
  return entry;
}

async function publish(
  entry: RemotePublisher,
  force: boolean,
  prepared?: Awaited<ReturnType<typeof prepareRemoteIndex>>,
) {
  const state = entry.state;
  if (state.paused) return;
  try {
    const {
      text: body,
      count,
      total,
    } = prepared ?? (await prepareRemoteIndex(scope({ ...state, allowed: entry.inbox.allowed })));
    const encoded = new TextEncoder().encode(body);
    const stats = { sharedCount: count, totalCount: total, sharedBytes: encoded.byteLength };
    const bytes = await crypto.subtle.digest('SHA-256', encoded);
    const digest = Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('');
    // 内容が同じ場合、期限の前日までは通信せず、旧版の統計も同じダイジェストから補う。
    if (
      !force &&
      !state.problem &&
      !state.unverified &&
      digest === state.digest &&
      Date.now() < sharingExpiresAt(state) - day
    ) {
      if (
        state.totalCount !== total ||
        state.sharedBytes !== stats.sharedBytes ||
        state.sharedCount !== count
      ) {
        Object.assign(state, stats);
        await setMeta(key, entry);
      }
      return;
    }
    await command(entry, 'publish', body);
    Object.assign(state, { ...stats, updatedAt: Date.now(), digest, problem: false, unverified: false });
    await setMeta(key, entry);
  } catch (error) {
    state.problem = true;
    // 容量超過などで新しい索引を送れないときも、以前の内容へのアクセスは止める。
    // 通信自体が失敗した場合は、古い共有が残り得ることを設定画面で案内する。
    if (state.updatedAt) await command(entry, 'suspend').catch(() => undefined);
    await setMeta(key, entry);
    throw error;
  }
}

export class UnsupportedSharingPeriod extends Error {}

export function pairRemote(server: string, code: string, input: RemoteScope, shareDays: ShareDays = 7) {
  return exclusive(async () => {
    if (await getMeta(key)) throw new Error('MCP already connected');
    const origin = remoteOrigin(server);
    const storage = key + ':' + origin;
    const verifier = secret(sessionStorage.getItem(storage));
    const { allowed, ...options } = scope(input);
    const body = await prepareRemoteIndex({ ...options, allowed });
    const credentials = { code: secret(code.trim()), verifier };
    if (!shareDaysOptions.includes(shareDays)) throw new UnsupportedSharingPeriod();
    if (shareDays !== 7) {
      // 対応の確認が取れるまで、コードや共有データを送らない。
      const supported = await send(origin, 'capabilities', '{}').catch(() => undefined);
      if (!Array.isArray(supported?.shareDays) || !supported.shareDays.includes(shareDays))
        throw new UnsupportedSharingPeriod();
    }
    const response =
      shareDays === 7
        ? await send(origin, 'pair', JSON.stringify(credentials))
        : await send(origin, 'pair-extended', JSON.stringify({ ...credentials, shareDays }));
    if (shareDays !== 7 && response.shareDays !== shareDays) throw new UnsupportedSharingPeriod();
    const entry: RemotePublisher = {
      origin,
      token: secret(response.token),
      state: {
        ...options,
        shareDays,
        updatedAt: 0,
        digest: '',
        paused: false,
        problem: false,
        unverified: true,
      },
      inbox: { key: crypto.randomUUID(), allowed, automatic: false, done: [] },
    };
    // 初回送信の結果が不明でも同じ接続を解除・更新できるよう、送信前に端末に記録する。
    await setMeta(key, entry);
    sessionStorage.removeItem(storage);
    await publish(entry, true, body);
  });
}

export function refreshRemote(id?: string, force = !!id) {
  return exclusive(async () => {
    const entry = id ? await requireEntry(id, false) : await getMeta<RemotePublisher>(key);
    if (id && entry?.state.paused) throw new Error('MCP not active');
    if (entry) await publish(entry, force);
  });
}

export function inviteRemote(id: string) {
  return exclusive(async () => {
    const entry = await requireEntry(id);
    // 一覧を編集した直後の接続でも、共有を外したカードを先に取り除く。
    await publish(entry, false);
    return secret((await send(entry.origin, 'invite', '{}', secret(entry.token))).code);
  });
}

async function pending(entry: RemotePublisher, id?: string) {
  const { rows } = await send(entry.origin, 'pending', JSON.stringify({ id }), secret(entry.token));
  if (!Array.isArray(rows) || rows.length > 20) throw new Error('Invalid inbox');
  const seen = new Set<string>();
  return rows.map((value) => {
    const row = parseMcpRequest(value);
    if (seen.has(row.requestId)) throw new Error('Duplicate request');
    seen.add(row.requestId);
    return row;
  });
}

function remove(entry: RemotePublisher, id: string) {
  return command(entry, 'remove', JSON.stringify({ id }));
}

export function inspectRemote(id: string) {
  return exclusive(async () => {
    const entry = await requireEntry(id);
    const waiting: McpRequest[] = [];
    // 反映後に通信が切れた場合は、カードを変更せずにクラウド側の受信箱だけ整理する。
    const done = new Set(entry.inbox.done);
    for (const row of await pending(entry)) {
      if (done.has(row.requestId)) await remove(entry, row.requestId);
      else waiting.push(row);
    }
    return waiting;
  });
}

export function decideRemote(id: string, shown: McpRequest, approve: boolean, shareTag?: string) {
  return exclusive(async () => {
    const entry = await requireEntry(id);
    const row = (await pending(entry, shown.requestId)).find((item) => item.requestId === shown.requestId);
    if (!row || JSON.stringify(row) !== JSON.stringify(shown)) return 'conflict';
    const result = await commitMcpRequest(id, row, approve ? 'approve' : 'dismiss', 'remote', shareTag);
    if (result !== 'conflict') await remove(entry, row.requestId);
    return result;
  });
}

export function approveRemoteBatch(
  id: string,
  rows: readonly McpRequest[],
  progress?: BatchProgress,
  shareTags?: ReadonlyMap<string, string>,
) {
  return approveBatch(
    id,
    rows,
    'remote',
    progress,
    (work) =>
      exclusive(async () => {
        const entry = await requireEntry(id);
        // 一覧の取得範囲が変わっていても、選択した依頼だけを反映直前に読み直す。
        await work({
          read: async (requestId) =>
            (await pending(entry, requestId)).find((row) => row.requestId === requestId),
          remove: (requestId) => remove(entry, requestId),
        });
      }),
    shareTags,
  );
}

export function disconnectRemote(id: string) {
  return exclusive(async () => {
    const entry = await requireEntry(id, false);
    // オフラインでも送信・承認を先に止める。解除を確認できるまでは端末側に再試行手段を残す。
    entry.state.paused = true;
    await setMeta(key, entry);
    const result = await command(entry, 'disconnect');
    await setMeta(key, undefined);
    return result.cleared === true;
  });
}

export function forgetRemote(id: string) {
  return exclusive(async () => {
    const entry = await requireEntry(id, false);
    if (!entry.state.paused) throw new Error('Still active');
    await setMeta(key, undefined);
  });
}
