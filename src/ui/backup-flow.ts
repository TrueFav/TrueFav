import { restoreBackup } from '../lib/backup';
import { currentLanguage, uiText } from '../lib/i18n';
import { el } from './elements';

const count = (n: number) => n.toLocaleString(currentLanguage());
type RestoreApproval = NonNullable<Parameters<typeof restoreBackup>[1]>;
export type RestoreProgress = (message: string, phaseChanged?: boolean) => void;

export function shortcutChoice(id: string) {
  const label = el('label', 'backup-shortcuts');
  const input = el('input');
  input.type = 'checkbox';
  input.id = id;
  label.append(
    input,
    el(
      'span',
      '',
      uiText(
        '保存した検索条件（検索語を含む）とタグのピン留めも含める',
        'Include saved searches (including search terms) and pinned tags',
      ),
    ),
  );
  return { label, input };
}

export function shortcutSummary(stats: Parameters<RestoreApproval>[0]) {
  const n = stats.shortcuts;
  if (!n) return '';
  return uiText(
    '検索条件{0}件とピン留め{1}件も取り込みます。既存の条件を残し、重複は省きます。',
    'Also import saved searches ({0}) and pinned tags ({1}). Existing searches are kept and duplicates skipped.',
    count(n.searches),
    count(n.pinned),
  );
}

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
  return window.confirm([message, shortcutSummary(stats), importSharingNotice()].filter(Boolean).join('\n'));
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
  const imported = uiText(
    '追加 {0}件、本文復元 {1}件、スキップ {2}件。',
    'Cards added ({0}) · Articles restored ({1}) · Skipped ({2})',
    count(result.imported),
    count(result.restored),
    count(result.skipped),
  );
  if (!result.shortcuts) return imported;
  return (
    imported +
    ' ' +
    uiText(
      '検索条件{0}件とピン留め{1}件を追加しました。',
      'Added saved searches ({0}) and pins ({1}).',
      count(result.shortcuts.searches),
      count(result.shortcuts.pinned),
    )
  );
}
