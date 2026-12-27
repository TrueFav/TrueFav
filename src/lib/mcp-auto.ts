import { onlyChecklistChanges } from './markdown';
import type { RemotePublisher } from './mcp-remote';
import type { McpRequest, WriteOp } from './mcp-request';
import type { ReviewReason } from './mcp-results';

// チェックだけを許可していた端末で、過去の本文置換まで取り込まないように開始時刻を分ける。
export type AutoOp = WriteOp | 'check';
export type AutoPolicy = Partial<Record<AutoOp, number>>;
const permissions = {
  note: 'note',
  append: 'append',
  check: 'replace',
  replace: 'replace',
  bookmark: 'bookmark',
  tags: 'tags',
} as const;
export function supportedAutoOps(allowed: readonly WriteOp[], memos: boolean) {
  return (Object.keys(permissions) as AutoOp[]).filter(
    (op) => allowed.includes(permissions[op]) && (permissions[op] !== 'replace' || memos),
  );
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
export function mayApplyAutomatically(
  entry: RemotePublisher,
  change: McpRequest,
  currentMemo?: string,
  delivery?: Delivery,
) {
  const hold = (reason: ReviewReason) => {
    delivery?.onHold?.(reason);
    return false;
  };
  if (
    !delivery?.canRun() ||
    !delivery.verified.has(change.requestId) ||
    entry.settingChange ||
    entry.inbox.automatic !== false ||
    !Number.isSafeInteger(delivery.serverTime)
  )
    return hold('unverified');
  let op: AutoOp = change.op;
  if (change.op === 'replace') {
    if (!entry.state.memos) return hold('scope');
    if (currentMemo === change.memo) return hold('duplicate');
    // 照合後、保存する直前までに他のタブが同じ日時の別の本文を復元した場合も保留する。
    const match = delivery.matchedMemo;
    if (match && (match.requestId !== change.requestId || match.memo !== (currentMemo ?? '')))
      return hold('conflict');
    if (currentMemo && onlyChecklistChanges(currentMemo, change.memo)) op = 'check';
    // 通常の発行元確認だけでは、AIが読んだ後に利用者が書き直していないか分からない。
    else if (!match) return hold('version');
  }
  const since = entry.inbox.autoApply?.[op];
  const sent = Date.parse(change.createdAt);
  if (!since || !automaticOps(entry).includes(op)) return hold('scope');
  if (sent <= since) return hold('earlier');
  return sent <= delivery.serverTime || hold('unverified');
}
