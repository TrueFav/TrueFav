import type { OtherTabStatus } from './sync-tabs';
import { SyncWatch } from './sync-watch';
import type { CloudProvider } from './cloud-auth';
import type { ArticleProgress } from './article-sync';
import type { SyncSummary } from './sync-changes';

// 件数は現在の工程だけを示す。送信対象と、保存先で実際に確認した件数は区別する。
export type SyncProgress =
  | { phase: 'preparing' | 'checking' | 'verifying' | 'retiring'; done: number; total: number }
  | { phase: 'receiving'; received: number }
  | { phase: 'sending'; total: number }
  | ({ phase: 'articles' } & ArticleProgress)
  | { phase: 'finishing' };

export interface SyncState {
  status: 'local' | 'connecting' | 'syncing' | 'connected' | 'error' | 'standby';
  // 担当タブの表示用。通常の定期同期・手動同期には付けない。
  fullCheck?: 'startup' | 'connection';
  progress?: SyncProgress;
  // 前面の同期担当タブでしばらく進捗を確認できない。通信失敗とは区別する。
  delayed?: boolean;
  otherTab?: OtherTabStatus;
  loginPending?: boolean;
  needsReconnect?: boolean;
  driveExpiresAt?: number;
  driveRejected?: boolean;
  address?: string;
  provider?: CloudProvider;
  message?: string;
  recovery?: string;
  lastSynced?: string;
  summary?: SyncSummary;
  // 失敗の文言は担当タブ内でのみ保持する。
  lastFailure?: { at: string; reason: string };
  pendingMigrationCount?: number;
  pendingMemoCount?: number;
}

// 工程が切り替われば直ちに知らせる。同じ工程の連続通知は最後の件数をまとめて届ける。
// current は担当タブが同期中のときだけ状態を返す。古い画面のタイマーからは通知しない。
export class SyncReporter {
  private timer?: ReturnType<typeof setTimeout>;
  private next?: SyncProgress;
  private readonly watch = new SyncWatch((delayed) => {
    const state = this.current();
    if (state) this.publish({ ...state, delayed });
  });

  constructor(
    private readonly current: () => SyncState | undefined,
    private readonly publish: (state: SyncState) => void,
  ) {}

  start() {
    this.stop();
    this.watch.start();
  }

  activity() {
    this.watch.activity();
  }

  stop() {
    this.watch.stop();
    this.clearTimer();
  }

  private clearTimer() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.next = undefined;
  }

  report(progress: SyncProgress) {
    if (!this.current()) return;
    this.activity();
    // activity() で遅延の表示が解除される場合がある。新しい状態を使う。
    const state = this.current();
    if (!state) return;
    if (state.progress?.phase !== progress.phase) {
      this.clearTimer();
      this.publish({ ...state, progress });
      return;
    }
    this.next = progress;
    if (this.timer) return;
    this.timer = setTimeout(() => {
      const next = this.next;
      this.clearTimer();
      const latest = this.current();
      if (next && latest) this.publish({ ...latest, progress: next });
    }, 250);
  }
}
