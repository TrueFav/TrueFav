import RemoteStorage from 'remotestoragejs';
import { authorizeDropbox, getCloudSetup, refreshDropbox } from '../../lib/cloud-auth';
import { installDropboxPutFix } from '../../lib/dropbox-compat';
import { uiText } from '../../lib/i18n';
import type { Credentials } from '../../lib/web-auth';
import { requireAccount, requireClient, type CloudAdapter } from './adapter';

async function configure(rs: RemoteStorage, account: Credentials) {
  requireAccount(account, 'dropbox');
  await rs.dropbox.configure({
    token: account.token,
    userAddress: account.address,
    // rs.js は 401 の直後に独自に更新して同じ要求を送り直す。
    // 更新用トークンを明示的に外し、アカウントを照合する refreshDropbox に任せる。
    refreshToken: '',
    tokenType: 'bearer',
  });
}

export const dropbox: CloudAdapter<'dropbox'> = {
  id: 'dropbox',
  origins: ['https://api.dropboxapi.com/*', 'https://content.dropboxapi.com/*'],
  available: (setup, canLogin) => canLogin && setup.dropboxConfigured,
  authorize: authorizeDropbox,
  webTarget: async () => 'dropbox',

  async refresh(account, { invalid }) {
    requireAccount(account, 'dropbox');
    requireClient(account.clientId, getCloudSetup().dropboxAppKey);
    if (invalid || !account.expiresAt || account.expiresAt < Date.now() + 60_000)
      return refreshDropbox(account);
    return account;
  },

  async attach(rs, account, invalidate) {
    requireAccount(account, 'dropbox');
    rs.setBackend('dropbox');

    // 接続先を作り直して、前のアカウントの差分取得位置を引き継がないようにする。
    delete (rs as Partial<RemoteStorage>).dropbox;
    rs.setApiKeys({ dropbox: account.clientId });
    const backend = rs.dropbox;
    installDropboxPutFix(backend);

    // 一覧やメタデータの取得では、rs.js が 401 を一般の通信エラーに変えてしまう。
    // 応答を受け取った時点で転送を止め、次の同期で認証を更新する。
    const request = backend._request.bind(backend);
    backend._request = async (...args) => {
      const response = await request(...args);
      if (response?.status === 401) {
        invalidate();
        throw new RemoteStorage.Unauthorized(
          uiText('Dropboxにもう一度接続してください。', 'Reconnect to Dropbox.'),
        );
      }
      return response;
    };
    await configure(rs, account);
  },

  renew: configure,
};
