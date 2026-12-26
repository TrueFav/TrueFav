import { hasMobilePublisher, officialServer, pairingReturnTarget, publishRequest } from './mcp-publisher';
import { matchesRemoteCard } from './mcp-scope';
import type { Favorite } from './types';
import { artworkSharingId, changeArtworkGrants, phixivAvailable, validArtworkId } from './phixiv';
import { approveBatch, type BatchProgress } from './mcp-batch';
import { prepareRemoteIndex, type RemoteScope } from './mcp-remote-index';
import { prepareSplitIndex, splitDigest, type SplitOptions } from './mcp-split';
import { preparePagedIndex } from './mcp-paged';
import { shareDaysOptions, sharingExpiresAt, type ShareDays } from './mcp-duration';
import type { Language } from './i18n';
import { parseMcpRequest, type McpRequest, type WriteOp } from './mcp-request';
import { commitMcpRequest, getMeta, setMeta, readBackupBatch } from './repository';
import { normalizeTags } from './validation';
import { automaticOps, supportedAutoOps, type AutoOp, type AutoPolicy } from './mcp-auto';
import { inProfile } from './profile-context';
import { registerSyncInput } from './sync-input';
export { supportedAutoOps, type AutoOp } from './mcp-auto';

const key = 'truefav-mcp-remote';
const day = 86_400_000;
const operations: WriteOp[] = ['bookmark', 'note', 'tags', 'append', 'replace'];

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
    unverified: boolean;
  };
  inbox: {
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

function isSecret(value: unknown): value is string {
  return typeof value === 'string' && /^[\w-]{43}$/.test(value);
}

function secret(value: unknown) {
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
  const storage = key + ':' + origin;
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

function scope(input: RemoteScope): RemoteScope {
  const tag = input.all === true ? '' : normalizeTags([input.tag])[0];
  if (
    (input.all === true ? input.tag !== '' : input.all !== undefined || !tag) ||
    typeof input.files !== 'boolean' ||
    typeof input.memos !== 'boolean' ||
    (input.phixiv !== undefined && input.phixiv !== true) ||
    (input.phixivImages !== undefined && (input.phixivImages !== true || !input.phixiv)) ||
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
    ...(input.phixiv === true && { phixiv: true as const }),
    ...(input.phixivImages === true && { phixivImages: true as const }),
    allowed: [...new Set(input.allowed)],
  };
}

// 認証情報をクエリー・リダイレクト・Cookie に渡さない。失敗時の応答本文も画面に出さない。
async function send(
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
  });
  // 共有データの保存先が容量不足の場合だけ、接続の失敗と区別する。
  if (response.status === 507 && (action === 'publish' || action.startsWith('split-')))
    throw new DropboxStorageFull();
  if (!response.ok) throw new Error('MCP connection failed');
  return (await response.json()) as Record<string, unknown>;
}

async function command(entry: RemotePublisher, action: string, body = '{}', upload?: string, reuse = false) {
  const result = await send(entry.origin, action, body, secret(entry.token), upload, reuse);
  if (result.ok !== true) throw new Error('MCP command failed');
  return result;
}

function view(entry: RemotePublisher) {
  const ops = automaticOps(entry);
  return {
    origin: entry.origin,
    key: entry.inbox.key,
    allowed: entry.inbox.allowed,
    ...entry.state,
    ...(ops.length > 0 && { automaticOps: ops }),
  };
}

export async function remoteState() {
  const entry = await getMeta<RemotePublisher>(key);
  if (entry) return view(entry);
}

function activeSharing({ state }: RemotePublisher) {
  return !state.paused && !state.problem && !state.unverified && sharingExpiresAt(state) > Date.now();
}

async function requireEntry(id: string, active = true) {
  const entry = await getMeta<RemotePublisher>(key);
  if (!entry || entry.inbox.key !== id || (active && !activeSharing(entry)))
    throw new Error('MCP not active');
  return entry;
}

type PreparedSplit = Awaited<ReturnType<typeof preparePagedIndex>>;
type Prepared = Awaited<ReturnType<typeof prepareRemoteIndex>> | PreparedSplit;

