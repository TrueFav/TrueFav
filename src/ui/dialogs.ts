import { userErrorMessage } from '../lib/user-error';
import { rememberFailure } from '../lib/storage-health';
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

// ダイアログを先に閉じても、進行中の保存をWeb版の更新で中断しない。
export let pendingActions = 0;

export async function action(fn: () => Promise<void>) {
  ++pendingActions;
  try {
    await fn();
  } catch (error) {
    rememberFailure(error);
    toast(
      userErrorMessage(
        error,
        uiText('操作に失敗しました。もう一度お試しください。', 'Something went wrong. Please try again.'),
      ),
      true,
    );
  } finally {
    --pendingActions;
  }
}

export function dialog(
  title: string,
  description?: string,
): {
  box: HTMLDialogElement;
  body: HTMLDivElement;
  footer: HTMLDivElement;
  close: () => void;
  setDismissible: (enabled: boolean) => void;
} {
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

  const close = () => {
    if (!closeButton.disabled) box.close();
  };
  const closeButton = iconButton(uiText('閉じる', 'Close'), 'close', close);
  const setDismissible = (enabled: boolean) => {
    closeButton.disabled = !enabled;
  };
  box.addEventListener('cancel', (event) => {
    if (closeButton.disabled) event.preventDefault();
  });
  head.append(titleWrap, closeButton);

  const body = el('div', 'dialog-body');
  const footer = el('div', 'dialog-footer');
  box.append(head, body, footer);
  box.setAttribute('aria-labelledby', 'dialog-title');

  // 背景とダイアログの余白はどちらも box がイベントの対象になる。
  function onBackdrop(event: MouseEvent) {
    if (event.target !== box) return false;
    const rect = box.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  }

  // 文字選択などで内側から外へドラッグしても、離した位置に click が届く。
  // 子要素がイベントを止める前に押した場所を記録し、両端が背景のときだけ閉じる。
  let pressedOutside = false;
  box.addEventListener(
    'pointerdown',
    (event) => {
      pressedOutside = event.isPrimary && event.button === 0 && onBackdrop(event);
    },
    true,
  );
  box.addEventListener(
    'pointercancel',
    () => {
      pressedOutside = false;
    },
    true,
  );
  box.addEventListener('click', (event) => {
    const dismiss = pressedOutside && onBackdrop(event);
    pressedOutside = false;
    if (dismiss) close();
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
  return { box, body, footer, close, setDismissible };
}

// 設定画面を閉じたら、バックグラウンド処理から旧画面への参照を外す。
export const panelUpdates: {
  stopPanelPreferences?: () => void;
  stopPendingChanges?: () => void;
  stopSyncAdvice?: () => void;
  protection?: () => void;
  sync?: () => void;
  syncProgress?: () => void;
  backups?: (state: BackupState) => void;
  mcp?: (state: McpState | undefined) => void;
  remote?: () => void;
  inbox?: () => void;
} = {};

export function clearPanelUpdates() {
  panelUpdates.stopPanelPreferences?.();
  panelUpdates.stopPanelPreferences = undefined;
  panelUpdates.stopPendingChanges?.();
  panelUpdates.stopPendingChanges = undefined;
  panelUpdates.stopSyncAdvice?.();
  panelUpdates.stopSyncAdvice = undefined;
  panelUpdates.protection = undefined;
  panelUpdates.sync = undefined;
  panelUpdates.syncProgress = undefined;
  panelUpdates.backups = undefined;
  panelUpdates.mcp = undefined;
  panelUpdates.remote = undefined;
  panelUpdates.inbox = undefined;
}
