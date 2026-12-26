import { isRegisteredProvider, providerOptions } from '../integrations/cloud';
import type { CloudProvider } from '../lib/cloud-auth';
import { uiText } from '../lib/i18n';
import { connectProvider, disconnectStorage, syncNow } from '../lib/sync';
import { UserError } from '../lib/user-error';
import { action, panelUpdates, toast } from './dialogs';
import { button, el, icon } from './elements';
import { isDemo, library, memoEditors, providerNames, web } from './library-state';
import { policyLinks } from './preferences';
import { pendingMemoPanel } from './storage-conflicts';
import { migrationPanel } from './storage-migration';
import { appendProviderFields, providerMark } from './storage-provider';
import { storageStatus } from './storage-status';
import { syncGuidance } from './sync-guidance';
import { reconnectLabel } from './sync-status';

// Web版の認証は同じタブから移動する。設定と一覧のどちらから始めても下書きを残す。
export async function connectFromLibrary(provider: CloudProvider, address?: string) {
  if (web && memoEditors.size)
    throw new UserError(
      uiText(
        '編集中のメモを保存するか、編集をキャンセルしてから接続してください。',
        'Save or cancel your note edits before connecting.',
      ),
    );
  if (web && library.transferring)
    throw new UserError(
      uiText('バックアップの処理が終わるまでお待ちください。', 'Wait for the backup to finish.'),
    );
  await connectProvider(provider, address);
}

// 同期される範囲と、バックアップを別に残す理由を接続前に伝える。
function storageInfo(
  { recommendation, benefits }: ReturnType<typeof syncGuidance>,
  suggested?: CloudProvider,
) {
  const info = el('div', 'storage-info');
  const recommend = !isDemo && !suggested && !library.sync.provider && recommendation;
  const backup = el('p');
  info.append(
    icon('cloud'),
    el('h3', '', recommend || uiText('あなたの保存先につなぐ', 'Connect your storage')),
  );
  if (recommend) info.append(el('p', '', benefits));
  info.append(
    el(
      'p',
      '',
      uiText(
        '接続すると、保存済みのカード、タグ、記事本文、メモ、添付画像、ゴミ箱、削除記録を同期します。AIに共有しないメモや画像も含みます。端末だけで使う場合は接続不要です。',
        'Sync includes existing cards, tags, articles, notes, attachments, trash and deletion records, even notes and images hidden from AI. Stay disconnected to keep these on this device.',
      ),
    ),
    backup,
  );

  function updateBackupAdvice(beforeConnection: boolean) {
    backup.textContent = beforeConnection
      ? uiText(
          '削除も同期されます。接続前にバックアップを取り、すべての端末でTrueFavを最新版に更新してください。',
          'Deletions sync across devices. Before connecting, back up your cards and update TrueFav on all devices.',
        )
      : uiText(
          '削除も同期されるため、大切なカードは別にバックアップを残してください。',
          'Deletions sync across devices, so keep a separate backup of important cards.',
        );
  }
  updateBackupAdvice(false);
  return { info, updateBackupAdvice };
}

