import { onlyChecklistChanges } from './markdown';
import type { RemotePublisher } from './mcp-remote';
import type { McpRequest, WriteOp } from './mcp-request';

// 「チェック」は置き換え権限の一部。本文を書き換える自動承認は用意しない。
export type AutoOp = 'note' | 'append' | 'check';
export type AutoPolicy = Partial<Record<AutoOp, number>>;
const permissions = { note: 'note', append: 'append', check: 'replace' } as const;
export function supportedAutoOps(allowed: readonly WriteOp[]) {
  return (Object.keys(permissions) as AutoOp[]).filter((op) => allowed.includes(permissions[op]));
}

export function automaticOps({ inbox }: RemotePublisher) {
  return supportedAutoOps(inbox.allowed).filter((op) => {
    const since = inbox.autoApply?.[op];
    return typeof since === 'number' && Number.isSafeInteger(since) && since > 0;
  });
}

export type Delivery = {
  verified: ReadonlySet<string>;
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
  if (
    !delivery?.canRun() ||
    !delivery.verified.has(change.requestId) ||
    entry.settingChange ||
    entry.inbox.automatic !== false ||
    !Number.isSafeInteger(delivery.serverTime)
  )
    return false;
  const op = change.op === 'replace' ? 'check' : change.op;
  if (op !== 'note' && op !== 'append' && op !== 'check') return false;
  const since = entry.inbox.autoApply?.[op];
  const sent = Date.parse(change.createdAt);
  if (!since || !automaticOps(entry).includes(op) || !(since < sent && sent <= delivery.serverTime))
    return false;
  return (
    change.op !== 'replace' ||
    (!!currentMemo && entry.state.memos && onlyChecklistChanges(currentMemo, change.memo))
  );
}
