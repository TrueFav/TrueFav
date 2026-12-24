import { uiText } from '../lib/i18n';
import { cloudFileAccess } from '../lib/sync';
import { UserError } from '../lib/user-error';
import { action } from './dialogs';
import { button, download } from './elements';

// 内部の参照は URL として開かない。受け取り先が選べるのは利用者の操作時だけ。
export function dropboxDownloadButton(
  url: string,
  className: string,
  save: (file: File) => Promise<boolean> = async (file) => {
    download(file, file.name, 'application/octet-stream');
    return true;
  },
) {
  const label = uiText('Dropboxから原本を保存', 'Download from Dropbox');
  const control = button(label, className, () => void action(retrieve), 'download');
  async function retrieve() {
    if (control.disabled) return;
    const access = cloudFileAccess();
    if (!access?.canRead(url) || access.provider !== 'dropbox')
      throw new UserError(
        uiText(
          '保存したDropboxアカウントに接続すると、TrueFavから原本を取得できます。',
          'Connect to the same Dropbox account in TrueFav to retrieve the original.',
        ),
      );
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const modal = control.closest('dialog');
    modal?.addEventListener('close', cancel, { once: true });
    control.disabled = true;
    control.setAttribute('aria-busy', 'true');
    try {
      const file = await access.read(url, controller.signal);
      if (control.isConnected && !controller.signal.aborted) await save(file);
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      control.disabled = false;
      control.removeAttribute('aria-busy');
      modal?.removeEventListener('close', cancel);
    }
  }
  return control;
}
