import { webext } from '../lib/extension';
import { currentLanguage, uiText } from '../lib/i18n';
import type { CloudProvider } from '../lib/cloud-auth';
import { UserError } from '../lib/user-error';
import { isRegisteredProvider, providerOptions } from '../integrations/cloud';
import {
  choosePendingMemo,
  connectProvider,
  disconnectStorage,
  pendingMemoConflicts,
  syncNow,
  type PendingMemoConflict,
  type SyncState,
} from '../lib/sync';
import { action, panelUpdates, toast } from './dialogs';
import { button, el, icon } from './elements';
import { isDemo, library, memoEditors, providerNames, web } from './library-state';
import { policyLinks } from './preferences';
import { syncGuidance } from './sync-guidance';
import {
  otherTabInfo,
  reconnectLabel,
  syncAdvice,
  syncCompletion,
  syncingLabel,
  syncProgressText,
  tabGuidance,
} from './sync-status';
import { pendingChanges } from './storage-health';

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

function unavailableNotice() {
  return el(
    'p',
    'field-hint',
    uiText(
      'この拡張版では接続できません。Web版またはJSONLでの移行をご利用ください。',
      'Unavailable in this extension. Use the web app or transfer via JSONL.',
    ),
  );
}

// 同じカードでも、比較中にどちらかが更新されたら選び直してもらう。
function sameNotes(a: PendingMemoConflict, b: PendingMemoConflict) {
  return (
    a.id === b.id &&
    a.remoteYoutubeChannel === b.remoteYoutubeChannel &&
    a.remotePageImage === b.remotePageImage &&
    a.localMemo === b.localMemo &&
    a.remoteMemo === b.remoteMemo &&
    a.localUpdatedAt === b.localUpdatedAt &&
    a.remoteUpdatedAt === b.remoteUpdatedAt
  );
}