function prepare(
  scope: RemoteScope,
  split?: SplitOptions,
  compact = false,
  boundaries?: string[],
  paged = false,
  grants?: string[],
): Promise<Prepared> {
  // 許可IDの一覧は端末から出さない。個別許可のない旧設定からの更新では、
  // 旧サーバーが全作品のリンクを生成しないよう、従来のフラグも送らない。
  const ids = scope.phixiv && phixivAvailable && Array.isArray(grants) ? grants.filter(validArtworkId) : [];
  const wire = { ...scope };
  if (!ids.length) {
    delete wire.phixiv;
    delete wire.phixivImages;
  }
  if (split && paged) return preparePagedIndex(wire, split, undefined, boundaries, ids);
  return split === undefined
    ? prepareRemoteIndex(wire, ids)
    : prepareSplitIndex(wire, split, undefined, compact, boundaries, ids);
}

async function publishParts(entry: RemotePublisher, result: PreparedSplit) {
  const { state, reusableParts } = entry;
  const files =
    'files' in result
      ? result.files
      : result.parts.map((text, slot) => ({ slot, text, hash: result.hashes[slot] }));
  // 「今すぐ更新」は必ず索引と期限を更新する。前回失敗時の復旧では詳細も全件送り直す。
  const reuse = !state.problem && !state.unverified && !!reusableParts?.length;
  const started = await command(entry, 'split-start', result.text, undefined, reuse);
  const proof = secret(started.upload);
  // サーバー・端末の双方で前回完了分と一致する番号だけを省く。
  const skip = new Set(reuse && Array.isArray(started.reuse) ? started.reuse : []);
  const hashes: string[] = [];
  for (const { slot, text, hash } of files) {
    hashes[slot] = hash;
    if (skip.has(slot) && hash === reusableParts?.[slot]) continue;
    // 応答を受け取れなかった番号だけを、同じ転送コードで1回再試行する。
    // HTTPエラー・容量不足・時間切れや、開始・確定の操作は自動再送しない。
    const sendPart = () => command(entry, 'split-part/' + slot, text, proof);
    try {
      await sendPart();
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 300));
      await sendPart();
    }
  }
  await command(entry, 'split-finish', '{}', proof);
  if (reusableParts) entry.reusableParts = hashes;
}

export function detailUsage(parts: string[]) {
  const encoder = new TextEncoder();
  const sizes = parts.map((part) => encoder.encode(part).byteLength);
  return {
    detailBytes: sizes.reduce((total, bytes) => total + bytes, 0),
    largestPartBytes: Math.max(0, ...sizes),
    detailParts: parts.length,
  };
}

async function publish(entry: RemotePublisher, force: boolean, prepared?: Prepared) {
  const state = entry.state;
  if (state.paused) return;
  try {
    const result =
      prepared ??
      (await prepare(
        scope({ ...state, allowed: entry.inbox.allowed }),
        state.split,
        entry.compact,
        entry.boundaries,
        entry.paged,
        state.artworkGrants,
      ));
    const { text: body, count, total } = result;
    const stats = {
      sharedCount: count,
      totalCount: total,
      sharedBytes: 'indexBytes' in result ? result.indexBytes : new TextEncoder().encode(body).byteLength,
      indexPages: 'pages' in result ? result.pages.length : undefined,
      catalogBytes: 'pages' in result ? new TextEncoder().encode(body).byteLength : undefined,
      ...('parts' in result && detailUsage(result.parts)),
    };
    // 分割時は各詳細ファイルのハッシュも索引に含む。抜粋の外だけが変わっても更新する。
    const digest = await splitDigest(body);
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
        state.largestPartBytes !== stats.largestPartBytes ||
        state.sharedCount !== count
      ) {
        Object.assign(state, stats);
        await setMeta(key, entry);
      }
      return;
    }
    if (entry.settingChange) {
      // 期間の変更で古い索引が復活しないよう、先に旧共有と未使用の招待だけを停止する。
      // 応答を失った場合も、同じ設定で再実行できる。発行済みのOAuth認可は維持する。
      const shareDays = state.shareDays ?? 7;
      const confirmed = await command(entry, 'settings', JSON.stringify({ shareDays }));
      if (confirmed.shareDays !== shareDays) throw new UnsupportedSettingsChange();
    }
    if ('parts' in result) {
      await publishParts(entry, result);
      if (entry.compact) entry.boundaries = result.boundaries;
    } else await command(entry, 'publish', body);
    delete entry.settingChange;
    Object.assign(state, { ...stats, updatedAt: Date.now(), digest, problem: false, unverified: false });
    await setMeta(key, entry);
  } catch (error) {
    state.problem = true;
    // 容量超過などで新しい索引を送れないときも、以前の内容へのアクセスは止める。
    // 通信自体が失敗した場合は、古い共有が残り得ることを設定画面で案内する。
    if (state.updatedAt || state.split || entry.settingChange)
      await command(entry, 'suspend').catch(() => undefined);
    await setMeta(key, entry);
    throw error;
  }
}

