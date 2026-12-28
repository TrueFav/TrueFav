import { onlyChecklistChanges } from './markdown';
import type { RemotePublisher } from './mcp-remote';
import { allowsRemoteOperation, remotePermissions, type RemotePermission } from './mcp-remote-permissions';
import type { McpRequest } from './mcp-request';
import type { ReviewReason } from './mcp-results';

// チェックだけを許可していた端末で、過去の本文置換まで取り込まないように開始時刻を分ける。
export type AutoOp = RemotePermission;
export type AutoPolicy = Partial<Record<AutoOp, number>>;
export function supportedAutoOps(allowed: readonly RemotePermission[], memos: boolean) {
  return remotePermissions.filter(
    (op) => allowsRemoteOperation(allowed, op) && (memos || (op !== 'replace' && op !== 'check')),
  );
}

// 実際に変わる文字を見て自動反映の許可と履歴の表示を決める。送信側の自己申告は使わない。
export function changeOperation(change: McpRequest, currentMemo?: string): AutoOp {
  if ('lines' in change) return 'check';
  if (change.op === 'replace' && currentMemo && onlyChecklistChanges(currentMemo, change.memo))
    return 'check';
  return change.op;
}

export function automaticOps({ inbox, state }: RemotePublisher) {
  return supportedAutoOps(inbox.allowed, state.memos).filter((op) => {
    const since = inbox.autoApply?.[op];
    return typeof since === 'number' && Number.isSafeInteger(since) && since > 0;
  });
}

// 新規接続も旧設定の移行も同じ基準で開始する。既存の操作は未受信分を飛ばさない。
export function startAllowedOperations(entry: RemotePublisher, serverTime: unknown) {
  const current = automaticOps(entry);
  const allowed = supportedAutoOps(entry.inbox.allowed, entry.state.memos);
  if (current.length === allowed.length) return false;
  if (typeof serverTime !== 'number' || !Number.isSafeInteger(serverTime) || serverTime <= 0) return false;
  const policy: AutoPolicy = {};
  for (const op of allowed) policy[op] = current.includes(op) ? entry.inbox.autoApply![op] : serverTime;
  entry.inbox.autoApply = policy;
  // 以前のAndroidのバックグラウンド許可を、新たな種類の書き込みに使わない。
  entry.inbox.autoRevision = crypto.randomUUID();
  return true;
}

export type Delivery = {
  onHold?: (reason: ReviewReason) => void;
  verified: ReadonlySet<string>;
  matchedMemo?: { requestId: string; memo: string };
  serverTime: number;
  canRun: () => boolean;
};

// 取引内で読み直した設定と本文を使用する。古い依頼・時刻不明・検証できない依頼は保留。
export function automaticOperation(
  entry: RemotePublisher,
  change: McpRequest,
  currentMemo?: string,
  delivery?: Delivery,
): AutoOp | undefined {
  const hold = (reason: ReviewReason): undefined => {
    delivery?.onHold?.(reason);
    return undefined;
  };
  if (
    !delivery?.canRun() ||
    !delivery.verified.has(change.requestId) ||
    entry.settingChange ||
    entry.inbox.automatic !== false ||
    !Number.isSafeInteger(delivery.serverTime)
  )
    return hold('unverified');
  const op = changeOperation(change, currentMemo);
  if (change.op === 'replace') {
    if (!entry.state.memos) return hold('scope');
    if (currentMemo === change.memo) return hold('duplicate');
    const match = delivery.matchedMemo;
    if (!match) return hold('version');
    // 照合後、保存する直前までに他のタブが同じ日時の別の本文を復元した場合も保留する。
    if (match.requestId !== change.requestId || match.memo !== (currentMemo ?? '')) return hold('conflict');
  }
  const since = entry.inbox.autoApply?.[op];
  const sent = Date.parse(change.createdAt);
  if (!since || !automaticOps(entry).includes(op)) return hold('scope');
  if (sent <= since) return hold('earlier');
  return sent <= delivery.serverTime ? op : hold('unverified');
}
