import type { CloudProvider } from '../lib/cloud-auth';
import { uiText } from '../lib/i18n';
import { el } from './elements';
import { isDemo } from './library-state';

export function packedSyncTitle(provider: CloudProvider) {
  if (isDemo || (provider !== 'googledrive' && provider !== 'dropbox')) return;
  return uiText('まとめて同期', 'Grouped sync');
}

// 更新履歴と保存先の両方で、移行前の準備と中断時の操作を同じ順で案内する。
export function packedSyncGuidance() {
  return [
    el(
      'strong',
      '',
      uiText(
        '旧版との併用は避けてください。同期前にバックアップを取り、すべての端末のWeb版と拡張版を0.21.2以降に更新してください。',
        'Avoid mixing versions. Before syncing, back up your library and update the web app and extension to 0.21.2 or later on all devices.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        'メインでGoogle DriveやDropboxに同期すると、TrueFavが自動でカードをまとめます。保存先から読み直して内容を照合し、変更のない旧形式の個別ファイルだけを削除します。',
        'When Main syncs with Google Drive or Dropbox, TrueFav groups your cards, reads them back and checks their contents. It removes only the old individual card files that have not changed.',
      ),
    ),
    el(
      'p',
      '',
      uiText(
        '移行中はクラウドに追加の空き容量が必要です。中断したら、ファイルを手動で削除せずに再同期してください。JSONLバックアップはそのまま使えます。',
        'Migration needs extra cloud space temporarily. If interrupted, sync again to resume. Do not delete files manually. Your JSONL backups still work.',
      ),
    ),
  ];
}

export function packedSyncNotice(provider: CloudProvider) {
  const title = packedSyncTitle(provider);
  if (!title) return;
  const box = el('aside', 'packed-sync');
  box.append(
    el('strong', '', title),
    ...packedSyncGuidance(),
    el(
      'p',
      '',
      uiText(
        'カードのある端末で先に同期すると、新しい端末で速く読み込めます。',
        'Sync the device that already has your cards first so the new device can load them faster.',
      ),
    ),
  );
  return box;
}