function pendingMemoPanel() {
  const element = el('section', 'pending-memos');
  const toggle = button('', 'button secondary pending-memos-toggle', () => {
    expanded = !expanded;
    update();
  });
  const list = el('div');
  list.id = 'pending-memo-list';
  toggle.setAttribute('aria-controls', list.id);
  element.append(toggle, list);

  let expanded = false;
  let saving = false;
  let group = 0;
  const rows = new Map<string, ReturnType<typeof comparison>>();

  function canConfirm() {
    return !saving && library.sync.status === 'connected' && isRegisteredProvider(library.sync.provider);
  }

  function comparison(conflict: PendingMemoConflict) {
    const field = el('fieldset', 'pending-memo');
    const card = library.posts.find((post) => post.id === conflict.id);
    const title = card?.kind === 'bookmark' ? card.title : card?.text.slice(0, 80);
    field.append(el('legend', '', title || card?.url || conflict.id));

    const options = el('div', 'pending-memo-options');
    const name = 'pending-memo-' + ++group;
    function option(side: 'local' | 'remote', label: string, memo: string, updatedAt: string) {
      const column = el('div');
      const radio = el('input', 'pending-memo-' + side);
      radio.type = 'radio';
      radio.name = name;
      const heading = el('label');
      heading.append(radio, el('strong', '', label));
      const text = el('p', 'pending-memo-text', memo || uiText('（メモはありません）', '(No note)'));
      text.tabIndex = 0;
      column.append(heading, el('small', '', new Date(updatedAt).toLocaleString(currentLanguage())), text);
      options.append(column);
      return radio;
    }
    const local = option(
      'local',
      uiText('この端末', 'This device'),
      conflict.localMemo,
      conflict.localUpdatedAt,
    );
    const remote = option(
      'remote',
      uiText('クラウド', 'Cloud'),
      conflict.remoteMemo,
      conflict.remoteUpdatedAt,
    );
    const result = el('p', 'field-hint');
    result.setAttribute('role', 'status');
    const actions = el('div', 'pending-memo-actions');
    const confirm = button(
      uiText('選択を確定', 'Confirm selection'),
      'button primary small pending-memo-confirm',
      () => void save(),
    );
    const clear = button(uiText('選択を解除', 'Clear selection'), 'button text-button small', () => {
      local.checked = remote.checked = false;
      refresh();
    });
    actions.append(confirm, clear);
    field.append(options, actions, result);
    options.addEventListener('change', refresh);

    function refresh() {
      clear.disabled = !local.checked && !remote.checked;
      confirm.disabled = clear.disabled || !canConfirm();
    }

    async function save() {
      if (!canConfirm() || (!local.checked && !remote.checked) || !field.isConnected) return;
      if (!pendingMemoConflicts().some((item) => sameNotes(conflict, item))) {
        update();
        return;
      }
      saving = true;
      field.disabled = true;
      update();
      try {
        await choosePendingMemo(conflict, local.checked ? 'local' : 'remote');
      } catch {
        result.textContent = uiText(
          '選択を確定できませんでした。もう一度確認してください。',
          'Could not confirm your selection. Review the notes again.',
        );
      } finally {
        saving = false;
        field.disabled = false;
        update();
      }
    }
    return { field, conflict, refresh, result };
  }

  function update() {
    const { pendingMemoCount = 0, status } = library.sync;
    element.hidden = isDemo || !pendingMemoCount || !['connected', 'syncing', 'error'].includes(status);
    if (element.hidden) expanded = false;
    toggle.textContent = expanded
      ? uiText('比較を閉じる', 'Close comparison')
      : uiText('メモを比較（{0}件）', 'Compare notes ({0})', String(pendingMemoCount));
    toggle.setAttribute('aria-expanded', String(expanded));
    list.hidden = !expanded;
    if (!expanded) {
      rows.clear();
      list.replaceChildren();
      return;
    }

    // 接続状態だけが変わるときは、選択・フォーカス・スクロール位置を維持する。
    if (!list.firstChild)
      list.append(
        el(
          'p',
          'field-hint',
          uiText(
            '確定すると、選んだメモをこの端末に保存し、次の同期でクラウドに反映します。',
            'The note you confirm is saved on this device and sent to the cloud on the next sync.',
          ),
        ),
      );
    const current = new Map(pendingMemoConflicts().map((item) => [item.id, item]));
    for (const [id, row] of rows) {
      if (!current.has(id)) {
        row.field.remove();
        rows.delete(id);
      }
    }
    for (const [id, item] of current) {
      const row = rows.get(id);
      if (row && sameNotes(row.conflict, item)) {
        row.refresh();
        continue;
      }
      const next = comparison(item);
      if (row) {
        row.field.replaceWith(next.field);
        next.result.textContent = uiText(
          'メモの状態が変わりました。もう一度確認してください。',
          'The notes changed. Review them again.',
        );
      } else list.append(next.field);
      rows.set(id, next);
      next.refresh();
    }
  }
  return { element, update };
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
    const { canLogin, configured, recommendation, benefits } = syncGuidance(web);
    const info = el('div', 'storage-info');
    const recommend = !isDemo && !suggested && !library.sync.provider && recommendation;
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
      el(
        'p',
        '',
        uiText(
          '削除も同期されるため、大切なカードは別にバックアップを残してください。',
          'Deletions sync across devices, so keep a separate backup of important cards.',
        ),
      ),
    );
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
    const pending = pendingMemoPanel();
    const changes = pendingChanges();
    panel.append(status, pending.element);

    const providerTabs = el('div', 'provider-tabs');
    providerTabs.setAttribute('role', 'tablist');
    providerTabs.setAttribute('aria-label', uiText('クラウドの保存先', 'Cloud storage'));
    const providerPanel = el('div', 'provider-panel');
    providerPanel.id = 'provider-panel';
    providerPanel.setAttribute('role', 'tabpanel');

    let input: HTMLInputElement | undefined;
    let connect: HTMLButtonElement;
    let switchingNote: HTMLParagraphElement;
    let submitting = false;
    const providerButtons = new Map<CloudProvider, HTMLButtonElement>();

    function availabilityLabel(provider: CloudProvider) {
      if (!configured(provider)) return uiText('利用できません', 'Unavailable');
      if (library.sync.otherTab) return uiText('別タブで操作', 'Use first tab');
      return uiText('接続できます', 'Available');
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

      const mark = el('span', `provider-mark ${provider}`);
      if (provider === 'remotestorage') mark.append(icon('cloud'));
      else mark.textContent = provider === 'googledrive' ? 'G' : 'D';
      const words = el('span', 'provider-card-text');
      words.append(
        el('strong', '', providerNames[provider]),
        el('small', 'provider-card-note', availabilityLabel(provider)),
      );
      btn.replaceChildren(mark, words);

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

    function updateSummary(current?: CloudProvider) {
      const other = otherTabInfo(library.sync);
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
      updateSummary(current);
      pending.update();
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
      const connecting = submitting || (library.sync.status === 'connecting' && current === selectedProvider);
      const label = connecting
        ? uiText('接続しています…', 'Connecting…')
        : configured(selectedProvider)
          ? library.sync.needsReconnect && current === selectedProvider
            ? reconnectLabel()
            : uiText('{0}に接続', 'Connect to {0}', providerNames[selectedProvider])
          : uiText('利用できません', 'Unavailable');
      connect.replaceChildren(icon('cloud'), el('span', '', label));
    }

    function appendAddressField(form: HTMLFormElement) {
      const label = el('label', 'field-label', uiText('remoteStorageのアドレス', 'remoteStorage address'));
      label.htmlFor = 'storage-address';
      input = el('input', 'text-input');
      input.id = 'storage-address';
      input.type = 'text';
      input.autocomplete = 'off';
      input.placeholder = uiText('あなたのID@保存先のドメイン', 'you@provider.example');
      input.value = storageAddressDraft;
      input.required = true;

      input.addEventListener('input', () => {
        userSelected = true;
        storageAddressDraft = input?.value ?? storageAddressDraft;
      });

      if (!canLogin) form.append(unavailableNotice());
      form.append(
        label,
        input,
        el(
          'p',
          'field-hint',
          uiText(
            'remoteStorage対応サービスのアドレスを入力してください。保存先の認証画面で接続を許可します。',
            'Enter your remoteStorage address and approve access on your provider’s page.',
          ),
        ),
      );

      // 接続先はアドレスごとに異なる。ブラウザが許可を求める前に範囲を伝える。
      if (!web && webext()?.runtime?.id && canLogin) {
        form.append(
          el(
            'p',
            'field-hint',
            uiText(
              '接続先がサービスごとに異なるため、拡張版ではすべてのHTTPSサイトへのアクセス許可を求めます。',
              'Providers use different servers, so this extension requests access to all HTTPS sites.',
            ),
          ),
        );
      }
    }

    function appendCloudDetails(form: HTMLFormElement) {
      const description =
        selectedProvider === 'googledrive'
          ? uiText(
              'マイドライブの「remotestorage / truefav」フォルダに保存します。',
              'Files are stored in My Drive under remotestorage / truefav.',
            )
          : uiText(
              'Dropboxアカウントで接続して、専用のアプリフォルダへ保存します。',
              'Connect your Dropbox account to save to a dedicated app folder.',
            );
      form.append(
        el('h4', 'provider-heading', providerNames[selectedProvider]),
        el('p', 'provider-description', description),
      );

      if (selectedProvider === 'googledrive') {
        const scopeNote = el('div', 'provider-permission-note');
        scopeNote.append(
          icon('cloud'),
          el(
            'p',
            '',
            uiText(
              'TrueFavが作成したファイルと、あなたがTrueFavにアクセスを許可したファイルだけを閲覧・編集できます。',
              'TrueFav can only access files it creates or files you explicitly allow.',
            ),
          ),
        );
        form.append(scopeNote);
      }
    }

    function renderProvider() {
      providerPanel.replaceChildren();
      providerPanel.setAttribute('aria-labelledby', `provider-tab-${selectedProvider}`);
      input = undefined;

      const form = el('form', 'connection-form');
      if (selectedProvider === 'remotestorage') {
        appendAddressField(form);
      } else if (configured(selectedProvider)) {
        appendCloudDetails(form);
      } else {
        // 認証の設定は配布元が行う。接続できない保存先への切り替えは促さない。
        form.append(
          el(
            'p',
            'provider-description',
            uiText(
              'この版では{0}に接続できません。',
              '{0} is unavailable in this version.',
              providerNames[selectedProvider],
            ),
          ),
        );
      }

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
    panelUpdates.syncProgress = updateProgress;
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
          '管理画面を開いている間に同期します。保存先を切り替えると、記事本文を含む手元のコレクションを新しい保存先にも同期します。',
          'Sync runs while the library is open. Switching storage also sends your existing library and article text to the new provider.',
        ),
      ),
    );
  };
}
