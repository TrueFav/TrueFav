import { library } from './library-state';
import { verifyBackup } from '../lib/backup';
import { currentLanguage, uiText } from '../lib/i18n';
import { extractOfflineBackup } from '../lib/offline-import';
import { button, el } from './elements';
import { openBackupFile } from './backup-password';
import { userErrorMessage } from '../lib/user-error';

// 復元と同一の検査だけを使う。件数はファイル内の総数であり、復元で増える件数とは異なる。
export function inspectionResult(stats: { count: number; articles: number }) {
  const count = (n: number) => n.toLocaleString(currentLanguage());
  return uiText(
    '検査に合格しました。カード{0}件、記事本文{1}件。復元は行っていません。',
    'Check passed. {0} cards and {1} articles. Nothing was restored.',
    count(stats.count),
    count(stats.articles),
  );
}

export function inspectBackupControl() {
  const box = el('details', 'backup-inspection');
  const picker = el('input');
  picker.type = 'file';
  picker.accept = '.tfbackup,.jsonl,.html,.htm';
  picker.hidden = true;
  const label = uiText(
    'バックアップの検査（暗号化・JSONL・閲覧用HTML）',
    'Check a backup (encrypted, JSONL or offline HTML)',
  );
  picker.setAttribute('aria-label', label);
  const status = el('p', 'field-hint');
  status.setAttribute('role', 'status');
  const pick = button(label, 'button secondary small', () => picker.click());
  picker.addEventListener('change', async () => {
    const file = picker.files?.[0];
    picker.value = '';
    if (!file || pick.disabled || library.transferring) return;
    box.setAttribute('aria-busy', 'true');
    library.transferring = true;
    picker.disabled = true;
    pick.disabled = true;
    status.textContent = uiText('ファイルを確認しています…', 'Checking file…');
    status.removeAttribute('data-result');
    try {
      const opened = await openBackupFile(file);
      if (!opened) {
        status.textContent = uiText('キャンセルしました。', 'Canceled.');
        return;
      }
      const blob = opened === file && /\.html?$/i.test(file.name) ? await extractOfflineBackup(file) : opened;
      const stats = await verifyBackup(blob);
      status.textContent = inspectionResult(stats);
      status.dataset.result = 'ok';
    } catch (error) {
      status.textContent = userErrorMessage(
        error,
        uiText(
          'このファイルを確認できませんでした。元のファイルを残し、別のバックアップも検査してください。',
          'Could not verify this file. Keep the original and check another backup.',
        ),
      );
      status.dataset.result = 'error';
    } finally {
      library.transferring = false;
      box.removeAttribute('aria-busy');
      picker.disabled = false;
      pick.disabled = false;
    }
  });
  box.append(
    el('summary', '', uiText('復元せずに検査', 'Check without restoring')),
    el(
      'p',
      'field-hint',
      uiText(
        'ファイル全体を読み、破損がないか確認します。カードや設定は変更しません。',
        'Check the whole file for damage. Cards and settings stay unchanged.',
      ),
    ),
    pick,
    picker,
    status,
  );
  return box;
}
