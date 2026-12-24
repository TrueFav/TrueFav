import { uiText } from '../lib/i18n';
import { button, el } from './elements';

export type FileHandoff = () => Promise<'chooserOpened' | 'cancelled'>;

// 入力済みのメモや選択中の原本とは切り離し、OSで選んだ1件だけを渡す。
// 共有画面からは、相手のアプリで保存が完了したか、URLが何かは分からない。
export function handoffChoice(handoff: FileHandoff) {
  const details = el('details', 'file-handoff');
  const result = el('p', 'field-hint');
  result.setAttribute('role', 'status');
  const launch = button(
    uiText('ファイルとアプリを選ぶ', 'Choose file and app'),
    'button secondary',
    () => void pick(),
    'upload',
  );
  details.append(
    el('summary', '', uiText('他のアプリで保存', 'Save with another app')),
    el(
      'p',
      'field-hint',
      uiText(
        'ファイルを選び、OneDriveなどの保存先アプリを選択します。選んだアプリにだけ原本を渡します。保存先の共有設定も確認してください。',
        'Choose a file, then an app such as OneDrive. Only the selected app receives the file. Check sharing settings at the destination.',
      ),
    ),
    launch,
    result,
  );
  async function pick() {
    if (launch.disabled) return;
    launch.disabled = true;
    result.textContent = '';
    try {
      const status = await handoff();
      if (status === 'chooserOpened')
        result.textContent = uiText(
          '保存結果は相手のアプリで確認してください。カードを作るには、公開範囲を変えずにコピーしたファイルのリンクを貼り付けます。',
          'Check the other app to confirm the save. To add a card, paste the file link without changing who can access it.',
        );
    } catch {
      result.textContent = uiText(
        'ファイルを渡せませんでした。ファイルと対応アプリを確認してください。',
        'Could not pass the file to another app. Check the file and available apps.',
      );
    } finally {
      launch.disabled = false;
    }
  }
  return details;
}