export class UnsupportedSharingPeriod extends Error {}
export class UnsupportedSplit extends Error {}
export class UnsupportedPhixiv extends Error {}
export class DropboxStorageFull extends Error {}
export class UnsupportedPhixivImages extends Error {}
export class UnsupportedSettingsChange extends Error {}
export class StaleRemoteSettings extends Error {}
export class PendingRemoteRequests extends Error {}
export class AutoApplyUnavailable extends Error {}

// 初回と変更の両方で、新しい形式を送る前に接続先の対応を確認する。
async function prepareSharing(
  origin: string,
  input: RemoteScope,
  shareDays: ShareDays,
  split: SplitOptions | undefined,
  changing = false,
  artworkGrants?: string[],
) {
  if (input.phixiv && !phixivAvailable) throw new UnsupportedPhixiv();
  if (!shareDaysOptions.includes(shareDays)) throw new UnsupportedSharingPeriod();
  const selected = scope(input);
  let compact = false;
  let paged = false;
  let reuse = false;
  if (changing || shareDays !== 7 || split || selected.phixiv) {
    const supported = await send(origin, 'capabilities', '{}').catch(() => undefined);
    if (changing && supported?.settings !== true) throw new UnsupportedSettingsChange();
    if (selected.phixiv && (supported?.phixiv !== true || supported.phixivPerWork !== true))
      throw new UnsupportedPhixiv();
    if (selected.phixivImages && supported?.phixivImages !== true) throw new UnsupportedPhixivImages();
    if (split && supported?.split !== 2) throw new UnsupportedSplit();
    compact = !!split && supported?.compact === true;
    paged = compact && supported?.paged === true;
    reuse = !!split && supported?.reuse === true;
    if (shareDays !== 7 && (!Array.isArray(supported?.shareDays) || !supported.shareDays.includes(shareDays)))
      throw new UnsupportedSharingPeriod();
  }
  const body = await prepare(selected, split, compact, undefined, paged, artworkGrants);
  const { allowed, ...options } = selected;
  return {
    body,
    allowed,
    options,
    transport: {
      ...(compact && { compact: true as const }),
      ...(paged && { paged: true as const }),
      ...(reuse && { reusableParts: [] as string[] }),
    },
  };
}

type RemoteView = NonNullable<Awaited<ReturnType<typeof remoteState>>>;

