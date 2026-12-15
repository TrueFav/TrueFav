import RemoteStorage from 'remotestoragejs';
import { authorizeGoogle, getCloudSetup } from '../../lib/cloud-auth';
import { installDrivePagination } from '../../lib/drive-pagination';
import { installDriveFolderFix } from '../../lib/drive-folders';
import { installDrivePutFix } from '../../lib/drive-upload';
import { uiText } from '../../lib/i18n';
import { UserError } from '../../lib/user-error';
import type { Credentials } from '../../lib/web-auth';
import { requireAccount, requireClient, type CloudAdapter } from './adapter';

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

  async refresh(account, { inExtension, invalid }) {
    requireAccount(account, 'googledrive');
    requireClient(account.clientId, getCloudSetup().googleClientId);
    if (inExtension) return authorizeGoogle(false, account, invalid);

    // Web版では期限が切れた後に改めて認証する。
    if (invalid || !account.expiresAt || account.expiresAt <= Date.now() + 15_000)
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
