import { decryptBackup, isEncryptedBackup } from '../lib/encrypted-backup';
import { uiText } from '../lib/i18n';
import { button, el } from './elements';
import { passwordField } from './password-field';

// 設定画面を保ったまま、ファイルにだけ使うパスワードを入力する。
// アドレスや履歴、フォームの送信データには含めない。
export function backupPassword(create: boolean) {
  const overlay = el('dialog', 'dialog profile-dialog backup-password');
  const head = el('div', 'dialog-heading');
  const title = el(
    'h2',
    '',
    create
      ? uiText('バックアップを暗号化', 'Encrypt backup')
      : uiText('暗号化バックアップを開く', 'Open encrypted backup'),
  );
  title.id = 'backup-password-title';
  overlay.setAttribute('aria-labelledby', title.id);
  head.append(title);

  const form = el('form', 'dialog-body');
  form.id = 'backup-password-form';
  form.method = 'dialog';
  form.append(
    el(
      'p',
      'profile-caption',
      create
        ? uiText(
            '復元に使うパスワードを決めてください。TrueFavはこのパスワードを保存しません。忘れた場合は復元できません。',
            'Choose a password for this file. TrueFav does not store it. If you forget it, you cannot restore the backup.',
          )
        : uiText(
            'ファイル作成時のパスワードを入力してください。復元したデータには、いま開いているプロファイルのロックと同期の設定が適用されます。',
            'Enter the password used to create this file. Restored data follows the current profile’s lock and sync settings.',
          ),
    ),
  );
  const field = (label: string, suggestPhrase = false) => {
    const input = el('input', 'text-input');
    input.type = 'password';
    input.maxLength = 1024;
    input.required = true;
    input.autocomplete = create ? 'new-password' : 'current-password';
    form.append(passwordField(label, input, suggestPhrase));
    return input;
  };
  const pass = field(
    create
      ? uiText('パスワード（12文字以上）', 'Password (at least 12 characters)')
      : uiText('パスワード', 'Password'),
    create,
  );
  const repeated = create ? field(uiText('パスワードを再入力', 'Repeat password')) : undefined;
  const warning = el('p', 'profile-warning');
  warning.setAttribute('role', 'alert');
  form.append(warning);
  const footer = el('div', 'dialog-footer');
  const submit = button(
    create ? uiText('暗号化して保存', 'Encrypt and save') : uiText('開く', 'Open'),
    'button primary',
  );
  submit.type = 'submit';
  submit.setAttribute('form', form.id);
  footer.append(
    button(uiText('キャンセル', 'Cancel'), 'button secondary', () => overlay.close()),
    submit,
  );
  overlay.append(head, form, footer);
  return new Promise<string | undefined>((resolve) => {
    let settled = false;
    function finish(password?: string) {
      if (settled) return;
      settled = true;
      pass.value = '';
      if (repeated) repeated.value = '';
      if (overlay.open) overlay.close();
      overlay.remove();
      resolve(password);
    }
    overlay.addEventListener('close', () => finish(), { once: true });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (repeated && (pass.value.trim().length < 12 || pass.value !== repeated.value)) {
        warning.textContent = uiText(
          '12文字以上の同じパスワードを2回入力してください。',
          'Enter the same password of at least 12 characters twice.',
        );
        (pass.value.trim().length < 12 ? pass : repeated).focus();
        return;
      }
      // ファイル選択をボタンの操作から直接呼び出せるようcloseイベントを待たない。
      finish(pass.value);
    });
    document.body.append(overlay);
    overlay.showModal();
    pass.focus();
  });
}

export async function openBackupFile(file: File) {
  if (!/\.tfbackup$/i.test(file.name) && !(await isEncryptedBackup(file))) return file;
  const secret = await backupPassword(false);
  if (secret === undefined) return;
  return decryptBackup(file, secret);
}