// 確認時に見ていた接続・設定・作品に対してだけ許可を追加する。
// 取り消しは更新エラー中も受け付け、再送時にも端末側の取り消しを優先する。
export function setRemoteArtworkGrant(current: RemoteView, post: Favorite, permitted: boolean) {
  return exclusive(async () => {
    const entry = await requireEntry(current.key, permitted);
    const { state } = entry;
    const id = artworkSharingId(post);
    if (
      !id ||
      state.paused ||
      !state.phixiv ||
      entry.origin !== current.origin ||
      state.settingsRevision !== current.settingsRevision
    )
      throw new StaleRemoteSettings();
    if (permitted) {
      const supported = await send(entry.origin, 'capabilities', '{}');
      if (!phixivAvailable || supported.phixivPerWork !== true || supported.phixiv !== true)
        throw new UnsupportedPhixiv();
      if (state.phixivImages && supported.phixivImages !== true) throw new UnsupportedPhixivImages();
      const { entries } = await readBackupBatch(IDBKeyRange.only(post.id), {
        articles: false,
        project: (saved) => saved,
      });
      const saved = entries[0]?.post;
      if (
        !saved ||
        saved.updatedAt !== post.updatedAt ||
        artworkSharingId(saved) !== id ||
        !matchesRemoteCard(saved, state)
      )
        throw new StaleRemoteSettings();
    }
    state.artworkGrants = changeArtworkGrants(state, id, permitted);
    state.settingsRevision = crypto.randomUUID();
    state.unverified = true;
    await setMeta(key, entry);
    await publish(entry, true);
  });
}

// 新しい設定で索引全体を用意できた時だけ、端末に希望した設定を確定して再送する。
// 旧設定との混在を避けるため分割ファイルの再利用情報や容量統計は持ち越さない。
export function changeRemoteSettings(
  current: RemoteView,
  input: RemoteScope,
  shareDays: ShareDays,
  details?: SplitOptions,
  auto: readonly AutoOp[] = [],
) {
  const split = details === undefined ? undefined : { ...details };
  const requested = requestedAutoOps(auto, input);
  return exclusive(async () => {
    const old = await requireEntry(current.key, false);
    if (
      old.state.paused ||
      old.origin !== current.origin ||
      old.state.settingsRevision !== current.settingsRevision
    )
      throw new StaleRemoteSettings();
    const previous = old.state;
    const artworkGrants =
      previous.phixiv &&
      input.phixiv &&
      previous.phixivImages === input.phixivImages &&
      previous.all === input.all &&
      previous.tag === input.tag
        ? previous.artworkGrants
        : undefined;
    const { body, allowed, options, transport } = await prepareSharing(
      old.origin,
      input,
      shareDays,
      split,
      true,
      artworkGrants,
    );
    if (
      old.inbox.allowed.some((op) => !allowed.includes(op)) &&
      !old.state.problem &&
      !old.state.unverified &&
      sharingExpiresAt(old.state) > Date.now()
    ) {
      const waiting = await pending(old);
      if (waiting.some((row) => !allowed.includes(row.op) && !old.inbox.done.includes(row.requestId)))
        throw new PendingRemoteRequests();
    }
    const entry: RemotePublisher = {
      origin: old.origin,
      token: old.token,
      ...transport,
      settingChange: true,
      state: {
        ...options,
        shareDays,
        ...(split && { split }),
        ...(artworkGrants && { artworkGrants }),
        settingsRevision: crypto.randomUUID(),
        updatedAt: old.state.updatedAt,
        digest: '',
        paused: false,
        problem: false,
        unverified: true,
      },
      inbox: { key: old.inbox.key, automatic: false, done: old.inbox.done, allowed },
    };
    await setMeta(key, entry);
    await publish(entry, true, body);
    await enableOnConnection(entry, requested);
  });
}

