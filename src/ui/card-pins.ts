import { listCardPins, setCardPin } from '../lib/client';
import { uiText } from '../lib/i18n';
import type { Favorite } from '../lib/types';
import { onPinsChanged } from '../lib/pins';
import { orderLibraryRows } from '../lib/query';
import { dragPin } from './pin-order';
import { el } from './elements';
import { action, toast } from './dialogs';
import { iconButton } from './elements';
import { isDemo } from './library-state';

export function createCardPins(redraw: () => void) {
  let ids = new Set<string>();
  let revision = 0;

  async function read() {
    const version = ++revision;
    const pins = await listCardPins();
    if (version !== revision) return false;
    if (pins.length === ids.size && [...ids].every((id, i) => pins[i] === id)) return false;
    ids = new Set(pins);
    return true;
  }

  // 通知にIDやカード内容は含めない。デモでは端末のピンを読み書きしない。
  function start() {
    if (isDemo) return;
    const reload = () =>
      void action(async () => {
        if (await read()) redraw();
      });
    onPinsChanged(reload);
    window.addEventListener('storage', (event) => {
      if (event.key === displayKey) redraw();
    });
    window.addEventListener('focus', reload);
  }

  function button(id: string, title: string) {
    const pinned = ids.has(id);
    const label = pinned
      ? uiText('「{0}」のピン留めを解除', 'Unpin “{0}”', title)
      : uiText('「{0}」をピン留め', 'Pin “{0}”', title);
    const pin = iconButton(label, 'pin', () => {
      if (pin.disabled) return;
      const keyboard = pin.matches(':focus-visible');
      pin.disabled = true;
      void action(async () => {
        try {
          if (isDemo) {
            if (pinned) ids.delete(id);
            else ids = new Set([id, ...ids]);
          } else {
            await setCardPin(id, !pinned);
            await read();
          }
          redraw();
          if (keyboard && document.activeElement === document.body)
            document.querySelector<HTMLButtonElement>(`.card-pin[value="${CSS.escape(id)}"]`)?.focus();
          toast(
            isDemo
              ? uiText('デモでの変更は保存されません。', 'Changes in the demo won’t be saved.')
              : pinned
                ? uiText('ピン留めを解除しました', 'Card unpinned')
                : uiText('カードをピン留めしました', 'Card pinned'),
          );
        } finally {
          pin.disabled = false;
        }
      });
    });
    pin.classList.add('card-pin');
    pin.value = id;
    pin.setAttribute('aria-pressed', String(pinned));
    if (pinned && !isDemo && showPinnedFirst()) dragPin(pin, 'card');
    return pin;
  }

  // 検索結果だけを並べ直す。件数、通常カードの並び順、ページ送りの単位は変えない。
  function order(rows: Favorite[]) {
    if (!ids.size || !showPinnedFirst()) return rows;
    return orderLibraryRows(rows, ids);
  }

  return {
    start,
    read,
    order,
    button,
    pinned: (id: string) => ids.has(id),
    has: (id: string) => ids.has(id) && showPinnedFirst(),
  };
}

const displayKey = 'truefav:show-library-pins';
function showPinnedFirst() {
  try {
    return isDemo || localStorage.getItem(displayKey) !== 'off';
  } catch {
    return true;
  }
}
export function pinDisplaySetting(redraw: () => void) {
  const row = el('label', 'setting-row pin-display');
  const wording = el('span');
  wording.append(
    el('strong', '', uiText('ピン留めしたカードを一覧の先頭に表示', 'Show pinned cards first')),
    el(
      'small',
      '',
      uiText(
        '表示の切り替えはこのブラウザだけに適用します。同期を使うと、カードとマイタグのピン留めと順序が端末間で共有されます。',
        'This display choice stays in this browser. Sync shares pinned cards, pinned tags and their order across devices.',
      ),
    ),
  );
  const control = el('input', 'switch');
  control.type = 'checkbox';
  control.checked = showPinnedFirst();
  control.onchange = () =>
    void action(async () => {
      try {
        localStorage.setItem(displayKey, control.checked ? 'on' : 'off');
        redraw();
      } finally {
        control.checked = showPinnedFirst();
      }
    });
  row.append(wording, control);
  return row;
}
