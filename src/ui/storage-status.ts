import { isRegisteredProvider } from '../integrations/cloud';
import type { CloudProvider } from '../lib/cloud-auth';
import { currentLanguage, uiText } from '../lib/i18n';
import type { SyncState } from '../lib/sync';
import { panelUpdates } from './dialogs';
import { el } from './elements';
import { isDemo, library, providerNames } from './library-state';
import { pendingChanges } from './storage-health';
import {
  otherTabInfo,
  syncAdvice,
  syncCompletion,
  syncingLabel,
  syncProgressText,
  syncSummary,
  tabGuidance,
} from './sync-status';

// 状態の変化は見出しや次の操作も更新する。進捗だけなら件数と通信状況だけを差し替える。
export function storageStatus() {
  const changes = pendingChanges();
  const status = el('div', 'connection-status');
  const progress = el('p', 'sync-progress');
  const advice = el('p', 'sync-advice');

  function updateAdvice() {
    const text =
      library.sync.status === 'error' && !isRegisteredProvider(library.sync.provider)
        ? ''
        : syncAdvice(library.sync);
    advice.hidden = !text;
    if (advice.textContent !== text) advice.textContent = text;
  }

  panelUpdates.stopSyncAdvice?.();
  const browser = window;
  browser.addEventListener('online', updateAdvice);
  browser.addEventListener('offline', updateAdvice);
  panelUpdates.stopSyncAdvice = () => {
    browser.removeEventListener('online', updateAdvice);
    browser.removeEventListener('offline', updateAdvice);
  };

  // 読み上げでは状態の移行だけを通知し、件数の更新で操作を中断しない。
  progress.setAttribute('aria-live', 'off');
  function updateProgress() {
    const text = syncProgressText(library.sync);
    progress.hidden = !text;
    if (progress.textContent !== text) progress.textContent = text;
    updateAdvice();
  }
  status.setAttribute('role', 'status');
  const statusLabels: Record<Exclude<SyncState['status'], 'syncing'>, string> = {
    local: uiText('現在はこの端末だけに保存しています', 'Saved only on this device'),
    connecting: uiText('接続しています…', 'Connecting…'),
    connected: uiText('保存先に接続しています', 'Storage connected'),
    error: uiText('接続または同期を確認してください', 'Check your connection or sync'),
    standby: uiText('接続状態を確認中…', 'Checking connection…'),
  };

  function update(current?: CloudProvider) {
    const other = otherTabInfo(library.sync);
    const wasOpen = status.querySelector<HTMLDetailsElement>('.sync-summary')?.open;
    status.classList.toggle('has-error', library.sync.status === 'error' || !!other?.attention);
    const label =
      library.sync.status === 'syncing'
        ? syncingLabel(library.sync, true)
        : statusLabels[library.sync.status];
    status.replaceChildren(el('strong', '', other?.label ?? label));
    if (library.sync.status === 'syncing') {
      status.append(progress);
      updateProgress();
    }
    if (other) status.append(...tabGuidance(other));
    if (current)
      status.append(
        el('p', 'connected-provider', uiText('保存先：{0}', 'Storage: {0}', providerNames[current])),
      );
    if (library.sync.address) status.append(el('p', '', library.sync.address));
    if (library.sync.message) status.append(el('p', '', library.sync.message));
    if (!isDemo && (library.sync.status === 'syncing' || library.sync.status === 'error')) {
      updateAdvice();
      status.append(advice);
    }
    if (!isDemo) {
      status.append(changes.line);
      void changes.update();
    }
    if (library.sync.needsReconnect) {
      status.append(
        el(
          'p',
          '',
          uiText(
            '変更はこの端末に保存されます。同期を再開するには、同じアカウントで再接続してください。',
            'Changes are saved on this device. Reconnect with the same account to resume sync.',
          ),
        ),
      );
    }

    const completed = syncCompletion(library.sync);
    if (completed) status.append(el('small', '', completed));
    const details = syncSummary(library.sync);
    if (details) {
      details.open = !!wasOpen;
      status.append(details);
    }

    // Web版の同期担当だけがGoogleから通知された期限を持つ。期限前に失効することもある。
    const { driveExpiresAt } = library.sync;
    if (current !== 'googledrive' || library.sync.status === 'standby' || !driveExpiresAt) return;
    const expiry = new Date(driveExpiresAt);
    if (expiry.getTime() > 0)
      status.append(
        el(
          'small',
          '',
          uiText(
            '認証期限の目安：{0}',
            'Estimated authorization expiry: {0}',
            expiry.toLocaleString(currentLanguage()),
          ),
        ),
      );
  }

  return { element: status, update, updateProgress };
}
