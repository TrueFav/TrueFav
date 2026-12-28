import { button, el } from './elements';
import { beginButtonProgress } from './button-progress';

// 通知を既読にしてから移動する間の再操作を防ぐ。同期的な画面移動は待たせない。
export function notificationAction(label: string, className: string, run: () => unknown) {
  const control = button(label, className, () => {
    if (control.hasAttribute('data-action-pending')) return;
    const result = run();
    if (!(result instanceof Promise)) return;
    const finish = beginButtonProgress(control);
    void result.finally(finish);
  });
  return control;
}

// 未読件数は表示だけを丸め、読み上げには実数を渡す。
export function notificationButton(title: string, unreadLabel: (count: number) => string, open: () => void) {
  const trigger = el('button', 'notification-trigger');
  trigger.type = 'button';
  trigger.title = title;
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.onclick = open;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute(
    'd',
    'M6 9a6 6 0 0 1 12 0c0 4.5 1 5.5 2 7a1 1 0 0 1-.8 1.5H4.8A1 1 0 0 1 4 16c1-1.5 2-2.5 2-7ZM10 20.5a2.5 2.5 0 0 0 4 0',
  );
  svg.append(path);
  const badge = el('span', 'notification-count');
  badge.setAttribute('aria-hidden', 'true');
  trigger.append(svg, badge);
  function update(count: number) {
    badge.hidden = count === 0;
    badge.textContent = count > 99 ? '99+' : String(count);
    trigger.ariaLabel = count ? unreadLabel(count) : title;
  }
  update(0);
  return { trigger, update };
}
