import type { BackupState } from '../../lib/auto-backup';
import type { McpState } from '../../lib/mcp-export';

// 一覧の読み込みに成功した後にだけ、新しい処理を予約する。
// 定期確認の間隔と、短時間の変更をどうまとめるかは各機能で決める。
export interface Job {
  schedule(periodic?: boolean): void | Promise<void>;
  intervalMs?: number;
}

type Run = (work: () => Promise<void>) => void;

export interface BackupJob extends Job {
  showSettings(box: HTMLElement, state: BackupState, run: Run): void;
}

export interface McpJob extends Job {
  showSettings(context: {
    controls: HTMLElement;
    actions: HTMLElement;
    state?: McpState;
    run: Run;
    show(state?: McpState): void;
    tell(message: string, error?: boolean): void;
  }): void;
}

export interface Automations {
  backups?: BackupJob;
  mcp?: McpJob;
}
