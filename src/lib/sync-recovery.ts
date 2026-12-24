import { uiText } from './i18n';
import { UserError } from './user-error';

// 原因と次の操作を分ける。復旧手順があるときは、画面で一律に再試行を勧めない。
export class SyncRecovery extends UserError {
  constructor(
    message: string,
    readonly advice: string,
  ) {
    super(message);
  }
}

export function mixedVersions() {
  return new SyncRecovery(
    uiText(
      '旧形式と新形式で同じカードの内容が異なるため、同期を止めました。',
      'Sync stopped because the old and new files contain different versions of the same card.',
    ),
    uiText(
      '各端末でバックアップを取り、全端末のTrueFavを更新してください。保存先の設定でクラウドの2つの版を比較できます。ファイルを手動で消さないでください。',
      'Back up each device and update TrueFav everywhere. Compare the two cloud copies in storage settings. Do not delete files manually.',
    ),
  );
}

export function missingSyncFile() {
  return new SyncRecovery(
    uiText('前回確認した同期ファイルが見つかりません。', 'A previously verified sync file is missing.'),
    uiText(
      'この端末のバックアップを取り、同じアカウントか確認してください。クラウドのファイルを移動・削除せず、少し待って再同期してください。',
      'Back up this device and check that you are using the same account. Leave the cloud files in place, wait a moment and sync again.',
    ),
  );
}

export function invalidSyncFile() {
  return new SyncRecovery(
    uiText('同期ファイルの内容を照合できませんでした。', 'Could not verify the contents of a sync file.'),
    uiText(
      'クラウドのファイルは消さず、最新のTrueFavで再同期してください。解決しない場合は端末のバックアップを残してください。',
      'Leave the cloud files in place and retry with the latest TrueFav. If the issue persists, make a backup of this device.',
    ),
  );
}

// クラウドの応答本文にはファイル名やアカウント情報が含まれ得る。
// 判定には既知のエラー種別だけを使い、本文や外部の説明文は表示しない。
function storageReason(text: string) {
  try {
    const error = JSON.parse(text).error;
    const path = error?.path?.reason ?? error?.path ?? error?.path_write;
    return error?.errors?.[0]?.reason ?? path?.['.tag'] ?? error?.['.tag'];
  } catch {
    return undefined;
  }
}

export function checkCloudStatus(status: number, body = '') {
  if (!Number.isInteger(status) || status < 400 || status > 599) return;
  const reason = status === 403 || status === 409 ? storageReason(body) : undefined;
  if (status === 507 || reason === 'storageQuotaExceeded' || reason === 'insufficient_space') {
    throw new SyncRecovery(
      uiText('クラウドの空き容量が不足しています。', 'Cloud storage is full.'),
      uiText(
        '移行中は一時的に空き容量が必要です。TrueFavのファイルを残したままクラウドの空きを増やし、再同期してください。',
        'Migration needs temporary space. Free up cloud storage without deleting TrueFav files, then sync again.',
      ),
    );
  }
  if (
    status === 429 ||
    reason === 'rateLimitExceeded' ||
    reason === 'userRateLimitExceeded' ||
    reason === 'too_many_write_operations'
  ) {
    throw new SyncRecovery(
      uiText(
        'クラウドが通信回数を制限しています（{0}）。',
        'Cloud requests are being rate limited ({0}).',
        status,
      ),
      uiText(
        '続けて操作せず、しばらく待って再同期してください。移行中のファイルはそのままにしておいてください。',
        'Wait before retrying sync. Leave all migration files in place.',
      ),
    );
  }
  if (status === 403 || reason === 'no_write_permission' || reason === 'operation_suppressed') {
    throw new SyncRecovery(
      uiText('クラウドが操作を拒否しました（{0}）。', 'The cloud service refused the request ({0}).', status),
      uiText(
        '接続したアカウントと、保存先の読み書きの権限を確認してください。',
        'Check the connected account and its read and write permissions for this storage location.',
      ),
    );
  }
  if (status >= 500) {
    throw new SyncRecovery(
      uiText('クラウドでエラーが発生しました（{0}）。', 'The cloud service returned an error ({0}).', status),
      uiText(
        '続けて操作せず、しばらく待って再同期してください。移行中のファイルはそのままにしておいてください。',
        'Wait before retrying sync. Leave all migration files in place.',
      ),
    );
  }
}
