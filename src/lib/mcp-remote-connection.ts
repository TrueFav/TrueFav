import { pairingReturnTarget, publishRequest } from './mcp-publisher';
import { type RemoteScope } from './mcp-remote-index';
import { type SplitOptions } from './mcp-split';
import { sharingExpiresAt, type ShareDays } from './mcp-duration';
import type { Language } from './i18n';
import { type WriteOp } from './mcp-request';
import { getMeta } from './repository';
import { automaticOps, type AutoPolicy } from './mcp-auto';
import type { ChangeTracking } from './mcp-results';

export const remoteKey = 'truefav-mcp-remote';
export const writeOperations: readonly WriteOp[] = ['bookmark', 'note', 'tags', 'append', 'replace'];

// 接続情報はこの端末の meta にだけ残す。同期用のクラウド資格情報とは共有しない。
export type RemotePublisher = {
  origin: string;
  token: string;
  // 新形式と再利用は、それぞれ接続時にサーバーが対応を表明した場合だけ使う。
  compact?: true;
  paged?: true;
  reusableParts?: string[];
  boundaries?: string[];
  // 変更途中で終了しても、再送時には新しい期間を先に確定させる。
  settingChange?: true;
  state: Omit<RemoteScope, 'allowed'> & {
    updatedAt: number;
    shareDays?: ShareDays;
    settingsRevision?: string;
    artworkGrants?: string[];
    sharedCount?: number;
    sharedBytes?: number;
    indexPages?: number;
    catalogBytes?: number;
    split?: SplitOptions;
    detailBytes?: number;
    detailParts?: number;
    largestPartBytes?: number;
    totalCount?: number;
    digest: string;
    paused: boolean;
    problem: boolean;
    problemReason?: PublisherIssue;
    suspensionConfirmed?: true;
    unverified: boolean;
  };
  inbox: ChangeTracking & {
    key: string;
    allowed: WriteOp[];
    automatic: false;
    done: string[];
    autoApply?: AutoPolicy;
    autoRevision?: string;
  };
};

// 同じタブの連打と他のタブからの共有・停止を直列化する。メタデータ取得はロック後に行う。
let queue = Promise.resolve();
export async function exclusive<T>(work: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) return navigator.locks.request(remoteKey, work);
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

export function isSecret(value: unknown): value is string {
  return typeof value === 'string' && /^[\w-]{43}$/.test(value);
}

export function secret(value: unknown) {
  if (!isSecret(value)) throw new Error('Invalid code');
  return value;
}

function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

// 別の端末で発行されたコードを貼っても共有先が差し替わらないよう、このタブの秘密値に結びつける。
export async function connectRemoteLinks(server: string, language?: Language) {
  const origin = remoteOrigin(server);
  const storage = remoteKey + ':' + origin;
  const verifier = sessionStorage.getItem(storage) ?? base64url(crypto.getRandomValues(new Uint8Array(32)));
  sessionStorage.setItem(storage, secret(verifier));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = base64url(new Uint8Array(hash));
  const query = new URLSearchParams({ challenge });
  if (language) query.set('lang', language);
  const returnTo = pairingReturnTarget(origin);
  if (returnTo) query.set('returnTo', returnTo);
  return {
    google: origin + '/connect/google?' + query,
    dropbox: origin + '/connect/dropbox?' + query,
    ...(returnTo && { returnTo }),
  };
}

export class DropboxStorageFull extends Error {}

// この端末に残すのは失敗の種類かHTTPステータスだけ。応答本文・例外文・接続先を含めない。
export type PublisherIssue =
  | number
  | 'connect-timeout'
  | 'timeout'
  | 'network'
  | 'request'
  | 'response'
  | 'dropbox'
  | 'size'
  | 'storage';

export class PublisherFailure extends Error {
  constructor(
    readonly reason: PublisherIssue,
    readonly retryPart = false,
  ) {
    super('MCP connection failed');
  }
}

export function publisherIssue(error: unknown): PublisherIssue | undefined {
  if (error instanceof PublisherFailure) return error.reason;
  if (error instanceof DropboxStorageFull) return 'dropbox';
  if (error instanceof RangeError) return 'size';
  if (error instanceof DOMException && error.name === 'QuotaExceededError') return 'storage';
}

function transportFailure(error: unknown) {
  // 端末側が明示した通信断とfetchの通信断だけ、分割送信中の1件を再試行できる。
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  if (code === 'MCP_CONNECT_TIMEOUT') return new PublisherFailure('connect-timeout');
  if (code === 'MCP_TIMEOUT') return new PublisherFailure('timeout');
  if (code === 'MCP_NETWORK') return new PublisherFailure('network', true);
  if (error instanceof Error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') return new PublisherFailure('timeout');
    if (error.message === 'Invalid MCP response') return new PublisherFailure('response');
    if (error.message === 'Invalid MCP request' || error.message === 'App page required')
      return new PublisherFailure('request');
  }
  return new PublisherFailure('network', error instanceof TypeError);
}

// 認証情報をクエリー・リダイレクト・Cookie に渡さない。失敗時の応答本文も画面に出さない。
export async function send(
  origin: string,
  action: string,
  body: string,
  token?: string,
  upload?: string,
  reuse = false,
) {
  const response = await publishRequest(remoteOrigin(origin), {
    action,
    body,
    token: token === undefined ? undefined : secret(token),
    upload: upload === undefined ? undefined : secret(upload),
    reuse: reuse && action === 'split-start',
  }).catch((error) => {
    throw transportFailure(error);
  });
  // 共有データの保存先が容量不足の場合だけ、接続の失敗と区別する。
  if (response.status === 507 && (action === 'publish' || action.startsWith('split-')))
    throw new DropboxStorageFull();
  if (!response.ok) throw new PublisherFailure(response.status || 'network');
  const result: unknown = await response.json().catch(() => undefined);
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw new PublisherFailure('response');
  return result as Record<string, unknown>;
}

export async function command(
  entry: RemotePublisher,
  action: string,
  body = '{}',
  upload?: string,
  reuse = false,
) {
  const result = await send(entry.origin, action, body, secret(entry.token), upload, reuse);
  if (result.ok !== true) throw new PublisherFailure('response');
  return result;
}

function view(entry: RemotePublisher) {
  const ops = automaticOps(entry);
  return {
    origin: entry.origin,
    key: entry.inbox.key,
    allowed: entry.inbox.allowed,
    ...entry.state,
    ...(entry.inbox.receivedAt && { receivedAt: entry.inbox.receivedAt }),
    ...(entry.inbox.recent && { appliedAt: entry.inbox.recent.at }),
    ...(entry.inbox.receiveFailed && { receiveFailed: entry.inbox.receiveFailed }),
    ...(ops.length > 0 && { automaticOps: ops }),
  };
}

export async function remoteState() {
  const entry = await getMeta<RemotePublisher>(remoteKey);
  if (entry) return view(entry);
}

export function activeSharing({ state }: RemotePublisher) {
  return !state.paused && !state.problem && !state.unverified && sharingExpiresAt(state) > Date.now();
}

export async function requireEntry(id: string, active = true) {
  const entry = await getMeta<RemotePublisher>(remoteKey);
  if (!entry || entry.inbox.key !== id || (active && !activeSharing(entry)))
    throw new Error('MCP not active');
  return entry;
}

export type RemoteView = NonNullable<Awaited<ReturnType<typeof remoteState>>>;
