import { uiText } from '../lib/i18n';
import { inProfile } from '../lib/profile-context';
import { startSync, syncNow, type SyncState } from '../lib/sync';
import { userErrorMessage } from '../lib/user-error';
import type { WebLogin } from '../lib/web-auth';
import { action, panelUpdates } from './dialogs';
import { button, el, icon } from './elements';
import { firstSaveHint } from './first-use';
import { syncGuidance } from './sync-guidance';
import { isDemo, library, providerNames, web } from './library-state';
import { connectFromLibrary } from './storage-panel';
import { otherTabInfo, reconnectLabel, syncingLabel, tabGuidance } from './sync-status';

// Web版では、通信が戻ったときに利用中の同期だけを再開する。
export function offlineLabel() {
  const offline = el('span', 'offline-label', uiText('オフライン', 'Offline'));
  const update = () => {
    offline.hidden = navigator.onLine !== false;
  };

  window.addEventListener('online', () => {
    update();
    if (!inProfile() && library.sync.provider && library.sync.status !== 'standby')
      void syncNow().catch(() => {});
  });
  window.addEventListener('offline', update);
  update();
  return offline;
}

// 上部のボタン、サイドバー、複数タブの案内を同じ状態から更新する。
export function createLibrarySync(openStorage: () => void) {
  const firstSave = firstSaveHint(web ? 'web' : 'extension', openStorage);
  const canSuggestSync = !isDemo && !inProfile() && !!syncGuidance(web).recommendation;
  let showingFirstCard = false;
  function updateFirstSave(visible: boolean) {
    showingFirstCard = visible;
    // 起動直後は同期担当のタブが決まるまで待機中。未接続が確定するまでは表示だけ保留する。
    const { status, provider } = library.sync;
    const local = !provider && (status === 'local' || status === 'standby');
    firstSave.update(
      library.posts.length,
      canSuggestSync && local && !library.loadFailed && !library.transferring && !library.trash.length,
      visible && status === 'local',
    );
  }
  const syncPill = button(
    uiText('この端末に保存', 'On this device'),
    'sync-pill',
    () => {
      // 再接続と明示したときだけGoogleへ移動する。通常の接続状態や別タブの案内は設定を開く。
      if (web && !isDemo && library.sync.needsReconnect && library.sync.provider === 'googledrive') {
        void action(() => connectFromLibrary('googledrive'));
        return;
      }
      openStorage();
    },
    'check',
  );
  const statusPanel = el('div', 'sidebar-status');
  const tabNotice = el('button', 'sync-tab-notice');
  const tabNoticeText = el('span');
  tabNotice.type = 'button';
  tabNotice.hidden = true;
  tabNotice.append(icon('cloud'), tabNoticeText, icon('chevron'));
  tabNotice.addEventListener('click', openStorage);

  function renderStatus() {
    const other = otherTabInfo(library.sync);
    const hasConflicts = !!library.sync.pendingMemoCount;
    const needsAttention = library.sync.status === 'error' || hasConflicts || !!other?.attention;
    const labels: Record<SyncState['status'], string> = {
      local: uiText('この端末に保存', 'On this device'),
      connecting: uiText('接続しています…', 'Connecting…'),
      syncing: syncingLabel(library.sync),
      connected: library.sync.provider
        ? uiText('{0}に接続済み', 'Connected to {0}', providerNames[library.sync.provider])
        : uiText('ストレージに接続済み', 'Connected'),
      error: library.sync.needsReconnect ? reconnectLabel() : uiText('同期を確認してください', 'Check sync'),
      standby: other?.label ?? uiText('接続状態を確認中…', 'Checking connection…'),
    };

    if (hasConflicts && library.sync.status === 'connected') {
      labels.connected = uiText('メモの確認が必要です', 'Review conflicting notes');
    }
    tabNotice.hidden = !other || isDemo;
    tabNotice.classList.toggle('sync-error', !!other?.attention);
    tabNoticeText.replaceChildren(...(other && !isDemo ? tabGuidance(other) : []));
    syncPill.replaceChildren(
      icon(library.sync.status === 'local' || library.sync.otherTab === 'local' ? 'check' : 'cloud'),
      el('span', '', isDemo ? uiText('デモライブラリ', 'Demo library') : labels[library.sync.status]),
    );
    syncPill.classList.toggle('sync-error', needsAttention);

    const local = library.sync.status === 'local';
    statusPanel.replaceChildren();
    const row = el('div', 'status-heading');
    row.append(
      el('span', `status-dot${needsAttention ? ' warning' : ''}`),
      el(
        'strong',
        '',
        isDemo
          ? uiText('プレビュー中', 'Preview')
          : local
            ? uiText('ローカルに保存中', 'Saved locally')
            : labels[library.sync.status],
      ),
    );
    statusPanel.append(
      row,
      el(
        'p',
        other && !isDemo ? 'sync-tab-action' : '',
        isDemo
          ? uiText('架空のデータで試せます', 'Try it with sample data')
          : other
            ? other.action
            : needsAttention
              ? uiText('クリックして接続を確認', 'Check connection')
              : local
                ? uiText('あなたのブラウザに保存します', 'Stored in this browser')
                : uiText('この画面を開いている間に同期', 'Syncs while open'),
      ),
    );

    statusPanel.onclick = openStorage;
    statusPanel.tabIndex = 0;
    statusPanel.setAttribute('role', 'button');
    statusPanel.setAttribute('aria-label', uiText('保存先の設定を開く', 'Open storage settings'));
    statusPanel.onkeydown = (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openStorage();
      }
    };

    panelUpdates.sync?.();
    panelUpdates.protection?.();
  }

  function update(next: SyncState) {
    const progressOnly = library.sync.status === 'syncing' && next.status === 'syncing' && next.progress;
    library.sync = next;
    if (!progressOnly) updateFirstSave(showingFirstCard);
    // 件数の更新では、設定全体の再描画や保護状態の再集計を繰り返さない。
    if (progressOnly && !isDemo) {
      const label = syncingLabel(next);
      for (const node of [
        syncPill.querySelector('span'),
        statusPanel.querySelector('.status-heading strong'),
      ])
        if (node && node.textContent !== label) node.textContent = label;
      panelUpdates.syncProgress?.();
      return;
    }
    renderStatus();
  }

  function start(login?: WebLogin) {
    // 同期が始められなくても、先に読み込んだ端末内のカードは使える。
    try {
      startSync(update, login);
    } catch (error) {
      library.sync = {
        status: 'error',
        message: userErrorMessage(error, uiText('同期を開始できませんでした', 'Couldn’t start sync')),
      };
      renderStatus();
    }
  }

  return {
    syncPill,
    statusPanel,
    tabNotice,
    firstSave: firstSave.panel,
    updateFirstSave,
    renderStatus,
    start,
  };
}
