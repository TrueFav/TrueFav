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

type ToastAction = { label: string; run: () => Promise<void> };
export function toast(message: string, error = false, option?: ToastAction, alternate?: ToastAction) {
  // ダイアログが開いている間は、その内側に通知を置いて背景に隠れないようにする。
  (currentDialog?.open ? currentDialog : document.body).append(toastNode);
  toastNode.classList.toggle('modal-toast', !!currentDialog?.open);

  clearTimeout(toastTimer);
  toastNode.textContent = message;
  toastNode.classList.toggle('error', error);
  toastNode.hidden = false;

  for (const item of [option, alternate]) {
    if (!item) continue;
    const control = el('button', 'toast-action', item.label);
    control.type = 'button';
    control.onclick = () => {
      if (control.disabled || toastNode.hidden || !toastNode.contains(control)) return;
      control.disabled = true;
      hide();
      void action(item.run);
    };
    toastNode.append(control);
    if (currentDialog?.open) currentDialog.querySelector(':scope > .top')?.after(toastNode);
  }
  function hide() {
    toastNode.hidden = true;
    toastNode.replaceChildren();
    clearTimeout(toastTimer);
  }
  toastTimer = setTimeout(hide, option ? 12000 : 4200);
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
  // リンク先の詳細を閉じたとき、元の編集画面と通知先を復元する。
  options?: { stack?: boolean; dismiss?: () => void },
): {
  box: HTMLDialogElement;
  body: HTMLDivElement;
  footer: HTMLDivElement;
  close: () => void;
  setDismissible: (enabled: boolean) => void;
} {
  const parent = options?.stack && currentDialog?.open ? currentDialog : undefined;
  if (!parent) {
    currentDialog?.close();
    currentDialog?.remove();
    clearPanelUpdates();
  }
  const previous = document.activeElement as HTMLElement | null;

  const box = el('dialog', 'dialog');
  const head = el('div', 'dialog-heading');
  const titleWrap = el('div');
  const titleEl = el('h2', '', title);
  titleEl.id = parent ? 'detail-dialog-title' : 'dialog-title';
  titleWrap.append(titleEl);
  if (description) titleWrap.append(el('p', '', description));

  const close = () => {
    if (!closeButton.disabled) box.close();
  };
  const closeButton = iconButton(uiText('閉じる', 'Close'), 'close', options?.dismiss ?? close);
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
  box.setAttribute('aria-labelledby', titleEl.id);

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
    if (dismiss) (options?.dismiss ?? close)();
  });

  box.addEventListener('close', () => {
    if (box.contains(toastNode)) {
      document.body.append(toastNode);
      toastNode.classList.remove('modal-toast');
    }

    box.remove();
    // 閉じる処理の途中で次の画面が開くことがある。その場合は新しい画面の通知先を残す。
    if (currentDialog === box) {
      currentDialog = parent?.open ? parent : undefined;
      if (!currentDialog) clearPanelUpdates();
    }
    // closeイベントは非同期。次の画面で既に選んだ検索欄や入力欄からフォーカスを奪わない。
    if (!document.activeElement || document.activeElement === document.body) previous?.focus();
  });

  document.body.append(box);
  currentDialog = box;
  box.showModal();
  return { box, body, footer, close, setDismissible };
}

// 編集途中のダイアログを一時的に画面から外す。close() でモーダルのフォーカス制約を
// 解くが、この1回は終了通知を止め、通常の終了時までフォームや破棄処理を保持する。
export function suspendDialog(box: HTMLDialogElement) {
  if (currentDialog !== box || !box.open || pendingActions) return;
  box.addEventListener('close', (event) => event.stopImmediatePropagation(), {
    capture: true,
    once: true,
  });
  box.close();
  box.remove();
  currentDialog = undefined;
  clearPanelUpdates();
  return () => {
    if (currentDialog?.open || box.isConnected) return false;
    document.body.append(box);
    currentDialog = box;
    box.showModal();
    return true;
  };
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
