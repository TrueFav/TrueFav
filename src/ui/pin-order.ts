import { uiText } from '../lib/i18n';
import type { PinKind } from '../lib/pin-state';
import { reorderPins } from '../lib/pins';
import { action, dialog } from './dialogs';
import { button, el } from './elements';
import './styles/pin-order.css';

type Item = { id: string; label: string };
const title = (kind: PinKind) =>
  kind === 'card'
    ? uiText('カードのピンを並べ替え', 'Reorder pinned cards')
    : uiText('タグのピンを並べ替え', 'Reorder pinned tags');
export function moved(ids: readonly string[], from: string, to: string) {
  const copy = [...ids],
    start = copy.indexOf(from),
    end = copy.indexOf(to);
  if (start >= 0 && end >= 0 && start !== end) {
    copy.splice(start, 1);
    copy.splice(end, 0, from);
  }
  return copy;
}

// ポインターだけで並べ替え、タイトルやURLをブラウザのドラッグデータに渡さない。
// クリックとの区別は移動距離で行い、領域の外やキャンセル時はそのままにする。
export function drag(
  handle: HTMLElement,
  scope: () => HTMLElement | null,
  selector: string,
  drop: (target: HTMLElement) => void,
) {
  let active = false;
  let over: HTMLElement | undefined;
  let start: { id: number; x: number; y: number } | undefined;
  function finish() {
    start = undefined;
    handle.classList.remove('pin-moving');
    over?.classList.remove('pin-drop');
    over = undefined;
  }
  handle.addEventListener('pointerdown', (event) => {
    if (event.button || !event.isPrimary) return;
    active = false;
    start = { id: event.pointerId, x: event.clientX, y: event.clientY };
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener('pointermove', (event) => {
    if (start?.id !== event.pointerId) return;
    if (!active && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6) return;
    active = true;
    handle.classList.add('pin-moving');
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>(selector);
    over?.classList.remove('pin-drop');
    over = target && scope()?.contains(target) && !target.contains(handle) ? target : undefined;
    over?.classList.add('pin-drop');
  });
  handle.addEventListener('pointerup', (event) => {
    if (start?.id !== event.pointerId) return;
    const target = over;
    finish();
    if (active && target && target.contains(document.elementFromPoint(event.clientX, event.clientY)))
      drop(target);
  });
  handle.addEventListener('lostpointercapture', finish);
  handle.addEventListener('pointercancel', finish);
  handle.addEventListener(
    'click',
    (event) => {
      if (active && event.detail) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      active = false;
    },
    true,
  );
}

export function dragPin(pin: HTMLButtonElement, kind: PinKind) {
  const card = kind === 'card';
  const root = () => pin.closest<HTMLElement>(card ? '.pinned-cards' : '.tags-nav');
  const selector = card ? '.card-pin' : '.pin-tag';
  pin.classList.add('pin-draggable');
  pin.title += ' · ' + uiText('ドラッグで並べ替え', 'Drag to reorder');
  drag(pin, root, card ? '.post-card' : '.shortcut-row', (target) => {
    const dest = target.querySelector<HTMLButtonElement>(selector);
    const panel = root();
    if (!panel || !dest || dest.getAttribute('aria-pressed') !== 'true') return;
    const ids = Array.from(
      panel.querySelectorAll<HTMLButtonElement>(selector + '[aria-pressed=true]'),
      (row) => row.value,
    );
    void action(() => reorderPins(kind, moved(ids, pin.value, dest.value)));
  });
}

export function orderButton(kind: PinKind, items: () => Item[]) {
  const open = button('↕', 'pin-order-open', () => edit(kind, items()));
  open.title = title(kind);
  open.setAttribute('aria-label', open.title);
  open.setAttribute('aria-haspopup', 'dialog');
  return open;
}

function edit(kind: PinKind, items: Item[]) {
  const modal = dialog(
    title(kind),
    uiText(
      'ドラッグか矢印で順番を変更します。表示されていないピンの位置は変わりません。',
      'Drag or use the arrows to reorder. Pins outside these results keep their positions.',
    ),
  );
  const list = el('ol', 'pin-order-list');
  modal.body.append(list);
  const rows = new Map<Element, Item>();
  const status = el('div', 'pin-order-status');
  status.setAttribute('role', 'status');
  const save = button(
    uiText('保存する', 'Save'),
    'button primary',
    () =>
      void action(async () => {
        save.disabled = true;
        try {
          await reorderPins(
            kind,
            Array.from(list.children, (row) => rows.get(row)!.id),
          );
          modal.close();
        } finally {
          save.disabled = false;
        }
      }),
  );
  save.disabled = true;
  modal.footer.append(button(uiText('キャンセル', 'Cancel'), 'button secondary', modal.close), save);
  modal.body.append(status);
  function move(row: HTMLLIElement, dest: Element | null) {
    if (!dest || row === dest) return;
    if (row.compareDocumentPosition(dest) & Node.DOCUMENT_POSITION_FOLLOWING) dest.after(row);
    else dest.before(row);
    save.disabled = false;
    row.querySelector('button')?.focus({ preventScroll: true });
    row.scrollIntoView({ block: 'nearest' });
    status.textContent =
      rows.get(row)!.label + ' · ' + (Array.from(list.children).indexOf(row) + 1) + ' / ' + rows.size;
  }
  for (const item of items) {
    const { label } = item;
    const row = el('li', 'pin-order-row');
    rows.set(row, item);
    const handle = button('⠿', 'pin-order-grip');
    handle.setAttribute('aria-label', uiText('「{0}」を並べ替え', 'Reorder “{0}”', label));
    drag(
      handle,
      () => list,
      '.pin-order-row',
      (dest) => move(row, dest),
    );
    const up = button('↑', 'pin-order-up', () => move(row, row.previousElementSibling));
    const down = button('↓', 'pin-order-down', () => move(row, row.nextElementSibling));
    up.setAttribute('aria-label', uiText('「{0}」を上へ', 'Move “{0}” up', label));
    down.setAttribute('aria-label', uiText('「{0}」を下へ', 'Move “{0}” down', label));
    row.onkeydown = (e) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      move(row, e.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling);
    };
    row.append(handle, el('span', 'pin-order-label', label), up, down);
    list.append(row);
  }
}
