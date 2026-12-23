import { openedProfile } from '../lib/profile-context';
import { inspectionResult } from './backup-inspection';
import { backupPassword } from './backup-password';
import { passwordField } from './password-field';
import type { BackupJob } from '../integrations/automation/contract';
import { currentLanguage, uiText } from '../lib/i18n';
import {
  backupState,
  clearRecoveryHistory,
  enableBackups,
  encryptRecovery,
  recoveryArchive,
  recoveryFile,
  recoveryLocked,
  unlockRecovery,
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

    function clearButton() {
      return button(
        uiText('自動バックアップを停止して履歴を削除', 'Stop and clear local backup history'),
        'button danger-quiet small',
        () => {
          const message = openedProfile()
            ? uiText(
                'この一覧の自動バックアップ履歴と暗号化設定を削除しますか？ 他の一覧・カード・外部ファイルは残ります。',
                'Delete automatic backups and backup encryption settings for this profile? Other libraries, cards and external files will remain.',
              )
            : state.protection
              ? uiText(
                  'このブラウザの自動バックアップをすべて削除し、暗号化の設定も消しますか？ カードや外部ファイルは残ります。再開時には暗号化を設定し直してください。',
                  'Delete all automatic backups in this browser and reset encryption? Cards and external files will remain. Set up encryption again before restarting backups.',
                )
              : uiText(
                  'このブラウザの自動バックアップをすべて削除しますか？ 保存中のカードとフォルダーのファイルは残ります。',
                  'Clear all automatic backups in this browser? Your library and folder files will remain.',
                );
          if (confirm(message))
            run(async () => {
              await clearRecoveryHistory();
            });
        },
      );
    }

    if (recoveryLocked(state)) {
      const form = el('form', 'profile-column');
      const input = el('input', 'text-input');
      input.type = 'password';
      input.autocomplete = 'current-password';
      input.required = true;
      input.maxLength = 1024;
      const label = passwordField(uiText('パスワード', 'Password'), input);
      const submit = button(
        uiText('自動バックアップのロックを解除', 'Unlock automatic backups'),
        'button secondary small',
      );
      submit.type = 'submit';
      form.append(
        el('h3', 'panel-title', uiText('自動バックアップ', 'Automatic backups')),
        el(
          'p',
          'field-hint',
          uiText(
            '暗号化した履歴を開くには、自動バックアップ専用のパスワードを入力してください。入力するまで自動作成も休止します。',
            'Enter your automatic backup password to open encrypted history. Automatic backups pause until you enter it.',
          ),
        ),
        label,
        submit,
      );
      form.onsubmit = (event) => {
        event.preventDefault();
        const password = input.value;
        input.value = '';
        run(async () => {
          await unlockRecovery(password);
          if (state.enabled) await job?.schedule();
        });
      };
      box.append(form);
      if (state.enabled || state.folder) box.append(stopButton());
      box.append(clearButton());
      return;
    }

    const requireEncryption = openedProfile()?.locked && !state.protection;
    // 作成機能を外した版でも、過去のバックアップを取り出し、保存先との連携を解除できる。
    if (job && !requireEncryption) {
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
    } else if (!requireEncryption && !state.history.length && !state.protection) {
      box.remove();
      return;
    }

    // オンにする前から保護の状態を示す。自動作成をオフにしても以前の履歴から復元できる。
    box.append(
      el(
        'p',
        'field-hint',
        requireEncryption
          ? uiText(
              'ロックした一覧の自動バックアップには、先にバックアップ用のパスワードを設定してください。',
              'Set a backup password before enabling automatic backups for a locked profile.',
            )
          : state.protection
            ? uiText(
                '自動バックアップは暗号化済みです。一覧を開き直すたびにここでパスワードを入力すると、自動作成を再開できます。以前フォルダーに保存したJSONLは平文のままです。',
                'Automatic backups are encrypted. Each time you reopen the library, enter your password here to resume. Older JSONL files in folders remain unencrypted.',
              )
            : uiText(
                '自動バックアップは平文です。専用のパスワードを設定すると、このブラウザの履歴と今後の自動バックアップを暗号化します。以前フォルダーに保存したJSONLは変わりません。一覧を開き直すたびに再入力が必要です。',
                'Automatic backups are unencrypted. Set a password to encrypt local history and future automatic backups. Earlier JSONL files in folders stay unchanged. Re-enter your password each time you reopen the library.',
              ),
      ),
    );

    if (!state.protection && job)
      box.append(
        button(
          uiText('自動バックアップを暗号化', 'Encrypt automatic backups'),
          'button secondary small',
          () =>
            run(async () => {
              const password = await backupPassword(true);
              if (password === undefined) return;
              await encryptRecovery(password);
              if (state.enabled) await job.schedule();
            }),
          'lock',
        ),
      );
    if (!state.history.length) {
      if (state.protection) box.append(clearButton());
      return;
    }
    box.append(
      el(
        'p',
        'field-hint',
        uiText(
          '復元では既存カードを上書きしません。古い世代には削除済みのカードも残ります。ブラウザのデータを消すと端末内の履歴も消えます。',
          'Restoring keeps existing cards. Older copies may contain deleted cards. Clearing browser data removes local history.',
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
          point.encrypted ? '.tfbackup' : 'JSONL',
          'button secondary small',
          () =>
            run(async () => {
              download(
                await recoveryArchive(point),
                'truefav-' +
                  date.toISOString().replace(/[:.]/g, '-') +
                  (point.encrypted ? '.tfbackup' : '.jsonl'),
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

    box.append(clearButton());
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
