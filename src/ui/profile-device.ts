import { uiText } from '../lib/i18n';
import type { Descriptor } from '../lib/profiles';
import {
  deviceRegistered,
  enableDeviceUnlock,
  MissingDevicePrf,
  removeDeviceUnlock,
} from '../lib/profile-device';
import { button, el } from './elements';
import { passwordField, resetPassword } from './password-field';
import { passwordInput } from './profile-session';

const setup = () => uiText('端末認証を設定', 'Set up device unlock');
const remove = () => uiText('端末認証を解除', 'Remove device unlock');
const help = (text: string) => el('p', 'profile-caption', text);
const unsupported = () =>
  uiText(
    'この環境では端末認証を利用できません。パスワードで開いてください。',
    'Device unlock is unavailable here. Use your password.',
  );

export function deviceOptions(profile: Descriptor, dialog: HTMLDialogElement, supported: Promise<boolean>) {
  const area = el('div', 'profile-device');
  const status = el('p', 'profile-caption');
  status.setAttribute('role', 'status');
  const panel = el('div');
  area.append(panel, status);
  async function draw(focus = false) {
    try {
      const registered = await deviceRegistered(profile);
      // 認証器がなくなった後も端末に保存した設定を解除できる。
      if (!registered && !(await supported)) {
        panel.replaceChildren(help(unsupported()));
        return;
      }
      const start = button(
        registered ? remove() : setup(),
        'button secondary small ' + (registered ? 'profile-device-remove' : 'profile-device-setup'),
        () => edit(registered),
        'lock',
      );
      panel.replaceChildren(start);
      if (focus) start.focus({ preventScroll: true });
    } catch {
      panel.replaceChildren(help(unsupported()));
    }
  }
  function edit(removing: boolean) {
    const form = el('form', 'profile-device-form');
    const prompt = removing
      ? uiText(
          'このブラウザの登録だけを解除します。端末やパスキー管理アプリにあるパスキーは残ります。次回はパスワードが必要です。',
          'Remove this browser’s registration only. The passkey stays with your provider. You will need your password next time.',
        )
      : uiText(
          '顔・指紋・PINなどで開けます。この端末の認証を使える人も開けるため、共用端末では設定しないでください。別のブラウザや復元にはパスワードが必要です。',
          'Use your face, fingerprint or PIN. Anyone who can verify on this device may open this profile. Avoid shared devices. Keep your password for other browsers and recovery.',
        );
    const pass = passwordInput('password');
    const message = el('p', 'profile-warning');
    message.setAttribute('role', 'alert');
    status.textContent = '';
    form.append(help(prompt));
    if (!removing) form.append(passwordField(uiText('パスワード', 'Password'), pass));
    const actions = el('div', 'profile-device-actions');
    const submit = button(
      removing ? remove() : uiText('このブラウザで有効にする', 'Enable in this browser'),
      'button primary small',
    );
    submit.type = 'submit';
    const controller = new AbortController();
    const dismiss = () => {
      controller.abort();
      resetPassword(pass);
      dialog.removeEventListener('close', dismiss);
      window.removeEventListener('pagehide', dismiss);
    };
    dialog.addEventListener('close', dismiss, { once: true });
    window.addEventListener('pagehide', dismiss, { once: true });
    const cancel = button(uiText('キャンセル', 'Cancel'), 'button secondary small', () => {
      dismiss();
      void draw(true);
    });
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (submit.disabled || controller.signal.aborted) return;
      submit.disabled = true;
      pass.disabled = true;
      message.textContent = '';
      try {
        if (removing) await removeDeviceUnlock(profile);
        else {
          const registration = enableDeviceUnlock(profile, pass.value, controller.signal);
          resetPassword(pass);
          await registration;
        }
        if (controller.signal.aborted) return;
        dismiss();
        status.textContent = removing
          ? uiText('端末認証を解除しました。', 'Device unlock removed.')
          : uiText('端末認証を設定しました。', 'Device unlock enabled.');
        await draw(true);
      } catch (error) {
        if (controller.signal.aborted) return;
        message.textContent = removing
          ? uiText(
              '解除できませんでした。もう一度お試しください。',
              'Could not remove device unlock. Try again.',
            )
          : error instanceof MissingDevicePrf
            ? uiText(
                'このパスキーは暗号化に対応していません。登録は完了していません。端末に作成されたパスキーは残る場合があります。',
                'This passkey cannot unlock encrypted data. Setup failed. The passkey may remain on your device.',
              )
            : uiText(
                '設定できませんでした。パスワードと端末の認証を確認してください。',
                'Setup failed. Check your password and device verification.',
              );
        submit.disabled = pass.disabled = false;
        if (!removing) pass.focus();
      }
    };
    actions.append(cancel, submit);
    form.append(message, actions);
    panel.replaceChildren(form);
    (removing ? cancel : pass).focus();
  }
  void draw();
  return area;
}
