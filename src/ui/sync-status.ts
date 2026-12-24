import { currentLanguage, uiText } from '../lib/i18n';
import type { SyncProgress, SyncState } from '../lib/sync';
import { el } from './elements';

export function syncInProgress(sync: SyncState) {
  return sync.status === 'syncing' || (sync.status === 'standby' && sync.otherTab === 'syncing');
}

export function syncSummary(sync: SyncState) {
  const { summary, lastFailure } = sync;
  if (!summary && !lastFailure) return;
  const locale = currentLanguage();
  const details = el('details', 'sync-summary');
  details.append(el('summary', '', uiText('前回の同期の詳細', 'Last sync details')));
  if (summary) {
    const { elapsedMs, sent, received, unchanged } = summary;
    const seconds = (Math.max(elapsedMs, 1) / 1000).toLocaleString(locale, { maximumFractionDigits: 3 });
    details.append(
      el('p', '', uiText('前回の完了まで {0}秒', 'Last completed sync took {0} seconds', seconds)),
      el(
        'p',
        '',
        uiText(
          'カードの変更を送信 {0}件・受信 {1}件・変更なしで省略 {2}件',
          'Cards sent {0} · received {1} · skipped (unchanged) {2}',
          sent.toLocaleString(locale),
          received.toLocaleString(locale),
          unchanged.toLocaleString(locale),
        ),
      ),
      el(
        'p',
        'field-hint',
        uiText(
          '同じカードの再試行は1回と数えます。ファイルの転送回数や記事本文は件数に含みません。',
          'Retries count once per card. Counts exclude file transfers and article bodies.',
        ),
      ),
    );
  }
  if (lastFailure) {
    details.append(
      el(
        'p',
        '',
        uiText(
          'このタブで最後に失敗した日時と理由（{0}）{1}',
          'Last failure in this tab ({0}) {1}',
          new Date(lastFailure.at).toLocaleString(locale),
          lastFailure.reason,
        ),
      ),
    );
  }
  return details;
}

function phaseLabel(progress: SyncProgress) {
  switch (progress.phase) {
    case 'preparing':
      return uiText('端末のカードを確認中…', 'Checking cards on this device…');
    case 'checking':
      return uiText('カードを照合中…', 'Checking cards…');
    case 'receiving':
      return uiText('カードを受信中…', 'Downloading cards…');
    case 'sending':
      return uiText('カードを送信中…', 'Uploading cards…');
    case 'verifying':
      return uiText('保存先を確認中…', 'Verifying saved cards…');
    case 'retiring':
      return uiText('同期データを最適化しています…', 'Optimizing synced data…');
    case 'articles':
      if (progress.sending && progress.receiving)
        return uiText('記事本文を送受信中…', 'Transferring articles…');
      if (progress.sending) return uiText('記事本文を送信中…', 'Uploading articles…');
      if (progress.receiving) return uiText('記事本文を受信中…', 'Downloading articles…');
      return uiText('記事本文を照合中…', 'Checking articles…');
    case 'finishing':
      return uiText('同期結果を記録中…', 'Saving sync status…');
  }
}

// 設定では全件照合のきっかけを見出しに残し、現在の作業とその件数を別の行に出す。
export function syncProgressText(sync: SyncState) {
  const p = sync.progress;
  if (sync.status !== 'syncing' || !p) return '';
  const label = phaseLabel(p);
  const number = (value: number) => value.toLocaleString(currentLanguage());
  if (p.phase === 'receiving')
    return label + ' ' + uiText('受信済み {0}件', 'Downloaded: {0}', number(p.received));
  if (p.phase === 'sending') return label + ' ' + uiText('送信対象 {0}件', 'To upload: {0}', number(p.total));
  if (p.phase === 'finishing' || !p.total) return label;
  if (p.phase === 'retiring')
    return label + ' ' + uiText('{0} / {1}件', '{0} of {1} items', number(p.done), number(p.total));
  return label + ' ' + uiText('確認済み {0} / {1}件', 'Checked: {0} of {1}', number(p.done), number(p.total));
}

export function syncingLabel(sync: SyncState, summary = false) {
  if (!summary && sync.delayed) return uiText('同期に時間がかかっています', 'Sync is taking longer');
  if (
    !summary &&
    sync.progress &&
    !(sync.fullCheck && ['preparing', 'checking'].includes(sync.progress.phase))
  )
    return phaseLabel(sync.progress);
  if (sync.fullCheck === 'startup') return uiText('起動時の全件照合中…', 'Checking all cards at startup…');
  if (sync.fullCheck === 'connection')
    return uiText('接続時の全件照合中…', 'Checking all cards on connection…');
  return uiText('同期しています…', 'Syncing…');
}

export function syncAdvice(sync: SyncState) {
  const delayed = sync.status === 'syncing' && sync.delayed;
  const failed = sync.status === 'error' && sync.provider && !sync.needsReconnect;
  if (!delayed && !failed) return '';
  if (failed && sync.recovery) return sync.recovery;
  if (typeof navigator !== 'undefined' && navigator.onLine === false)
    return delayed
      ? uiText(
          'ブラウザはオフラインです。通信を確認し、この画面を開いたままお待ちください。',
          'Your browser reports being offline. Check your connection and keep this page open.',
        )
      : uiText(
          'ブラウザはオフラインです。通信が戻ったら「今すぐ同期」を押してください。',
          'Your browser reports being offline. Once you’re back online, select Sync now.',
        );
  if (delayed)
    return uiText(
      '15秒以上、進捗を確認できていません。通信状態を確認し、この画面を開いたままお待ちください。',
      'No progress reported for at least 15 seconds. Check your connection and keep this page open.',
    );
  return uiText(
    '上の案内を確認してから「今すぐ同期」を押してください。解決しない場合は、端末のデータを消さずにバックアップを残してください。',
    'Follow the guidance above, then select Sync now. If the issue persists, keep your local data and make a backup.',
  );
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
