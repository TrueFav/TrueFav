import { uiText } from '../lib/i18n';
import { dialog } from './dialogs';
import { el, iconButton } from './elements';

// 入力中の画面を閉じずに、リンク先や保存履歴を前面に開く。
export function noteDialog(title: string) {
  if (!document.querySelector('dialog[open]')) return dialog(title);
  const box = el('dialog', 'dialog markdown-reader');
  box.setAttribute('aria-label', title);
  const close = () => box.close();
  const head = el('div', 'dialog-heading');
  head.append(el('h2', '', title), iconButton(uiText('閉じる', 'Close'), 'close', close));
  const body = el('div', 'dialog-body');
  const footer = el('div', 'dialog-footer');
  box.append(head, body, footer);
  document.body.append(box);
  box.addEventListener('close', () => box.remove(), { once: true });
  box.showModal();
  return { box, body, footer, close };
}
