import { backupState, type BackupState } from '../lib/auto-backup';
import { countPending } from '../lib/client';
import { currentLanguage, uiText } from '../lib/i18n';
import { backupCondition, lowSpace, usagePercent, usesSync } from '../lib/storage-health';
import { panelUpdates } from './dialogs';
import { button, el } from './elements';
import { library } from './library-state';
import { syncInProgress } from './sync-status';

// 保存領域の応答がないときも、判別できた項目だけで不具合報告を作れるようにする。
export async function checkStatus<T>(read: () => Promise<T>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), 3000);
    });
    return await Promise.race([read(), timeout]);
  } catch {
    return;
  } finally {
    clearTimeout(timer);
  }
}

export function browserUsage() {
  return checkStatus(async () => usagePercent(await navigator.storage?.estimate?.()));
}

function spaceWarning() {
  return uiText(
    'ブラウザの保存容量が残りわずかです。サイトデータを消す前に、別の場所にJSONLを保存してください。',
    'Browser storage is almost full. Save a JSONL backup elsewhere before clearing site data.',
  );
}

// 初回表示や実際の保存処理を待たせない。取り込み中は通知が続くので計測をまとめる。
export function spaceNotice(open: () => void) {
  const notice = button(spaceWarning(), 'space-notice', open, 'download');
  notice.hidden = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let revision = 0;
  const refresh = async () => {
    const current = ++revision;
    const percent = await browserUsage();
    if (revision === current) notice.hidden = !lowSpace(percent);
  };
  const queue = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      void refresh();
    }, 5000);
  };
  void refresh();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refresh();
  });
  return { notice, queue };
}

export function pendingChanges() {
  const line = el('p', 'pending-changes');
  const page = line.ownerDocument;
  let revision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function stop() {
    revision++;
    clearTimeout(timer);
    page.removeEventListener('visibilitychange', visible);
  }
  function visible() {
    if (!page.hidden && line.isConnected) void update();
  }
  panelUpdates.stopPendingChanges = stop;

  async function update() {
    if (panelUpdates.stopPendingChanges !== stop) return;
    stop();
    const current = revision;
    line.hidden = !usesSync(library.sync);
    if (line.hidden) return;
    const { status, otherTab, pendingMemoCount } = library.sync;
    const syncing = syncInProgress(library.sync);
    // 1件ずつ照合が済んでも同期状態は変わらない。表示中の設定だけでローカルの件数を読み直す。
    if (syncing) {
      page.addEventListener('visibilitychange', visible);
      if (page.hidden) return;
    }
    const pending = await checkStatus(countPending);
    if (current !== revision) return;
    if (syncing && line.isConnected && !page.hidden) timer = setTimeout(visible, 1000);
    const attention =
      status === 'error' || otherTab === 'error' || otherTab === 'review' || !!pendingMemoCount;
    line.classList.toggle(
      'health-warning',
      pending === undefined || (pending > 0 && (!syncing || attention)),
    );
    const text = pendingMessage(pending, syncing, attention, !!library.sync.fullCheck);
    if (line.textContent !== text) line.textContent = text;
  }
  return { line, update };
}

function pendingMessage(
  pending: number | undefined,
  syncing: boolean,
  attention: boolean,
  fullCheck: boolean,
) {
  if (pending === undefined)
    return uiText('同期待ちの件数を確認できません。', 'Could not check pending changes.');
  if (!pending) {
    if (syncing) {
      return uiText(
        'カードの確認待ちは0件です。同期が完了するまで一覧を開いておいてください。',
        'No cards awaiting verification. Keep the library open until sync finishes.',
      );
    }
    return uiText('この端末で送信待ちの変更はありません。', 'No changes waiting to upload on this device.');
  }
  const count = pending.toLocaleString(currentLanguage());
  if (attention && !syncing)
    return uiText(
      '保存先との確認待ち：{0}件。「保存先と同期」で接続やメモを確認してください。',
      'Awaiting verification: {0}. Check the connection or review notes in Storage & sync.',
      count,
    );
  return fullCheck
    ? uiText(
        '保存先との確認待ち：{0}件。全件照合では変更のないカードも確認します。完了まで一覧を開いておいてください。',
        'Awaiting verification: {0}. A full check includes unchanged cards. Keep the library open until sync finishes.',
        count,
      )
    : uiText(
        '保存先との確認待ち：{0}件。同期が終わるまで一覧を開いておいてください。',
        'Awaiting verification: {0}. Keep the library open until sync finishes.',
        count,
      );
}

