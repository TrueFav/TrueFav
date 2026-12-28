import { hasMobilePublisher, officialServer } from './mcp-publisher';
import { approveBatch, type BatchProgress } from './mcp-batch';
import { memoBaseDigest, splitDigest } from './mcp-split';
import { parseRemoteRequest, type McpRequest } from './mcp-request';
import { acceptsRemoteDelivery, remotePermissions } from './mcp-remote-permissions';
import { commitMcpRequest, getMeta, readBackupBatch, setMeta } from './repository';
import { automaticOps, startAllowedOperations, supportedAutoOps } from './mcp-auto';
import { sharingExpiresAt } from './mcp-duration';
import { inProfile } from './profile-context';
import { registerSyncInput } from './sync-input';
import { finishDelivery, markReceiveError, type ReportBridge } from './mcp-delivery';
import type { ChangeReview, ReviewReason } from './mcp-results';
import {
  remoteKey,
  type RemotePublisher,
  exclusive,
  isSecret,
  secret,
  send,
  command,
  activeSharing,
  requireEntry,
} from './mcp-remote-connection';

// 通知だけの許可を、自動反映や処理済みファイルの削除には使わない。
export interface BackgroundDelivery {
  connection: string;
  authorized: () => Promise<boolean>;
  post?: (token: string, id?: string) => Promise<{ status: number; body: string }>;
  report?: ReportBridge;
  onReview?: (ids: string[]) => void;
}
type ReviewAlert = (count: number, ids: string[], connection: string) => void;

async function fingerprints(connection: string, rows: McpRequest[]) {
  return (await Promise.all(rows.map((row) => splitDigest(connection + ':' + row.requestId)))).sort();
}

export const connectionId = (entry: RemotePublisher) =>
  splitDigest('truefav:notification:inbox:' + entry.inbox.key);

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

