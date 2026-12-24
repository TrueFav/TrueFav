import type { Favorite } from './types';

export const SYNC_SUMMARY_KEY = 'truefav:sync-summary-v1';
export interface SyncSummary {
  completedAt: string;
  elapsedMs: number;
  sent: number;
  received: number;
  unchanged: number;
}

// 担当タブだけで、同じ同期中の再照合をまたいでIDを数える。保存するのは集計だけ。
// ファイルに同梱した変更のないカードや、保存を確かめる読み戻しは送受信に含めない。
export class SyncChanges {
  private readonly uploads = new Set<string>();
  private readonly downloads = new Set<string>();
  private readonly start = performance.now();

  sent(ids: Iterable<string>) {
    for (const id of ids) this.uploads.add(id);
  }

  received(ids: Iterable<string>) {
    for (const id of ids) this.downloads.add(id);
  }

  summary(confirmed: readonly Favorite[], completedAt: string): SyncSummary {
    let sent = 0,
      received = 0,
      unchanged = 0;
    for (const { id } of confirmed) {
      const outgoing = this.uploads.has(id);
      const incoming = this.downloads.has(id);
      if (outgoing) sent++;
      if (incoming) received++;
      if (!outgoing && !incoming) unchanged++;
    }
    return { completedAt, elapsedMs: Math.round(performance.now() - this.start), sent, received, unchanged };
  }
}

// 別の接続や古い版が書いた完了日時に、以前の集計を付けない。
export function readSyncSummary(value: unknown, lastSynced?: string): SyncSummary | undefined {
  if (!lastSynced || !value || typeof value !== 'object') return;
  const { completedAt, elapsedMs, sent, received, unchanged } = value as SyncSummary;
  if (
    completedAt !== lastSynced ||
    ![elapsedMs, sent, received, unchanged].every((n) => Number.isSafeInteger(n) && n >= 0)
  )
    return;
  return { completedAt, elapsedMs, sent, received, unchanged };
}
