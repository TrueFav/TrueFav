import { uiText } from '../lib/i18n';

// 操作の可否やエラーの扱いは呼び出し元に任せる。ボタンの元の文言やアイコン、
// 途中で更新された disabled を復元時に書き戻さない。
export function beginButtonProgress(control: HTMLElement, message = uiText('処理中…', 'Working…')) {
  control.setAttribute('data-action-pending', '');
  let layer: HTMLElement | undefined;
  let announcement: HTMLElement | undefined;

  // タップにはすぐ色で応え、短い操作ではボタンの中身を切り替えない。
  const timer = setTimeout(() => {
    if (!control.isConnected || control.closest('dialog:not([open])')) return;
    if (getComputedStyle(control).position === 'static') control.setAttribute('data-progress-anchor', '');
    layer = document.createElement('span');
    layer.className = 'action-progress';
    layer.setAttribute('aria-hidden', 'true');
    layer.dataset.message = message;
    control.append(layer);
    // 小さなアイコンボタンでは、文字を途中で切らずにスピナーだけにする。
    if (layer.scrollWidth > layer.clientWidth) delete layer.dataset.message;

    // 操作中のフォームは inert の場合がある。読み上げはその外側で、固定の文言だけを使う。
    announcement = document.createElement('span');
    announcement.className = 'action-announcement';
    announcement.setAttribute('role', 'status');
    (control.closest('dialog') ?? document.body).append(announcement);
    announcement.textContent = message;
  }, 150);

  return () => {
    clearTimeout(timer);
    layer?.remove();
    announcement?.remove();
    control.removeAttribute('data-progress-anchor');
    control.removeAttribute('data-action-pending');
  };
}
