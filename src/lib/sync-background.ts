import { inProfile } from './profile-context';
import { countPending, subscribe } from './repository';
import type { SyncState } from './sync-progress';

export function needsReview(state: SyncState) {
  return !!(state.needsReconnect || state.pendingMemoCount || state.pendingMigrationCount || state.recovery);
}

// ブラウザは一覧タブで通常の同期を早める。OSに継続を依頼できる場合は
// 進行中の同期も引き継ぎ、画面を離れた直後に確定した保存も拾う。
type BackgroundSync = { flush: () => Promise<void> } | { handoff: () => Promise<boolean> };

export function watchBackgroundSync(read: () => SyncState | undefined, task: BackgroundSync) {
  // 表示状態を通知できない実行環境でも、通常の同期と終了処理は使える。
  const page = globalThis.document;
  if (
    typeof page?.hidden !== 'boolean' ||
    typeof page.addEventListener !== 'function' ||
    typeof page.removeEventListener !== 'function'
  )
    return;
  let requested: SyncState | undefined;
  let stopped = false;

  async function check(leaving: boolean) {
    if (!page.hidden) {
      requested = undefined;
      return;
    }
    const before = read();
    if (!before?.provider || inProfile() || needsReview(before) || requested === before) return;
    if (before.status === 'syncing') {
      // 受信や保存の通知ごとに同じ同期を引き継がない。
      if (!leaving || !('handoff' in task)) return;
    } else {
      if (before.status !== 'connected' || !before.lastSynced || !(await countPending())) return;
    }

    // 件数の確認中に接続先・担当タブが変わったら旧接続の処理は始めない。
    const current = read();
    if (stopped || !page.hidden || inProfile() || !current || requested === current) return;
    if (current !== before) {
      // 件数を読んでいる間に同じ接続で始まった同期も、OS側なら継続できる。
      if (
        !('handoff' in task) ||
        current.status !== 'syncing' ||
        current.provider !== before.provider ||
        current.address !== before.address ||
        needsReview(current)
      )
        return;
    }

    requested = current;
    if ('flush' in task) await task.flush();
    else if (!(await task.handoff().catch(() => false)) && requested === current) requested = undefined;
  }

  const leave = () => void check(true).catch(() => {});
  page.addEventListener('visibilitychange', leave);
  const unsubscribe =
    'handoff' in task
      ? subscribe((_, received) => {
          if (!received && page.hidden) void check(false).catch(() => {});
        })
      : undefined;
  return () => {
    stopped = true;
    page.removeEventListener('visibilitychange', leave);
    unsubscribe?.();
  };
}
