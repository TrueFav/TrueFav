import { inProfile } from '../../lib/profile-context';
import { UserError } from '../../lib/user-error';
import {
  backupState,
  enableBackups,
  recoveryLocked,
  runAutoBackup,
  setBackupFolder,
  setBackupShortcuts,
  type BackupFolder,
} from '../../lib/auto-backup';
import { uiText } from '../../lib/i18n';
import { panelUpdates, toast } from '../../ui/dialogs';
import { button, el } from '../../ui/elements';
import { isDemo, library } from '../../ui/library-state';
import type { BackupJob } from './contract';
import { pinBackupNotice, shortcutChoice } from '../../ui/backup-flow';

let backupBusy = false;
let backupTimer: ReturnType<typeof setTimeout> | undefined;
let passwordNotice = false;

function scheduleBackup() {
  if (isDemo || backupTimer || library.loadFailed || !library.posts.length) return;

  // 読み込みが続いても予約は一つにまとめる。実行直前にも転送や読み込み失敗を確認する。
  backupTimer = setTimeout(() => {
    backupTimer = undefined;
    if (library.transferring || backupBusy || library.loadFailed) return;
    void autoBackup(false).catch(() =>
      toast(uiText('自動バックアップを確認できません。', 'Could not check automatic backups.'), true),
    );
  }, 8000);
}

async function autoBackup(force: boolean) {
  if (backupBusy || library.transferring) return;
  backupBusy = true;

  try {
    const state = await runAutoBackup(force);
    if (state.enabled && recoveryLocked(state)) {
      if (!passwordNotice)
        toast(
          uiText(
            '暗号化した自動バックアップは休止中です。「バックアップとデータ管理」でパスワードを入力してください。',
            'Encrypted automatic backups are paused. Enter your password in Backups & data.',
          ),
        );
      passwordNotice = true;
      return;
    }
    passwordNotice = false;
    panelUpdates.backups?.(state);
    if (state.problem)
      toast(
        uiText('設定で自動バックアップを確認してください。', 'Check automatic backups in Settings.'),
        true,
      );
  } finally {
    backupBusy = false;
  }
}

export const automaticBackups: BackupJob = {
  schedule: scheduleBackup,
  intervalMs: 30 * 60_000,

  showSettings(box, state, run) {
    const label = uiText('自動バックアップ', 'Automatic backups');

    const toggle = el('input', 'switch');
    toggle.id = 'automatic-backups';
    toggle.type = 'checkbox';
    toggle.checked = state.enabled;

    const row = el('label', 'setting-row');
    const desc = el('span');
    desc.append(
      el('strong', '', label),
      el(
        'small',
        '',
        state.protection
          ? uiText(
              '一覧を開いているときに1日1回確認し、変更があれば暗号化して直近3世代を保存します。ゴミ箱は含みません。',
              'While the library is open, check daily and keep the last three changed backups encrypted. Trash is excluded.',
            )
          : uiText(
              '一覧を開いているときに1日1回確認し、変更があればこのブラウザに直近3世代のJSONLを保存します。ゴミ箱は含みません。',
              'While the library is open, check daily and keep the last three changed JSONL snapshots in this browser. Trash is excluded.',
            ),
      ),
    );
    desc.append(el('small', '', pinBackupNotice()));
    row.append(desc, toggle);
    box.append(row);

    toggle.addEventListener('change', () =>
      run(async () => {
        await enableBackups(toggle.checked);
        if (toggle.checked && !library.loadFailed) await autoBackup(true);
      }),
    );

    if (state.problem) {
      const warning = el(
        'p',
        'recovery-error',
        state.problem === 'folder'
          ? uiText(
              'フォルダーに保存できません。再選択して権限を確認してください。',
              'Could not write to the folder. Select it again to renew access.',
            )
          : uiText(
              '作成に失敗しました。空き容量と保存データを確認してください。',
              'Backup failed. Check free space and your library.',
            ),
      );
      warning.setAttribute('role', 'alert');
      box.append(warning);
    }

    if (state.enabled) {
      if (!inProfile()) {
        const extras = shortcutChoice('automatic-shortcuts');
        extras.input.checked = !!state.includeShortcuts;
        extras.input.addEventListener('change', () =>
          run(async () => {
            await setBackupShortcuts(extras.input.checked);
            if (!library.loadFailed) await autoBackup(true);
          }),
        );
        box.append(extras.label);
      }
      const options = el('div', 'recovery-actions');
      const check = button(uiText('今すぐ確認', 'Check now'), 'button secondary small', () =>
        run(async () => {
          await autoBackup(true);
          const after = await backupState();
          if (!after.problem)
            toast(
              after.history[0]?.key !== state.history[0]?.key
                ? uiText('バックアップを作成しました', 'Backup created')
                : uiText('新しく保存する変更はありません。', 'No new changes to back up.'),
            );
        }),
      );
      check.disabled = library.loadFailed;
      options.append(check);

      // ブラウザ内への保存に加え、対応している環境だけフォルダーへの保存も選べる。
      const picker = (
        window as Window & {
          showDirectoryPicker?: (options: { mode: string }) => Promise<BackupFolder>;
        }
      ).showDirectoryPicker;
      if (picker) {
        const folder = button(
          state.folder
            ? uiText('保存先を再選択', 'Reselect folder')
            : uiText('フォルダーにも保存', 'Also save to a folder'),
          'button secondary small',
          () =>
            run(async () => {
              const dir = await picker.call(window, { mode: 'readwrite' });
              if ((await dir.requestPermission({ mode: 'readwrite' })) !== 'granted')
                throw new UserError(uiText('書き込みが許可されませんでした。', 'Write access denied.'));
              await setBackupFolder(dir);
              if (!library.loadFailed) await autoBackup(true);
            }),
        );
        options.append(folder);
      }

      if (state.folder) {
        options.append(
          button(uiText('フォルダー連携を解除', 'Disconnect folder'), 'button secondary small', () =>
            run(async () => {
              await setBackupFolder();
            }),
          ),
        );
        box.append(
          el(
            'p',
            'field-hint',
            uiText(
              '保存先「{0}」にも最大3世代を順番に上書きします。連携を解除してもファイルは残ります。',
              'Also rotates three files in “{0}”. Disconnecting leaves these files in place.',
              state.folder.name,
            ),
          ),
        );
      }
      box.append(options);
    }
  },
};
