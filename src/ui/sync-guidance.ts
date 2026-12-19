import { cloudAdapter, isRegisteredProvider } from '../integrations/cloud';
import { getCloudSetup, type CloudProvider } from '../lib/cloud-auth';
import { webext } from '../lib/extension';
import { uiText } from '../lib/i18n';

// 初回案内でも設定画面でも、この環境で実際に接続できるサービスだけをすすめる。
export function syncGuidance(web: boolean) {
  const setup = getCloudSetup();
  const canLogin = web || !webext()?.runtime?.id || !!webext().identity?.launchWebAuthFlow;
  const configured = (provider: CloudProvider) =>
    isRegisteredProvider(provider) && cloudAdapter(provider).available(setup, canLogin);
  const drive = configured('googledrive');
  const dropbox = configured('dropbox');
  const storage =
    drive && dropbox
      ? uiText('Google Drive または Dropbox', 'Google Drive or Dropbox')
      : drive
        ? 'Google Drive'
        : dropbox
          ? 'Dropbox'
          : undefined;
  const recommendation =
    storage && uiText('同期には{0}がおすすめです', 'We recommend syncing with {0}', storage);
  const benefits = uiText(
    '同じアカウントに接続すると、スマホでも同期済みのカードを使えます。PCが故障しても、新しいPCに引き継げます。',
    'Connect the same account on your phone to use your synced cards. If your computer breaks, reconnect on a new one to get those cards back.',
  );
  return { canLogin, configured, recommendation, benefits };
}