// 本文の照合は非同期なので書き込み取引の前に行い、取引内で同じ原文かもう一度調べる。
// チェック変更も本文置換も、版情報がない旧形式は取引内で保留する。
async function matchReadVersion(row: McpRequest, versions: unknown) {
  if (
    row.op !== 'replace' ||
    !versions ||
    typeof versions !== 'object' ||
    !Object.hasOwn(versions, row.requestId)
  )
    return;
  const digest = (versions as Record<string, unknown>)[row.requestId];
  if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) return false;
  const { entries } = await readBackupBatch(IDBKeyRange.only(row.id), {
    articles: false,
    project: (post) => post,
  });
  const post = entries[0]?.post;
  if (!post || post.updatedAt !== row.base) return false;
  const memo = post.memo ?? '';
  if ((await memoBaseDigest(row.requestId, memo)) !== digest) return false;
  return { requestId: row.requestId, memo };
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
    const entry = current?.entry ?? (await getMeta<RemotePublisher>(remoteKey));
    if (!entry || !activeSharing(entry) || entry.settingChange || entry.inbox.automatic !== false) return 0;
    if (!supportedAutoOps(entry.inbox.allowed, entry.state.memos).length) return 0;
    if (background && !automaticOps(entry).length) return 0;
    const canRun = () => !inProfile() && ready() && activeSharing(entry);
    const authorized = async () => canRun() && (!background || (await background.authorized())) && canRun();
    if (!(await authorized())) return 0;
    let response: Record<string, unknown>;
    let changes: McpRequest[];
    try {
      response = await deliveryRequest(entry, background);
      changes = parsePending(response.rows);
    } catch (error) {
      if (await authorized()) await markReceiveError(entry.inbox.key);
      throw error;
    }
    const { verified, versionVerified, serverTime, supportsStatus } = response;
    if (!(await authorized())) return 0;

    // 旧接続の移行は前面での初回受信時だけ。受信済みの変更は開始時刻より後にならない。
    if (!background && Array.isArray(verified) && startAllowedOperations(entry, serverTime)) {
      await setMeta(remoteKey, entry);
      if (!canRun()) return 0;
    }
    if (!automaticOps(entry).length) return 0;
    const delivery = {
      verified: new Set<string>(Array.isArray(verified) ? verified : []),
      serverTime: typeof serverTime === 'number' ? serverTime : 0,
      canRun,
    };
    const waiting: McpRequest[] = [];
    const reviews: ChangeReview[] = [];
    const finished: string[] = [];
    function hold(row: McpRequest, reason: ReviewReason) {
      waiting.push(row);
      reviews.push({ requestId: row.requestId, reason });
    }
    const done = new Set(entry.inbox.done);
    let applied = 0;
    for (const row of changes) {
      if (!(await authorized())) return applied;
      if (!done.has(row.requestId)) {
        if (!acceptsRemoteDelivery(entry.inbox.allowed, row.op)) continue;
        if (!delivery.verified.has(row.requestId)) {
          hold(row, 'unverified');
          continue;
        }
        const matchedMemo = await matchReadVersion(row, versionVerified);
        if (matchedMemo === false) {
          hold(row, 'conflict');
          continue;
        }
        if (matchedMemo && !(await authorized())) return applied;
        let reason: ReviewReason = 'conflict';
        const result = await commitMcpRequest(entry.inbox.key, row, 'auto', 'remote', undefined, {
          ...delivery,
          matchedMemo,
          onHold: (why) => {
            reason = why;
          },
        });
        if (result === 'conflict') {
          hold(row, reason);
          continue;
        }
        if (result === 'applied') applied++;
      }
      finished.push(row.requestId);
    }
    if (!(await authorized())) return applied;
    try {
      await finishDelivery(
        entry.inbox.key,
        finished,
        {
          supported: supportsStatus === true,
          authorized,
          report: background?.report,
          background: !!background?.post,
          remove: (id) => deliveryRequest(entry, background, id),
        },
        reviews,
      );
    } catch {
      // 保存済みの件数を失わない。残った番号は次の同期でやり直す。
      if (await authorized()) await markReceiveError(entry.inbox.key);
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

async function pendingDelivery(entry: RemotePublisher, id?: string) {
  const { rows, supportsStatus } = await send(
    entry.origin,
    'pending',
    JSON.stringify({ id }),
    secret(entry.token),
  );
  return { rows: parsePending(rows), supported: supportsStatus === true };
}
export async function pending(entry: RemotePublisher, id?: string) {
  return (await pendingDelivery(entry, id)).rows;
}

function parsePending(rows: unknown) {
  if (!Array.isArray(rows) || rows.length > 20) throw new Error('Invalid inbox');
  const seen = new Set<string>();
  return rows.map((value) => {
    const row = parseRemoteRequest(value);
    if (seen.has(row.requestId)) throw new Error('Duplicate request');
    seen.add(row.requestId);
    return row;
  });
}

// 接続ごとに生成した受信箱の識別子だけを使う。認証情報や共有内容を通知の記録に含めない。
async function notificationEntry(includeInactive = false) {
  if (inProfile()) return;
  const entry = await getMeta<RemotePublisher>(remoteKey);
  if (
    !entry ||
    entry.origin !== officialServer ||
    !isSecret(entry.token) ||
    entry.state?.paused ||
    !Number.isFinite(entry.state?.updatedAt) ||
    (!includeInactive && (entry.settingChange || !activeSharing(entry))) ||
    !entry.inbox?.key ||
    entry.inbox.automatic !== false ||
    !Array.isArray(entry.inbox.done) ||
    !Array.isArray(entry.inbox.allowed) ||
    !entry.inbox.allowed.some((op) => remotePermissions.includes(op))
  )
    return;
  const connection = await connectionId(entry);
  return { entry, connection };
}

export async function remoteNotificationConnection() {
  return (await notificationEntry())?.connection;
}

// 期限切れの通知先が許可時と同じかだけを確認。通信には使用しない。
export async function remoteNoticeIdentity() {
  return (await notificationEntry(true))?.connection;
}

// 通知用の識別子と区別する。自動反映を同じ操作で再設定しても以前の端末許可を再利用しない。
function autoScopeDigest({ entry, connection }: { entry: RemotePublisher; connection: string }) {
  return splitDigest(
    JSON.stringify([
      'truefav:background-apply',
      connection,
      entry.state.settingsRevision,
      entry.inbox.autoRevision,
      entry.inbox.autoApply,
    ]),
  );
}

export async function remoteAutoScope() {
  const current = await notificationEntry();
  if (!current || !automaticOps(current.entry).length) return;
  const scope = await autoScopeDigest(current);
  if (!inProfile()) return { connection: current.connection, scope };
}

// 更新失敗でも、端末に残る許可が同一かだけは照合できる。新しい許可や受信には使わない。
export async function matchesFailedAutoScope(saved: string) {
  if (!saved) return false;
  const current = await notificationEntry(true);
  if (!current) return false;
  const { entry } = current;
  const { state, inbox } = entry;
  if (
    !state.problem ||
    state.unverified ||
    entry.settingChange ||
    state.problemReason === 401 ||
    state.problemReason === 403 ||
    sharingExpiresAt(state) <= Date.now()
  )
    return false;
  const count = automaticOps(entry).length;
  if (
    !count ||
    count !== Object.keys(inbox.autoApply ?? {}).length ||
    count !== supportedAutoOps(inbox.allowed, state.memos).length
  )
    return false;
  return (await autoScopeDigest(current)) === saved && !inProfile();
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
    const waiting = requests.filter(
      (row) => acceptsRemoteDelivery(allowed, row.op) && !done.includes(row.requestId),
    );
    return fingerprints(connection, waiting);
  });
}

