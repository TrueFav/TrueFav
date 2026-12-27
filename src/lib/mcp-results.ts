import type { McpRequest } from './mcp-request';

// 端末で判断した理由だけを返す。メモの内容やカードの識別子は含めない。
export const reviewReasons = [
  'earlier',
  'unverified',
  'version',
  'conflict',
  'scope',
  'duplicate',
  'limit',
] as const;
export type ReviewReason = (typeof reviewReasons)[number];
export type ChangeReview = { requestId: string; reason: ReviewReason; reported?: true };
export type FinalResult = { requestId: string; status: 'applied' | 'dismissed' };
export type ChangeResult = FinalResult | { requestId: string; status: 'review'; reason: ReviewReason };

export interface ChangeTracking {
  receivedAt?: number;
  // 保存後の通信が失敗しても、再実行せずに同じ結果を返すための記録。
  outcomes?: FinalResult[];
  reviews?: ChangeReview[];
  recent?: { at: number; ids: string[] };
  receiveFailed?: true;
}

export function recordOutcome(inbox: ChangeTracking, row: McpRequest, status: FinalResult['status']) {
  const requestId = row.requestId;
  const now = Date.now();
  if (!inbox.reviews?.some((r) => r.requestId === requestId)) inbox.receivedAt = now;
  inbox.outcomes = [...(inbox.outcomes ?? []), { requestId, status }].slice(-100);
  if (inbox.reviews) inbox.reviews = inbox.reviews.filter((r) => r.requestId !== requestId);
  if (status === 'dismissed') return;
  const recent = inbox.recent;
  const ids = recent && recent.at <= now && now - recent.at < 60_000 ? recent.ids : [];
  inbox.recent = { at: now, ids: [...ids, requestId].slice(-100) };
}

export function resultsToReport(outcomes: FinalResult[], reviews: ChangeReview[]): ChangeResult[] {
  const result: ChangeResult[] = [...outcomes];
  for (const { requestId, reason, reported } of reviews) {
    if (!reported) result.push({ requestId, status: 'review', reason });
  }
  return result;
}
