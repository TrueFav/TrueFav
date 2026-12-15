import { userErrorMessage } from '../lib/user-error';
import { uiText } from '../lib/i18n';
import { type McpState } from '../lib/mcp-export';
import { type BackupState } from '../lib/auto-backup';
import { el, iconButton } from './elements';

let toastTimer: ReturnType<typeof setTimeout>;

export let currentDialog: HTMLDialogElement | undefined;

export const toastNode = el('div', 'toast');
toastNode.setAttribute('role', 'status');
toastNode.hidden = true;

export function toast(message: string, error = false) {
  // ダイアログが開いている間は、その内側に通知を置いて背景に隠れないようにする。
  (currentDialog?.open ? currentDialog : document.body).append(toastNode);
  toastNode.classList.toggle('modal-toast', !!currentDialog?.open);

  clearTimeout(toastTimer);
  toastNode.textContent = message;
  toastNode.classList.toggle('error', error);
  toastNode.hidden = false;

  toastTimer = setTimeout(() => {
    toastNode.hidden = true;
  }, 4200);
}

export async function action(fn: () => Promise<void>) {
  try {
    await fn();
  } catch (error) {
    toast(
      userErrorMessage(
        error,
        uiText('操作に失敗しました。もう一度お試しください。', 'Something went wrong. Please try again.'),
      ),
      true,
    );
  }
}

export function dialog(
  title: string,
  description?: string,
): { box: HTMLDialogElement; body: HTMLDivElement; footer: HTMLDivElement; close: () => void } {
  currentDialog?.close();
  currentDialog?.remove();
  clearPanelUpdates();
  const previous = document.activeElement as HTMLElement | null;

  const box = el('dialog', 'dialog');
  const head = el('div', 'dialog-heading');
  const titleWrap = el('div');
  const titleEl = el('h2', '', title);
  titleEl.id = 'dialog-title';
  titleWrap.append(titleEl);
  if (description) titleWrap.append(el('p', '', description));

  const close = () => box.close();
  head.append(titleWrap, iconButton(uiText('閉じる', 'Close'), 'close', close));

  const body = el('div', 'dialog-body');
  const footer = el('div', 'dialog-footer');
  box.append(head, body, footer);
  box.setAttribute('aria-labelledby', 'dialog-title');

  // 背景とダイアログの余白は同じ要素にクリックが届く。枠の外側を押したときだけ閉じる。
  box.addEventListener('click', (event) => {
    if (event.target === box) {
      const rect = box.getBoundingClientRect();
      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      )
        close();
    }
  });

  box.addEventListener('close', () => {
    if (box.contains(toastNode)) {
      document.body.append(toastNode);
      toastNode.classList.remove('modal-toast');
    }

    box.remove();
    // 閉じる処理の途中で次の画面が開くことがある。その場合は新しい画面の通知先を残す。
    if (currentDialog === box) {
      currentDialog = undefined;
      clearPanelUpdates();
    }
    previous?.focus();
  });

  document.body.append(box);
  currentDialog = box;
  box.showModal();
  return { box, body, footer, close };
}

// 設定画面を閉じたら、バックグラウンド処理から旧画面への参照を外す。
export const panelUpdates: {
  sync?: () => void;
  backups?: (state: BackupState) => void;
  mcp?: (state: McpState | undefined) => void;
} = {};

export function clearPanelUpdates() {
  panelUpdates.sync = undefined;
  panelUpdates.backups = undefined;
  panelUpdates.mcp = undefined;
}
