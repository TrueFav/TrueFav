import { restoreBackup } from '../lib/backup';
import { currentLanguage, uiText } from '../lib/i18n';

const count = (n: number) => n.toLocaleString(currentLanguage());
type RestoreApproval = NonNullable<Parameters<typeof restoreBackup>[1]>;
export type RestoreProgress = (message: string, phaseChanged?: boolean) => void;

export function importSharingNotice() {
  return uiText(
    '取り込んだデータにも現在の同期とAI共有の設定が適用されます。',
    'Your current sync and AI sharing settings apply to imported data.',
  );
}

export const confirmBackupRestore: RestoreApproval = (stats) => {
  const message = uiText(
    'カード{0}件、記事本文{1}件のバックアップです。既存のデータを残して取り込みますか？',
    'Cards ({0}) and articles ({1}). Import missing data without replacing existing items?',
    count(stats.count),
    count(stats.articles),
  );
  return window.confirm(message + '\n' + importSharingNotice());
};

// ファイルとタブ間コピーに同じ検査、承認、書き込みの順序を適用する。
// 承認画面と、失敗後に同じデータを再選択する方法だけが異なる。
export async function restoreLibrary(file: Blob, approve: RestoreApproval, progress: RestoreProgress) {
  let total = 0;
  progress(uiText('ファイルを確認しています…', 'Checking file…'), true);
  const result = await restoreBackup(
    file,
    async (stats) => {
      total = stats.count;
      if (!(await approve(stats))) return false;
      progress(uiText('復元中…', 'Restoring…'), true);
      return true;
    },
    (phase, n) => {
      progress(
        phase === 'check'
          ? uiText('ファイルを確認中… {0}件を確認しました。', 'Checking file… {0} checked.', count(n))
          : uiText(
              '復元中… {1}件中{0}件を処理しました。',
              'Restoring… {0} of {1} processed.',
              count(n),
              count(total),
            ),
      );
    },
  );
  if (!result) return;
  return uiText(
    '追加 {0}件、本文復元 {1}件、スキップ {2}件。',
    'Cards added ({0}) · Articles restored ({1}) · Skipped ({2})',
    count(result.imported),
    count(result.restored),
    count(result.skipped),
  );
}
