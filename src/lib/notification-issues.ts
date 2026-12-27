import { elapsedBackupDays } from './backup-age';
import { fileRecords } from './backup-record';
import { backupState } from './recovery-store';
import { uiText } from './i18n';
import { sharingExpiresAt } from './mcp-duration';
import { connectionId } from './mcp-remote-changes';
import { activeSharing, remoteKey, type RemotePublisher } from './mcp-remote-connection';
import { splitDigest } from './mcp-split';
import type { ReviewReason } from './mcp-results';
import { inProfile } from './profile-context';
import { getMeta } from './repository-state';
import { mcpHistory } from './mcp-changes';

export type NoticeIssue = {
  key: string;
  kind: 'applied' | 'expiry' | 'sync' | 'backup' | 'background' | 'review' | 'receive';
  target: 'history' | 'ai' | 'sync' | 'backup' | 'background' | 'review';
  text: string;
  alert: 'ai' | 'sync' | false;
};
type Options = { syncError?: boolean; backgroundReset?: boolean; backupAt?: number; includeAI?: boolean };

export function reviewReason(reason: ReviewReason) {
  switch (reason) {
    case 'earlier':
      return uiText(
        '自動反映を開始する前に届いた変更です。',
        'This change arrived before automatic updates began.',
      );
    case 'unverified':
      return uiText(
        '発行元か送信時刻を確認できません。',
        'The sender or submission time could not be verified.',
      );
    case 'version':
      return uiText(
        'AIが読んだ本文の版を確認できません。',
        'The version of the note read by AI could not be verified.',
      );
    case 'conflict':
      return uiText(
        '手元のカードが変更または削除されています。',
        'The local card has changed or was deleted.',
      );
    case 'scope':
      return uiText(
        '現在の共有範囲か権限では反映できません。',
        'Current sharing settings do not allow this change.',
      );
    case 'duplicate':
      return uiText('同じ内容がすでに保存されています。', 'This content is already saved.');
    case 'limit':
      return uiText('反映するとメモかタグの上限を超えます。', 'This would exceed the note or tag limit.');
  }
}

// 成功・バックアップは通知箱だけに残す。未読や再通知の識別には本文・アカウントを使わない。
export function deviceIssues({ syncError, backupAt, backgroundReset }: Options, now = Date.now()) {
  const issues: NoticeIssue[] = [];
  if (syncError)
    issues.push({
      key: 'sync:error',
      kind: 'sync',
      target: 'sync',
      alert: 'sync',
      text: uiText(
        'クラウド同期が完了していません。同期の状態を確認してください。',
        'Cloud sync did not finish. Check sync status.',
      ),
    });
  if (backgroundReset)
    issues.push({
      key: 'background:reset',
      kind: 'background',
      target: 'background',
      alert: false,
      text: uiText(
        'AIのバックグラウンド反映がオフになりました。アプリを閉じたまま反映するには再設定してください。',
        'Background AI updates are off. Enable them again to apply changes while the app is closed.',
      ),
    });
  if (backupAt && (elapsedBackupDays(backupAt, now) ?? 0) >= 30)
    issues.push({
      key: 'backup:' + backupAt,
      kind: 'backup',
      target: 'backup',
      alert: false,
      text: uiText(
        'この端末で最後に確認できたバックアップから30日以上たちました。',
        'The last confirmed backup on this device was at least 30 days ago.',
      ),
    });
  return issues;
}

async function latestBackup() {
  const [files, local] = await Promise.all([fileRecords(), backupState()]);
  return Math.max(files.receipt?.at ?? 0, local.history[0]?.at ?? 0);
}

async function aiIssues(): Promise<NoticeIssue[]> {
  const entry = await getMeta<RemotePublisher>(remoteKey);
  if (!entry || entry.state.paused || !entry.inbox?.key) return [];
  const { state, inbox } = entry;
  const id = await connectionId(entry);
  const issues: NoticeIssue[] = [];
  if (sharingExpiresAt(state) <= Date.now()) {
    issues.push({
      key: 'expiry:' + id,
      kind: 'expiry',
      target: 'ai',
      alert: 'ai',
      text: uiText(
        'AIへの共有期限が切れました。AI連携を確認してください。',
        'AI sharing has expired. Check your AI connection.',
      ),
    });
  } else if (state.problem || state.unverified || entry.settingChange || inbox.receiveFailed) {
    issues.push({
      key: 'receive:' + id,
      kind: 'receive',
      target: 'ai',
      alert: 'ai',
      text: uiText(
        'AIとの更新が完了していません。接続と変更履歴を確認してください。',
        'AI updates are incomplete. Check the connection and change history.',
      ),
    });
  }
  // 結果の再送待ちでも、接続が有効な間は手元で判断できる変更を表示する。
  if (activeSharing(entry) && !entry.settingChange) {
    for (const row of inbox.reviews ?? []) {
      if (inbox.done.includes(row.requestId)) continue;
      const key = 'ai:' + (await splitDigest(id + ':' + row.requestId));
      issues.push({
        key,
        kind: 'review',
        target: 'review',
        alert: 'ai',
        text: uiText('AIの変更を確認　{0}', 'Review an AI change · {0}', reviewReason(row.reason)),
      });
    }
  }
  // 取り消した変更や完全削除したカードは、次に開いたときに成功件数からも外す。
  const recent = inbox.recent;
  if (recent && Date.now() - recent.at < 7 * 86_400_000) {
    const ids = new Set(recent.ids);
    const count = (await mcpHistory()).filter((row) => ids.has(row.requestId)).length;
    if (count)
      issues.push({
        key: 'applied:' + id + ':' + recent.at,
        kind: 'applied',
        target: 'history',
        alert: false,
        text: uiText(
          'AIの変更を{0}件反映しました。履歴を開く',
          'Applied {0} AI changes. Open history',
          count,
        ),
      });
  }
  return issues;
}

// ここではサーバーに接続しない。端末上の判定結果をベルとAndroid通知で共用する。
export async function loadNotificationIssues(options: Options = {}) {
  if (inProfile()) return [];
  const [ai, backupAt] = await Promise.all([
    options.includeAI === false ? [] : aiIssues().catch(() => []),
    options.backupAt ?? latestBackup().catch(() => undefined),
  ]);
  if (inProfile()) return [];
  return [...deviceIssues({ ...options, backupAt }), ...ai];
}
