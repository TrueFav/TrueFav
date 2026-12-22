import { inspectionResult } from './backup-inspection';
import type { BackupJob } from '../integrations/automation/contract';
import { currentLanguage, uiText } from '../lib/i18n';
import {
  backupState,
  clearRecoveryHistory,
  enableBackups,
  recoveryFile,
  type BackupState,
} from '../lib/auto-backup';
import { restoreBackup } from '../lib/backup';
import { confirmBackupRestore } from './backup-flow';
import { action, panelUpdates, toast } from './dialogs';
import { button, download, el } from './elements';
import { library, type LibraryView } from './library-state';

export function recoveryControls(panel: HTMLElement, { refresh }: LibraryView, job?: BackupJob) {
  const box = el('div', 'recovery-panel');
  panel.append(box);

  const show = (state: BackupState) => {
    panelUpdates.protection?.();
    box.replaceChildren();
    // 復元や保存先の選択を二重に実行しない。キャンセル時も保存済みの設定から画面を戻す。
    const run = (work: () => Promise<void>) =>
      void action(async () => {
        if (box.getAttribute('aria-busy') === 'true') return;
        box.setAttribute('aria-busy', 'true');
        for (const node of box.querySelectorAll('button,input')) (node as HTMLButtonElement).disabled = true;

        const progress = el('p', 'field-hint', uiText('処理中…', 'Working…'));
        progress.setAttribute('role', 'status');
        box.append(progress);

        try {
          await work();
        } catch (error) {
          if (!(error instanceof DOMException && error.name === 'AbortError')) throw error;
        } finally {
          box.removeAttribute('aria-busy');
          show(await backupState());
        }
      });

    function stopButton() {
      return button(
        uiText('自動バックアップを停止', 'Stop automatic backups'),
        'button secondary small',
        () =>
          run(async () => {
            await enableBackups(false);
          }),
      );
    }

    // 作成機能を外した版でも、過去のバックアップを取り出し、保存先との連携を解除できる。
    if (job) {
      try {
        job.showSettings(box, state, run);
      } catch {
        // 設定欄の表示に失敗した場合も停止と履歴からの復元は使えるようにする。
        box.replaceChildren(
          el(
            'p',
            'recovery-error',
            uiText('自動バックアップを確認できません。', 'Could not check automatic backups.'),
          ),
        );
        if (state.enabled || state.folder) box.append(stopButton());
      }
    } else if (state.enabled || state.folder) {
      box.append(
        el(
          'p',
          'field-hint',
          uiText(
            'この版では自動バックアップを作成しません。対応版に戻ると自動保存が再開します。',
            'This build skips automatic backups. They resume when you return to a supported build.',
          ),
        ),
        stopButton(),
      );
    } else if (!state.history.length) {
      box.remove();
      return;
    }

    // 自動作成をオフにしても、すでに残っている履歴から復元できる。
    if (!state.enabled && !state.history.length) return;
    box.append(
      el(
        'p',
        'field-hint',
        uiText(
          'バックアップは暗号化されず、後から削除したカードも古い世代に残ります。ブラウザのデータを消すと端末内の履歴も消えます。',
          'Backups are unencrypted. Older copies can contain deleted cards. Clearing browser data removes local history.',
        ),
      ),
    );

    if (!state.history.length) return;
    box.append(
      el(
        'p',
        'field-hint',
        uiText(
          '復元では既存カードを上書きしません。破損時はJSONLをダウンロードして、空の環境に取り込めます。',
          'Restore keeps existing cards. To recover from corruption, download a JSONL copy and import it into an empty library.',
        ),
      ),
    );

    for (const point of state.history) {
      const row = el('div', 'recovery-point');
      const date = new Date(point.at);
      const title = el('div');
      title.append(
        el('strong', '', date.toLocaleString(currentLanguage())),
        el(
          'small',
          '',
          uiText(
            '{0}件 · 本文{1}件 · {2} MB',
            '{0} cards · {1} articles · {2} MB',
            point.count,
            point.articles,
            (point.size / 1048576).toFixed(2),
          ),
        ),
      );

      row.append(
        title,
        button(uiText('復元せずに検査', 'Check without restoring'), 'button secondary small', () =>
          run(async () => {
            await recoveryFile(point);
            toast(inspectionResult(point));
          }),
        ),
        button(
          'JSONL',
          'button secondary small',
          () =>
            run(async () => {
              download(
                await recoveryFile(point),
                'truefav-' + date.toISOString().replace(/[:.]/g, '-') + '.jsonl',
                'application/octet-stream',
              );
            }),
          'download',
        ),
        button(uiText('復元', 'Restore'), 'button secondary small', () =>
          run(async () => {
            // 履歴からの復元とファイルの取り込みが同時に走らないよう、同じフラグを使う。
            if (library.transferring) {
              toast(
                uiText('バックアップの処理が終わるまでお待ちください。', 'Wait for the backup to finish.'),
              );
              return;
            }
            library.transferring = true;
            try {
              const file = await recoveryFile(point);
              const changes = await restoreBackup(file, confirmBackupRestore);

              if (changes) {
                await refresh();
                toast(
                  uiText(
                    'カード{0}件、本文{1}件を復元しました。',
                    'Restored {0} cards and {1} articles.',
                    changes.imported,
                    changes.restored,
                  ),
                );
              }
            } finally {
              library.transferring = false;
            }
          }),
        ),
      );
      box.append(row);
    }

    box.append(
      button(
        uiText('自動バックアップを停止して履歴を削除', 'Stop and clear local backup history'),
        'button danger-quiet small',
        () => {
          if (
            confirm(
              uiText(
                'このブラウザの自動バックアップをすべて削除しますか？ 保存中のカードとフォルダーのファイルは残ります。',
                'Clear all automatic backups in this browser? Your library and folder files will remain.',
              ),
            )
          )
            run(async () => {
              await clearRecoveryHistory();
            });
        },
      ),
    );
  };

  // 操作中は run の終了時に描き直すため、自動処理の通知では画面を差し替えない。
  panelUpdates.backups = (state) => {
    if (box.isConnected && !box.hasAttribute('aria-busy')) show(state);
  };

  void backupState()
    .then(show)
    .catch(() => {
      box.textContent = uiText('自動バックアップを確認できません。', 'Could not check automatic backups.');
    });
}
