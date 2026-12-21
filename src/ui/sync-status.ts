import { currentLanguage, uiText } from '../lib/i18n';
import type { SyncState } from '../lib/sync';
import { el } from './elements';

export function syncInProgress(sync: SyncState) {
  return sync.status === 'syncing' || (sync.status === 'standby' && sync.otherTab === 'syncing');
}

export function syncingLabel(sync: SyncState) {
  if (sync.fullCheck === 'startup') return uiText('起動時の全件照合中…', 'Checking all cards at startup…');
  if (sync.fullCheck === 'connection')
    return uiText('接続時の全件照合中…', 'Checking all cards on connection…');
  return uiText('同期しています…', 'Syncing…');
}

// 同期の途中で表示できる日時は、カードと本文の両方を確認し終えた前回のもの。
export function syncCompletion(sync: SyncState) {
  if (!sync.lastSynced)
    return sync.status === 'syncing'
      ? uiText('初回の同期はまだ完了していません。', 'The first sync is still in progress.')
      : undefined;
  const at = new Date(sync.lastSynced).toLocaleString(currentLanguage());
  return sync.status === 'connected' && !sync.pendingMemoCount
    ? uiText('最終同期：{0}', 'Last sync: {0}', at)
    : uiText('前回の同期完了：{0}', 'Last completed sync: {0}', at);
}

export function reconnectLabel() {
  return uiText('Google Driveに再接続', 'Reconnect to Google Drive');
}

// 待機中でも、担当タブでクラウドを使っているとは限らない。
// 一覧と設定で同じ状態を伝え、担当が移ったら案内を外す。
export function otherTabInfo(sync: SyncState) {
  const status = sync.otherTab;
  if (sync.status !== 'standby' || !status) return;

  // 認証結果はURLから消去済みで、戻ってきたタブのメモリだけにある。
  if (sync.loginPending)
    return {
      label: uiText('接続の完了を待っています', 'Waiting to finish connecting'),
      action: uiText(
        'このタブは再読み込みせず、ほかのTrueFavタブをすべて閉じてください。',
        'Keep this tab open without reloading it. Close all other TrueFav tabs.',
      ),
      description: uiText(
        '編集中の内容は、タブを閉じる前に保存してください。',
        'Save any edits before closing those tabs.',
      ),
      hint: uiText('このタブで認証の確認を続けます。', 'Authorization will continue in this tab.'),
      attention: true,
    };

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
  const action = uiText(
    'このタブで同期を管理するには、ほかのTrueFavタブをすべて閉じてください。',
    'To manage sync here, close all other TrueFav tabs.',
  );
  const hint = uiText(
    '閉じると、このタブが自動で引き継ぎます。',
    'This tab will then take over automatically.',
  );

  return { label: labels[status], action, description, hint, attention };
}

// 一覧と設定で、対処法を説明の前に独立した行で表示する。
export function tabGuidance(other: NonNullable<ReturnType<typeof otherTabInfo>>) {
  return [
    el('strong', 'sync-tab-action', other.action),
    el('span', 'sync-tab-detail', other.description + ' ' + other.hint),
  ];
}