export function pairRemote(
  server: string,
  code: string,
  input: RemoteScope,
  shareDays: ShareDays = 7,
  details?: SplitOptions,
  auto: readonly AutoOp[] = [],
) {
  const split = details === undefined ? undefined : { ...details };
  const requested = requestedAutoOps(auto, input);
  return exclusive(async () => {
    if (input.phixiv && !phixivAvailable) throw new UnsupportedPhixiv();
    if (await getMeta(key)) throw new Error('MCP already connected');
    const origin = remoteOrigin(server);
    const storage = key + ':' + origin;
    const verifier = secret(sessionStorage.getItem(storage));
    const credentials = { code: secret(code.trim()), verifier };
    const { allowed, options, body, transport } = await prepareSharing(origin, input, shareDays, split);
    const response =
      shareDays === 7
        ? await send(origin, 'pair', JSON.stringify(credentials))
        : await send(origin, 'pair-extended', JSON.stringify({ ...credentials, shareDays }));
    if (shareDays !== 7 && response.shareDays !== shareDays) throw new UnsupportedSharingPeriod();
    const entry: RemotePublisher = {
      origin,
      token: secret(response.token),
      ...transport,
      state: {
        ...options,
        shareDays,
        ...(split && { split }),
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
    await enableOnConnection(entry, requested);
  });
}

export function refreshRemote(id?: string, force = !!id) {
  return exclusive(async () => {
    const entry = id ? await requireEntry(id, false) : await getMeta<RemotePublisher>(key);
    if (id && entry?.state.paused) throw new Error('MCP not active');
    if (entry) await publish(entry, force);
  });
}

function requestedAutoOps(ops: readonly AutoOp[], scope: Pick<RemoteScope, 'allowed' | 'memos'>) {
  const requested = [...new Set(ops)];
  const permitted = supportedAutoOps(scope.allowed);
  if (requested.some((op) => !permitted.includes(op) || (op === 'check' && !scope.memos)))
    throw new Error('Operation not permitted');
  return requested;
}

// 接続が完了した時点より前の変更を、自動反映の対象に繰り上げない。
async function enableOnConnection(entry: RemotePublisher, requested: AutoOp[]) {
  if (!requested.length) return;
  try {
    await saveAutoPolicy(entry, requested);
  } catch {
    // 既に共有は始まっているので、再接続を促さず自動反映だけをオフにして知らせる。
    throw new AutoApplyUnavailable();
  }
}

async function saveAutoPolicy(entry: RemotePublisher, requested: AutoOp[]) {
  const current = automaticOps(entry);
  const policy: AutoPolicy = {};
  let since = 0;
  if (requested.some((op) => !current.includes(op))) {
    if (!activeSharing(entry) || entry.settingChange || inProfile()) throw new Error('MCP not active');
    const { serverTime } = await send(entry.origin, 'pending', '{"clock":true}', entry.token);
    if (
      typeof serverTime !== 'number' ||
      !Number.isSafeInteger(serverTime) ||
      serverTime <= 0 ||
      !activeSharing(entry) ||
      inProfile()
    )
      throw new AutoApplyUnavailable();
    since = serverTime;
  }
  for (const op of requested) policy[op] = current.includes(op) ? entry.inbox.autoApply![op] : since;
  if (requested.length) {
    entry.inbox.autoApply = policy;
    entry.inbox.autoRevision = crypto.randomUUID();
  } else {
    delete entry.inbox.autoApply;
    delete entry.inbox.autoRevision;
  }
  await setMeta(key, entry);
}

// 自動反映はこの端末・この接続専用。オフにするだけなら通信の復旧を待たない。
export function setRemoteAutoApply(id: string, ops: readonly AutoOp[], expected?: RemoteView) {
  const requested = [...new Set(ops)];
  return exclusive(async () => {
    const entry = await requireEntry(id, false);
    const current = automaticOps(entry);
    if (
      inProfile() ||
      (expected &&
        (expected.key !== id ||
          expected.settingsRevision !== entry.state.settingsRevision ||
          (expected.automaticOps ?? []).join() !== current.join()))
    )
      throw new StaleRemoteSettings();
    await saveAutoPolicy(
      entry,
      requestedAutoOps(requested, { allowed: entry.inbox.allowed, memos: entry.state.memos }),
    );
  });
}

// 通知だけの許可を、自動反映や処理済みファイルの削除には使わない。
export interface BackgroundDelivery {
  connection: string;
  authorized: () => Promise<boolean>;
  post?: (token: string, id?: string) => Promise<{ status: number; body: string }>;
  onReview?: (ids: string[]) => void;
}
type ReviewAlert = (count: number, ids: string[], connection: string) => void;

async function fingerprints(connection: string, rows: McpRequest[]) {
  return (await Promise.all(rows.map((row) => splitDigest(connection + ':' + row.requestId)))).sort();
}

const connectionId = (entry: RemotePublisher) => splitDigest('truefav:notification:inbox:' + entry.inbox.key);

// Androidの非表示画面には、公式接続への検証付きの受信と処理済み1件の削除だけを渡す。
async function deliveryRequest(entry: RemotePublisher, background?: BackgroundDelivery, id?: string) {
  if (background?.post) {
    const response = await background.post(secret(entry.token), id);
    if (response.status !== 200 || typeof response.body !== 'string')
      throw new Error('MCP connection failed');
    const data = JSON.parse(response.body);
    if (id && data.ok !== true) throw new Error('MCP command failed');
    return data as Record<string, unknown>;
  }
  if (background && !hasMobilePublisher()) throw new Error('Mobile publisher unavailable');
  return id ? remove(entry, id) : send(entry.origin, 'pending', '{"verify":true}', entry.token);
}

export function receiveRemoteAuto(
  ready: () => boolean,
  background?: BackgroundDelivery,
  onReview?: ReviewAlert,
) {
  return exclusive(async () => {
    if (inProfile() || !ready()) return 0;
    const current = background ? await notificationEntry() : undefined;
    if (background && (!current || current.connection !== background.connection)) return 0;
    const entry = current?.entry ?? (await getMeta<RemotePublisher>(key));
    if (!entry || !activeSharing(entry) || entry.settingChange || !automaticOps(entry).length) return 0;
    const canRun = () => !inProfile() && ready() && activeSharing(entry);
    const authorized = async () => canRun() && (!background || (await background.authorized())) && canRun();
    if (!(await authorized())) return 0;
    const { rows, verified, serverTime } = await deliveryRequest(entry, background);
    if (!(await authorized())) return 0;

    // 旧版・照合できない変更は確認画面に残す。チェックの変更だけは本文の差分も照合する。
    const changes = parsePending(rows);
    const delivery = {
      verified: new Set<string>(Array.isArray(verified) ? verified : []),
      serverTime: typeof serverTime === 'number' ? serverTime : 0,
      canRun,
    };
    const waiting: McpRequest[] = [];
    const done = new Set(entry.inbox.done);
    let applied = 0;
    for (const row of changes) {
      if (!(await authorized())) return applied;
      if (!done.has(row.requestId)) {
        if (!entry.inbox.allowed.includes(row.op)) continue;
        if (!delivery.verified.has(row.requestId)) {
          waiting.push(row);
          continue;
        }
        const result = await commitMcpRequest(entry.inbox.key, row, 'auto', 'remote', undefined, delivery);
        if (result === 'conflict') {
          waiting.push(row);
          continue;
        }
        if (result === 'applied') applied++;
      }
      // 保存と同じ取引に処理済み番号を記録している。通信が途切れたら次回は削除だけを再試行。
      if (!(await authorized())) return applied;
      await deliveryRequest(entry, background, row.requestId).catch(() => {});
    }
    if (background?.onReview || onReview) {
      const connection = current?.connection ?? (await connectionId(entry));
      const ids = await fingerprints(connection, waiting);
      if (await authorized()) {
        background?.onReview?.(ids);
        onReview?.(ids.length, ids, connection);
      }
    }
    return applied;
  });
}

// 一覧を表示中は通常の同期で取り込む。同期しない人にも起動・復帰と1分ごとの確認を残す。
export function startRemoteAutoApply(
  onApplied?: (n: number) => void,
  ready: () => boolean = () => true,
  onReview?: ReviewAlert,
  canSync = ready,
) {
  let stopped = false;
  let busy: Promise<void> | undefined;
  let previousReview = '';
  let lastSync = 0;
  const visible = () => !stopped && document.visibilityState === 'visible';
  function review(count: number, ids: string[], connection: string) {
    const marker = connection + ':' + ids.join(',');
    if (marker === previousReview) return;
    previousReview = marker;
    onReview?.(count, ids, connection);
  }
  async function check(active?: () => boolean) {
    const canRun = () => visible() && (active ? active() && canSync() : ready());
    if (!canRun()) return;
    if (active) lastSync = Date.now();
    if (busy) return busy;
    busy = receiveRemoteAuto(canRun, undefined, onReview ? review : undefined)
      .then((count) => {
        if (count && !stopped) onApplied?.(count);
      })
      .catch(() => {
        // 接続先が応答しなくても通常同期は継続し、未取得分は次回に残す。
      })
      .finally(() => {
        busy = undefined;
      });
    return busy;
  }
  const unregister = registerSyncInput(check);
  const resume = () => void check();
  const timer = setInterval(() => {
    if (!lastSync || Date.now() - lastSync >= 55_000) resume();
  }, 60_000);
  document.addEventListener('visibilitychange', resume);
  resume();
  return () => {
    stopped = true;
    unregister();
    clearInterval(timer);
    document.removeEventListener('visibilitychange', resume);
  };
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
  return parsePending(rows);
}

function parsePending(rows: unknown) {
  if (!Array.isArray(rows) || rows.length > 20) throw new Error('Invalid inbox');
  const seen = new Set<string>();
  return rows.map((value) => {
    const row = parseMcpRequest(value);
    if (seen.has(row.requestId)) throw new Error('Duplicate request');
    seen.add(row.requestId);
    return row;
  });
}

// 接続ごとに生成した受信箱の識別子だけを使う。認証情報や共有内容を通知の記録に含めない。
async function notificationEntry() {
  const entry = await getMeta<RemotePublisher>(key);
  if (
    !entry ||
    entry.origin !== officialServer ||
    !isSecret(entry.token) ||
    entry.settingChange ||
    !Number.isFinite(entry.state?.updatedAt) ||
    !activeSharing(entry) ||
    !entry.inbox?.key ||
    entry.inbox.automatic !== false ||
    !Array.isArray(entry.inbox.done) ||
    !Array.isArray(entry.inbox.allowed) ||
    !entry.inbox.allowed.some((op) => operations.includes(op))
  )
    return;
  const connection = await connectionId(entry);
  return { entry, connection };
}

export async function remoteNotificationConnection() {
  return (await notificationEntry())?.connection;
}

// 通知用の識別子と区別する。自動反映を同じ操作で再設定しても以前の端末許可を再利用しない。
export async function remoteAutoScope() {
  if (inProfile()) return;
  const current = await notificationEntry();
  if (!current || !automaticOps(current.entry).length) return;
  const { entry, connection } = current;
  const scope = await splitDigest(
    JSON.stringify([
      'truefav:background-apply',
      connection,
      entry.state.settingsRevision,
      entry.inbox.autoRevision,
      entry.inbox.autoApply,
    ]),
  );
  if (!inProfile()) return { connection, scope };
}

type BackgroundInbox = (token: string) => Promise<{ status: number; body: string }>;

// 通常の確認操作と違い、処理済みでもクラウド側の依頼を削除しない。通知のための再共有も行わない。
export function remotePendingFingerprints(
  connection: string,
  authorized: () => Promise<boolean>,
  background?: BackgroundInbox,
) {
  return exclusive(async () => {
    const current = await notificationEntry();
    if (!current || current.connection !== connection) throw new Error('MCP not active');
    // 共有処理の完了を待つ間にも端末の通知許可や接続ごとの同意は変わる。
    if (!(await authorized())) throw new Error('Notification check disabled');

    let requests: McpRequest[];
    if (background) {
      const response = await background(secret(current.entry.token));
      if (response.status !== 200 || typeof response.body !== 'string')
        throw new Error('MCP connection failed');
      requests = parsePending(JSON.parse(response.body).rows);
    } else {
      if (!hasMobilePublisher()) throw new Error('Mobile publisher unavailable');
      requests = await pending(current.entry);
    }

    // 通信中の期限切れや解除、完了済みの依頼を新着として扱わない。
    const latest = await notificationEntry();
    if (!latest || latest.connection !== connection) throw new Error('MCP not active');
    const { allowed, done } = latest.entry.inbox;
    const waiting = requests.filter((row) => allowed.includes(row.op) && !done.includes(row.requestId));
    return fingerprints(connection, waiting);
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
