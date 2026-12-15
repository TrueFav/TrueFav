import { uiText } from '../lib/i18n';
import type { SyncState } from '../lib/sync';

// 待機中でも、担当タブでクラウドを使っているとは限らない。
// 一覧と設定で同じ状態を伝え、担当が移ったら案内を外す。
export function otherTabInfo(sync: SyncState) {
  const status = sync.otherTab;
  if (sync.status !== 'standby' || !status) return;

  const labels = {
    local: uiText('この端末に保存', 'On this device'),
    connecting: uiText('別のタブで接続中…', 'Connecting in another tab…'),
    connected: uiText('別のタブで接続済み', 'Connected in another tab'),
    syncing: uiText('別のタブで同期中', 'Syncing in another tab'),
    error: uiText('別のタブで同期を確認', 'Check sync in the other tab'),
    review: uiText('別のタブでメモを確認', 'Review notes in the other tab'),
    unknown: uiText('このタブは待機中', 'This tab is waiting'),
  };
  const attention = status === 'error' || status === 'review';
  let description = uiText('同期は先に開いたTrueFavが担当します。', 'The first TrueFav tab handles sync.');
  if (attention) {
    description = uiText(
      '先に開いたTrueFavで同期の状態を確認してください。',
      'Check sync in the first TrueFav tab.',
    );
  } else if (status === 'local') {
    description = uiText(
      '同期の設定は、先に開いたTrueFavで行えます。',
      'Set up sync in the first TrueFav tab.',
    );
  } else if (status === 'connected' || status === 'syncing') {
    description = uiText(
      'このタブで保存した変更も、先に開いたTrueFavが同期します。',
      'The first TrueFav tab also syncs changes you save here.',
    );
  }
  const hint = uiText(
    'ほかのTrueFavタブをすべて閉じると、このタブが自動で引き継ぎます。',
    'Close all other TrueFav tabs and this tab will take over automatically.',
  );

  return { label: labels[status], description, hint, attention };
}