function remove(entry: RemotePublisher, id: string) {
  return command(entry, 'remove', JSON.stringify({ id }));
}

async function finishManual(entry: RemotePublisher, ids: string[], supported: boolean) {
  try {
    await finishDelivery(entry.inbox.key, ids, { supported, remove: (id) => remove(entry, id) });
  } catch (error) {
    await markReceiveError(entry.inbox.key);
    throw error;
  }
}

export function inspectRemote(id: string) {
  return exclusive(async () => {
    const entry = await requireEntry(id);
    const waiting: McpRequest[] = [];
    // 反映後に通信が切れた場合は、カードを変更せずにクラウド側の受信箱だけ整理する。
    const done = new Set(entry.inbox.done);
    const { rows, supported } = await pendingDelivery(entry);
    const finished: string[] = [];
    for (const row of rows) {
      if (done.has(row.requestId)) finished.push(row.requestId);
      else waiting.push(row);
    }
    if (finished.length) await finishManual(entry, finished, supported);
    return waiting;
  });
}

export async function remoteReviewReasons(key: string) {
  return (await requireEntry(key)).inbox.reviews ?? [];
}

export function decideRemote(id: string, shown: McpRequest, approve: boolean, shareTag?: string) {
  return exclusive(async () => {
    const entry = await requireEntry(id);
    const { rows, supported } = await pendingDelivery(entry, shown.requestId);
    const row = rows.find((item) => item.requestId === shown.requestId);
    if (!row || JSON.stringify(row) !== JSON.stringify(shown)) return 'conflict';
    const result = await commitMcpRequest(id, row, approve ? 'approve' : 'dismiss', 'remote', shareTag);
    if (result !== 'conflict') await finishManual(entry, [row.requestId], supported);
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
        let supported = false;
        await work({
          read: async (requestId) => {
            const current = await pendingDelivery(entry, requestId);
            supported = current.supported;
            return current.rows.find((row) => row.requestId === requestId);
          },
          remove: (requestId) => finishManual(entry, [requestId], supported),
        });
      }),
    shareTags,
  );
}
