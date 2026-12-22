import { listCardPins, setCardPin } from '../lib/client';
import { uiText } from '../lib/i18n';
import type { Favorite } from '../lib/types';
import { action, toast } from './dialogs';
import { iconButton } from './elements';
import { isDemo } from './library-state';

export function createCardPins(redraw: () => void) {
  let ids = new Set<string>();
  let revision = 0;
  let channel: BroadcastChannel | undefined;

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
    try {
      channel = new BroadcastChannel('truefav-library-card-pins');
      channel.onmessage = reload;
    } catch {
      window.addEventListener('focus', reload);
    }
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
            channel?.postMessage('changed');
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
                : uiText(
                    'この端末の一覧の先頭に固定しました',
                    'Pinned to the top of this library on this device',
                  ),
          );
        } finally {
          pin.disabled = false;
        }
      });
    });
    pin.classList.add('card-pin');
    pin.value = id;
    pin.setAttribute('aria-pressed', String(pinned));
    return pin;
  }

  // 検索結果だけを並べ直す。件数、通常カードの並び順、ページ送りの単位は変えない。
  function order(rows: Favorite[]) {
    if (!ids.size) return rows;
    const top = new Map<string, Favorite>();
    const rest = rows.filter((row) => {
      if (!ids.has(row.id)) return true;
      top.set(row.id, row);
      return false;
    });
    const first: Favorite[] = [];
    for (const id of ids) {
      const row = top.get(id);
      if (row) first.push(row);
    }
    return first.concat(rest);
  }

  return { start, read, order, button, has: (id: string) => ids.has(id) };
}
