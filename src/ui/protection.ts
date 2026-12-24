import { backupStamp } from './backup-age';
import { backupState } from '../lib/auto-backup';
import { countUnconfirmed, fileRecords } from '../lib/backup-record';
import { currentLanguage, uiText } from '../lib/i18n';
import { articleSnapshot, pendingIds } from '../lib/repository';
import { activeSyncAccount } from '../lib/sync';
import { panelUpdates } from './dialogs';
import { button, el } from './elements';
import { library } from './library-state';
import { checkStatus } from './storage-health';
import { syncCompletion, syncInProgress } from './sync-status';

function stamp(time?: string | number) {
  return time
    ? new Date(time).toLocaleString(currentLanguage(), { dateStyle: 'medium', timeStyle: 'short' })
    : '—';
}

export function protectionPanel(showSync: () => void) {
  const panel = el('section', 'storage-health protection');
  const heading = el('div', 'health-heading');
  heading.append(el('strong', '', uiText('データの保護状況', 'Data protection')));
  const count = el('div');
  count.id = 'protection-count';
  count.setAttribute('role', 'status');
  const sync = el('div'),
    file = el('div'),
    local = el('div'),
    download = el('div');
  const actions = el('div', 'health-actions');
  actions.append(
    button(uiText('同期を設定', 'Sync settings'), 'button secondary', showSync),
    button(
      uiText('バックアップへ', 'Go to backup'),
      'button secondary',
      () => {
        const target = panel.parentElement?.querySelector<HTMLElement>('#backup-shortcuts');
        target?.scrollIntoView({ block: 'center' });
        target?.focus({ preventScroll: true });
      },
      'download',
    ),
  );
  panel.append(
    heading,
    count,
    sync,
    file,
    local,
    download,
    el(
      'div',
      '',
      uiText(
        '現在の同期先と、最後に書き込みを確認したファイルで集計します。ファイルが今も残っているかは確認できません。ブラウザ内の自動バックアップは件数に含めません。',
        'Based on the current sync account and the last confirmed file write. TrueFav cannot check if that file still exists. Backups inside this browser do not count.',
      ),
    ),
    actions,
  );

  // データ管理を開いたときだけ照合し、同期や復元で連続する通知をまとめる。
  let revision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  async function refresh(current: number) {
    const state = library.sync;
    const syncing = syncInProgress(state);
    const [records, backups, details] = await Promise.all([
      checkStatus(fileRecords),
      checkStatus(backupState),
      syncing
        ? undefined
        : checkStatus(() => Promise.all([articleSnapshot(), pendingIds(), activeSyncAccount(state)])),
    ]);
    if (current !== revision || panelUpdates.protection !== queue) return;
    const unknown = uiText('確認できません', 'Unavailable');
    sync.textContent = syncCompletion(state) ?? uiText('最終同期：{0}', 'Last sync: {0}', '—');
    file.textContent = uiText(
      'ファイルへの最終保存　{0}',
      'Last file saved · {0}',
      records ? (records.receipt ? backupStamp(records.receipt.at) : '—') : unknown,
    );
    local.textContent = uiText(
      'ブラウザ内の自動バックアップ　{0}',
      'Automatic backup in this browser · {0}',
      backups ? (backups.history[0] ? backupStamp(backups.history[0].at) : '—') : unknown,
    );
    download.hidden = !(records?.download && records.download > (records.receipt?.at ?? 0));
    if (!download.hidden)
      download.textContent = uiText(
        'ダウンロード開始　{0}。完了は確認できないため、保存先をご確認ください。',
        'Download started · {0}. Check your downloads to confirm it finished.',
        stamp(records?.download),
      );
    // 同期中は activeSyncAccount が未確定。全カードが未保護になったように表示しない。
    if (syncing) {
      count.classList.remove('health-warning');
      count.textContent = uiText(
        '同期中です。完了後にブラウザ外への保存状況を確認します。',
        'Sync in progress. Copies outside this browser will be checked when sync finishes.',
      );
      return;
    }
    if (!records || !details || library.loadFailed) {
      count.textContent = uiText(
        'ブラウザ外への保存状況を確認できません。',
        'Could not check copies outside this browser.',
      );
      return;
    }
    const [articles, pending, account] = details;
    const missing = countUnconfirmed(library.posts, articles, pending, account, records.receipt);
    count.classList.toggle('health-warning', missing > 0);
    count.textContent = uiText(
      'ブラウザ外への保存を確認できないカード　{0}件 / 全{1}件',
      'Cards without a confirmed copy outside this browser · {0} of {1}',
      missing.toLocaleString(currentLanguage()),
      library.posts.length.toLocaleString(currentLanguage()),
    );
  }
  function queue() {
    revision++;
    if (timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      void refresh(revision);
    }, 120);
  }
  panelUpdates.protection = queue;
  queue();
  return panel;
}
