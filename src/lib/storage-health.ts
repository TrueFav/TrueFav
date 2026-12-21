import type { BackupState } from './auto-backup';
import type { SyncState } from './sync';

// estimate はこの保存領域に対するブラウザの概算。端末やクラウドの空き容量とは別。
export function usagePercent(value?: StorageEstimate) {
  const { quota, usage } = value ?? {};
  if (quota === undefined || usage === undefined || !Number.isFinite(quota) || !Number.isFinite(usage))
    return;
  if (quota <= 0 || usage < 0) return;
  return Math.min(100, Math.floor((usage / quota) * 100));
}

export function lowSpace(percent: number | undefined) {
  return percent !== undefined && percent >= 90;
}

export function backupCondition(state?: BackupState, supported = true, now = Date.now()) {
  if (!state) return 'unknown';
  if (!state.enabled) return 'off';
  if (!supported) return 'paused';
  if (state.problem === 'folder') return 'folder-error';
  if (state.problem === 'archive') return 'archive-error';
  if (!state.history.length) return 'waiting';
  // 変更がない日は新しい世代は作らない。最後に確認した時刻を基準にする。
  if (!state.checked || now - state.checked > 2 * 86_400_000) return 'overdue';
  return 'on';
}

// ローカル保存だけでも次回の接続用に変更を記録する。未送信の警告は同期利用時だけ。
export function usesSync(sync: SyncState) {
  if (sync.status === 'standby') return !!sync.otherTab && !['local', 'unknown'].includes(sync.otherTab);
  return sync.status !== 'local' && !!sync.provider;
}

function classify(error: unknown) {
  if (error instanceof DOMException) {
    switch (error.name) {
      case 'QuotaExceededError':
        return 'quota';
      case 'NotAllowedError':
      case 'SecurityError':
        return 'permission';
      case 'NetworkError':
      case 'TimeoutError':
        return 'network';
      case 'AbortError':
        return 'interrupted';
    }
  }
  if (error instanceof SyntaxError) return 'format';
  return 'other';
}

// 生の例外や履歴は収集しない。最後に失敗した操作の分類だけをタブのメモリに置く。
let lastFailure: ReturnType<typeof classify> | undefined;
export function rememberFailure(error: unknown) {
  lastFailure = classify(error);
}

function environment(ua: string) {
  const os = /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/.test(ua)
      ? 'iOS'
      : /Windows/.test(ua)
        ? 'Windows'
        : /Macintosh/.test(ua)
          ? 'macOS'
          : /CrOS/.test(ua)
            ? 'ChromeOS'
            : /Linux/.test(ua)
              ? 'Linux'
              : 'unknown';
  const browser = /Edg(A|iOS)?\//.test(ua)
    ? 'Edge'
    : /Firefox\/|FxiOS\//.test(ua)
      ? 'Firefox'
      : /Chrome\/|Chromium\/|CriOS\//.test(ua)
        ? 'Chromium'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'unknown';
  return os + ' / ' + browser;
}

// 不具合報告には固定の語彙だけを使う。利用者の値を伏せ字にしてから貼る方式は使わない。
function known(value: unknown, allowed: string[]) {
  return typeof value === 'string' && allowed.includes(value) ? value : 'unknown';
}

export function diagnosticReport(info: {
  version: string;
  web: boolean;
  edition?: import('./edition').Edition;
  userAgent: string;
  sync: SyncState;
  pending?: number;
  backup?: BackupState;
  supported: boolean;
  percent?: number;
  loadFailed: boolean;
}) {
  const { sync, pending, percent } = info;
  const status = known(sync.status, ['local', 'connecting', 'connected', 'syncing', 'error', 'standby']);
  const mode =
    status === 'standby'
      ? 'other-tab/' +
        known(sync.otherTab, ['local', 'connecting', 'connected', 'syncing', 'error', 'review'])
      : status;
  const provider = known(sync.provider, ['googledrive', 'dropbox', 'remotestorage']);
  const version = /^\d+\.\d+\.\d+$/.test(info.version) ? info.version : 'unknown';
  const queue = pending === undefined ? 'unknown' : pending ? 'yes' : 'no';
  // 区分だけを出力し、拡張 ID、URL、独自のビルド名は含めない。
  const channel =
    info.edition === 'chrome-store' || info.edition === 'chrome-dev' ? ' / ' + info.edition : '';
  return [
    'TrueFav ' + version + (info.web ? ' / web' : ' / extension' + channel),
    'Platform: ' + environment(info.userAgent),
    'Library: ' + (info.loadFailed ? 'read-error' : 'no-read-error'),
    'Sync: ' +
      mode +
      (provider !== 'unknown' ? ' / ' + provider : '') +
      (sync.needsReconnect ? ' / reconnect' : '') +
      (sync.pendingMemoCount ? ' / review' : ''),
    'Sync queue: ' + (usesSync(sync) ? queue : 'n/a'),
    'Auto backup: ' + backupCondition(info.backup, info.supported),
    'Browser storage: ' + (percent === undefined ? 'unknown' : lowSpace(percent) ? 'low' : 'under-90%'),
    'Last operation error (tab): ' + (lastFailure ?? 'none recorded'),
  ].join('\n');
}