// 同じダイアログでタブを切り替えても入力中の接続先を保持する。
export function createStoragePanel(
  box: HTMLDialogElement,
  reloadStorage: () => void,
  suggested?: CloudProvider,
) {
  let selectedProvider =
    suggested ?? (isRegisteredProvider(library.sync.provider) ? library.sync.provider : providerOptions[0]);
  let userSelected = !!suggested;
  let storageAddressDraft =
    !library.sync.provider || library.sync.provider === 'remotestorage' ? library.sync.address || '' : '';

  return function showStorage(panel: HTMLElement) {
    const guidance = syncGuidance(web);
    const { configured } = guidance;
    const { info, updateBackupAdvice } = storageInfo(guidance, suggested);
    panel.append(info, policyLinks(true));
    if (suggested)
      panel.append(
        el(
          'p',
          'notice',
          uiText(
            'Web版の保存先は{0}です。Web版と同じアカウントか確認してから接続してください。同期すると、両方の一覧に変更や削除が反映されます。',
            'The web app uses {0}. Check that you use the same account before connecting. Sync applies changes and deletions to both libraries.',
            providerNames[suggested],
          ),
        ),
      );

    const status = storageStatus();
    const pending = pendingMemoPanel();
    const migration = migrationPanel();
    panel.append(status.element, migration.element, pending.element);

    const providerTabs = el('div', 'provider-tabs');
    providerTabs.setAttribute('role', 'tablist');
    providerTabs.setAttribute('aria-label', uiText('クラウドの保存先', 'Cloud storage'));
    const providerPanel = el('div', 'provider-panel');
    providerPanel.id = 'provider-panel';
    providerPanel.setAttribute('role', 'tabpanel');

    let connect: HTMLButtonElement;
    let switchingNote: HTMLParagraphElement;
    let submitting = false;
    const providerButtons = new Map<CloudProvider, HTMLButtonElement>();

    function availabilityLabel(provider: CloudProvider) {
      if (!configured(provider)) return uiText('利用できません', 'Unavailable');
      if (library.sync.otherTab) return uiText('別タブで操作', 'Use first tab');
      return uiText('接続できます', 'Available');
    }

    function connectLabel(current?: CloudProvider) {
      if (submitting || (library.sync.status === 'connecting' && current === selectedProvider))
        return uiText('接続しています…', 'Connecting…');
      if (!configured(selectedProvider)) return uiText('利用できません', 'Unavailable');
      if (library.sync.needsReconnect && current === selectedProvider) return reconnectLabel();
      return uiText('{0}に接続', 'Connect to {0}', providerNames[selectedProvider]);
    }

    // 画面表示と送信時に同じ条件を使う。同期中は接続の解除だけを許可する。
    function connectionControls() {
      const { status, provider, address } = library.sync;
      // 接続先のアドレスだけを記録した旧設定は remoteStorage として扱う。
      const current = status === 'local' ? undefined : (provider ?? (address ? 'remotestorage' : undefined));
      const anotherProvider = !!current && current !== selectedProvider;
      const connected = current === selectedProvider && (status === 'connected' || status === 'syncing');

      const canDisconnect = !isDemo && !submitting && status !== 'standby' && status !== 'connecting';
      const canSync =
        canDisconnect &&
        status !== 'syncing' &&
        !library.sync.needsReconnect &&
        isRegisteredProvider(current);
      const canConnect =
        canDisconnect &&
        status !== 'syncing' &&
        !connected &&
        !anotherProvider &&
        configured(selectedProvider);
      return { current, anotherProvider, connected, canDisconnect, canSync, canConnect };
    }

    // サービスの選択だけでは接続先を変えない。接続処理はフォームの送信時に始める。
    for (const provider of providerOptions) {
      const btn = button('', 'provider-card', () => {
        userSelected = true;
        selectedProvider = provider;
        renderProvider();
      });
      btn.id = `provider-tab-${provider}`;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-controls', 'provider-panel');

      const words = el('span', 'provider-card-text');
      words.append(
        el('strong', '', providerNames[provider]),
        el('small', 'provider-card-note', availabilityLabel(provider)),
      );
      btn.replaceChildren(providerMark(provider), words);

      btn.addEventListener('keydown', (event) => {
        if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const count = providerOptions.length;
        const step = event.key === 'ArrowRight' ? 1 : -1;
        const next =
          event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? count - 1
              : (providerOptions.indexOf(selectedProvider) + step + count) % count;
        selectedProvider = providerOptions[next];
        renderProvider();
        providerButtons.get(selectedProvider)?.focus();
      });

      providerButtons.set(provider, btn);
      providerTabs.append(btn);
    }

    const buttons = el('div', 'storage-actions');
    const syncBtn = button(
      uiText('今すぐ同期', 'Sync now'),
      'button secondary',
      () =>
        void action(async () => {
          if (!isDemo) {
            await syncNow();
            toast(uiText('同期を開始しました', 'Sync started'));
          }
        }),
      'refresh',
    );

    const disconnectBtn = button(
      uiText('接続を解除', 'Disconnect'),
      'button text-button',
      () =>
        void action(async () => {
          if (isDemo) return;
          await disconnectStorage();
          reloadStorage();
          toast(uiText('接続を解除しました', 'Disconnected'));
        }),
    );
    buttons.append(syncBtn, disconnectBtn);

    function updateProviderTabs(current?: CloudProvider) {
      for (const [provider, btn] of providerButtons) {
        const chosen = provider === selectedProvider;
        btn.classList.toggle('active', chosen);
        btn.setAttribute('aria-selected', String(chosen));
        btn.tabIndex = chosen ? 0 : -1;

        // 選択しているタブと、実際に接続しているサービスを区別して表示する。
        const note = btn.querySelector<HTMLElement>('.provider-card-note')!;
        const providerConnected =
          current === provider && ['connected', 'syncing'].includes(library.sync.status);
        note.textContent = providerConnected ? uiText('接続中', 'Connected') : availabilityLabel(provider);
        note.classList.toggle('is-connected', providerConnected);
      }
    }

    function updateStatus() {
      if (!box.open) return;

      const { current, anotherProvider, connected, canDisconnect, canSync, canConnect } =
        connectionControls();
      // 認証から戻った直後やタブの引き継ぎ後は、接続先があとから判明する。
      // 利用者がすでに選んだタブや入力中のアドレスは変更しない。
      if (!userSelected && anotherProvider && isRegisteredProvider(current)) {
        selectedProvider = current;
        renderProvider();
        return;
      }
      status.update(current);
      updateBackupAdvice(
        canConnect && (selectedProvider === 'googledrive' || selectedProvider === 'dropbox'),
      );
      pending.update();
      migration.update();
      updateProviderTabs(current);

      // 同梱されていない保存先への再送は止め、利用者による接続解除は残す。
      buttons.hidden = !current;
      syncBtn.hidden = !!library.sync.needsReconnect;
      syncBtn.disabled = !canSync;
      disconnectBtn.disabled = !canDisconnect;
      if (!providerOptions.length) return;

      switchingNote.hidden = !anotherProvider || !configured(selectedProvider);
      switchingNote.textContent = !switchingNote.hidden
        ? uiText(
            '{0}への接続を解除すると、{1}に切り替えられます。',
            'Disconnect {0} before switching to {1}.',
            providerNames[current!],
            providerNames[selectedProvider],
          )
        : '';

      // 正常に接続できている間は、同じ保存先への接続を求めない。
      connect.hidden = connected;
      connect.disabled = !canConnect;
      connect.replaceChildren(icon('cloud'), el('span', '', connectLabel(current)));
    }

    function renderProvider() {
      providerPanel.replaceChildren();
      providerPanel.setAttribute('aria-labelledby', `provider-tab-${selectedProvider}`);

      const form = el('form', 'connection-form');
      const input = appendProviderFields(
        form,
        selectedProvider,
        configured(selectedProvider),
        storageAddressDraft,
      );
      input?.addEventListener('input', () => {
        userSelected = true;
        storageAddressDraft = input.value;
      });

      switchingNote = el('p', 'provider-switch-note');
      connect = button('', 'button primary', undefined, 'cloud');
      connect.type = 'submit';
      form.append(switchingNote, connect);

      form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!connectionControls().canConnect) return;

        // 認証中にタブを切り替えても、結果の通知には送信時の接続先を使う。
        const provider = selectedProvider;
        const address = input?.value.trim();
        submitting = true;
        updateStatus();

        void action(async () => {
          try {
            await connectFromLibrary(provider, address);
            if (!web) toast(uiText('{0}に接続しました', 'Connected to {0}', providerNames[provider]));
          } finally {
            submitting = false;
            if (box.open) updateStatus();
          }
        });
      });

      providerPanel.append(form);
      updateStatus();
    }

    panel.append(providerTabs, providerPanel, buttons);
    panelUpdates.sync = updateStatus;
    panelUpdates.syncProgress = status.updateProgress;
    if (providerOptions.length) renderProvider();
    else {
      providerTabs.hidden = true;
      info.hidden = true;
      providerPanel.removeAttribute('role');
      providerPanel.replaceChildren(
        el(
          'p',
          'field-hint',
          uiText(
            'この版にはクラウド同期が含まれていません。データはJSONLで移行できます。',
            'This build has no cloud sync. Use JSONL to transfer your data.',
          ),
        ),
      );
      updateStatus();
      return;
    }

    panel.append(
      el(
        'p',
        'field-hint storage-footnote',
        uiText(
          '一覧を開いている間に同期します。別のタブに移るときも未送信の変更があれば同期を始めます。同期が終わるまで一覧は閉じないでください。保存先を切り替えると、記事本文を含む手元のコレクションを新しい保存先にも同期します。',
          'Sync runs while the library is open. Switching tabs starts sync if changes are pending. Keep the library open until sync finishes. Switching storage also sends your existing library and article text to the new provider.',
        ),
      ),
    );
  };
}
