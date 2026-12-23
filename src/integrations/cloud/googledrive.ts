import RemoteStorage from 'remotestoragejs';
import {
  authorizeGoogle,
  CloudCheckUnavailable,
  CloudUnauthorized,
  getCloudSetup,
} from '../../lib/cloud-auth';
import { installDrivePagination } from '../../lib/drive-pagination';
import { installDriveFolderFix } from '../../lib/drive-folders';
import { installDrivePutFix } from '../../lib/drive-upload';
import { uiText } from '../../lib/i18n';
import { UserError } from '../../lib/user-error';
import { driveWebLoginRequired, type Credentials } from '../../lib/web-auth';
import { requireAccount, requireClient, type CloudAdapter, type WebSession } from './adapter';

// Webの期限表示・同期失敗・原本の転送で同じ基準を使う。期限前の拒否だけ別の案内を出す。
function webSession(account: Credentials, invalid: boolean): WebSession {
  requireAccount(account, 'googledrive');
  const expired = driveWebLoginRequired(account.expiresAt);
  return {
    expiresAt: account.expiresAt,
    needsLogin: invalid || expired,
    rejection:
      invalid && !expired
        ? uiText(
            '認証期限の前にGoogle Driveがアクセスを拒否しました。',
            'Google Drive rejected access before the expected expiry.',
          )
        : undefined,
    accountMismatch: uiText(
      '前回と同じGoogleアカウントを確認できませんでした。もう一度接続して、前回のアカウントを選んでください。',
      'Couldn’t verify the previous Google account. Connect again and choose the account you used before.',
    ),
  };
}

async function configure(rs: RemoteStorage, account: Credentials) {
  requireAccount(account, 'googledrive');
  await rs.googledrive.configure({ token: account.token, userAddress: account.address });
}

export const googleDrive: CloudAdapter<'googledrive'> = {
  id: 'googledrive',
  origins: ['https://*.googleapis.com/*', 'https://*.googleusercontent.com/*'],
  available: (setup) => setup.googleConfigured,
  authorize: () => authorizeGoogle(true),
  webTarget: async () => 'googledrive',
  webSession,
  retrySilentLogin: (error) => error instanceof CloudCheckUnavailable || error instanceof CloudUnauthorized,

  async refresh(account, { inExtension, invalid }) {
    requireAccount(account, 'googledrive');
    requireClient(account.clientId, getCloudSetup().googleClientId);
    if (inExtension) return authorizeGoogle(false, account, invalid);

    // Web版では期限が切れた後に改めて認証する。
    if (webSession(account, invalid).needsLogin)
      throw new UserError(
        uiText(
          'Google Driveの認証が切れました。保存先と同期から再接続してください。',
          'Google Drive session expired. Reconnect under Storage & sync.',
        ),
      );
    return account;
  },

  async attach(rs, account, invalidate) {
    requireAccount(account, 'googledrive');
    rs.setBackend('googledrive');

    // beta.10 の setBackend は名前だけを変える。前のキャッシュを消した後で接続先を作り直す。
    delete (rs as Partial<RemoteStorage>).googledrive;
    rs.setApiKeys({ googledrive: account.clientId });
    const backend = rs.googledrive;
    installDrivePagination(backend);
    installDriveFolderFix(backend);
    installDrivePutFix(backend);

    // 401 で rs.js が Web 認証画面へ移動しないよう、再認証は TrueFav 側で扱う。
    backend.connect = () => {
      invalidate();
      throw new RemoteStorage.Unauthorized(
        uiText('Google Driveにもう一度接続してください。', 'Reconnect to Google Drive.'),
      );
    };
    await configure(rs, account);
  },

  renew: configure,
};
