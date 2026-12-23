import type { CloudProvider } from '../lib/cloud-auth';
import { uiText } from '../lib/i18n';
import { el } from './elements';
import { isDemo } from './library-state';

export function packedSyncTitle(provider: CloudProvider) {
  if (isDemo || (provider !== 'googledrive' && provider !== 'dropbox')) return;
  return uiText('まとめて同期', 'Grouped sync');
}

export function packedSyncNotice(provider: CloudProvider) {
  const title = packedSyncTitle(provider);
  if (!title) return;
  const box = el('aside', 'packed-sync');
  box.append(
    el('strong', '', title),
    el(
      'strong',
      '',
      uiText(
        '旧版ではまとめたカードを読めません。同期前にバックアップを取り、すべての端末のTrueFavを0.21.1以降に更新してください。',
        'Older versions cannot read grouped cards. Before syncing, back up your library and update TrueFav to 0.21.1 or later on all devices.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        'すでに接続した保存先でも自動でカードをまとめます。カードのある端末で先に同期すると、新しい端末で速く読み込めます。',
        'TrueFav groups cards automatically, even for existing connections. Sync the device that already has your cards first so your new device can load them faster.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        'クラウドに個別ファイルしかない場合、空の端末では初回に1件ずつ取得します。',
        'If the cloud has only individual files, an empty device downloads them one by one on its first sync.',
      ) +
        ' ' +
        uiText(
          '従来の個別ファイルも残して更新するため、クラウドの使用量が増えます。',
          'Existing individual files are kept up to date alongside the groups, which uses more cloud storage.',
        ),
    ),
  );
  return box;
}