function backupText(backup: BackupState | undefined, supported: boolean) {
  const condition = backupCondition(backup, supported);
  const messages = {
    unknown: uiText('自動バックアップを確認できません。', 'Could not check automatic backups.'),
    off: uiText('自動バックアップはオフです。', 'Automatic backups are off.'),
    paused: uiText('この版では自動バックアップは休止中です。', 'Automatic backups are paused in this build.'),
    locked: uiText(
      '暗号化した自動バックアップは休止中です。「バックアップとデータ管理」でパスワードを入力してください。',
      'Encrypted automatic backups are paused. Enter your password in Backups & data.',
    ),
    'folder-error': uiText(
      'フォルダーに保存できません。再選択して権限を確認してください。',
      'Could not write to the folder. Select it again to renew access.',
    ),
    'archive-error': uiText(
      '作成に失敗しました。空き容量と保存データを確認してください。',
      'Backup failed. Check free space and your library.',
    ),
    waiting: uiText('初回の自動バックアップはまだありません。', 'No automatic backup yet.'),
    overdue: uiText(
      '自動バックアップの確認が必要です。「今すぐ確認」を押してください。',
      'Check automatic backups with “Check now”.',
    ),
    on: uiText('自動バックアップはオンです。', 'Automatic backups are on.'),
  };
  const latest = backup?.history[0]?.at;
  const line = el('p', 'backup-health', messages[condition]);
  line.classList.toggle('health-warning', !['on', 'off', 'waiting'].includes(condition));
  if (latest && Number.isFinite(latest)) {
    line.append(
      ' ',
      uiText(
        '最新の自動保存：{0}',
        'Latest automatic backup: {0}',
        new Date(latest).toLocaleString(currentLanguage()),
      ),
    );
  }
  return line;
}

export function storageHealth(supported: boolean, showData: () => void, showSync: () => void) {
  const panel = el('section', 'storage-health');
  const header = el('div', 'health-heading');
  const usage = el('span');
  const backup = el('div');
  const warning = el('strong', 'health-warning', spaceWarning());
  warning.hidden = true;
  const pending = pendingChanges();
  header.append(el('strong', '', uiText('データの保存状況', 'Data safety')), usage);
  const actions = el('div', 'health-actions');
  const sync = button(uiText('同期を確認', 'Review sync'), 'button secondary small', showSync, 'cloud');
  actions.append(
    button(uiText('バックアップを確認', 'Review backups'), 'button secondary small', showData, 'download'),
    sync,
  );
  panel.append(header, warning, backup, pending.line, actions);

  const caution = el(
    'p',
    '',
    uiText(
      'サイトデータを消すと端末内のカードと履歴も消えます。JSONLを別の場所に保存しておきましょう。',
      'Clearing site data removes local cards and backup history. Keep a JSONL backup elsewhere.',
    ),
  );
  function render(backupInfo?: BackupState) {
    backup.replaceChildren(backupText(backupInfo, supported));
    if (library.posts.length && !backupInfo?.folder) backup.append(caution);
  }
  let updated = false;
  panelUpdates.backups = (state) => {
    updated = true;
    render(state);
  };
  void checkStatus(backupState).then((state) => {
    if (!updated) render(state);
  });
  void browserUsage().then((percent) => {
    warning.hidden = !lowSpace(percent);
    caution.hidden = !warning.hidden;
    usage.textContent =
      percent === undefined
        ? uiText('ブラウザの使用率は不明です', 'Browser usage unavailable')
        : uiText('ブラウザの保存容量を約{0}%使用中', 'About {0}% of browser storage used', percent);
  });
  panelUpdates.sync = () => {
    sync.hidden = !usesSync(library.sync);
    void pending.update();
  };
  panelUpdates.sync();
  return panel;
}
