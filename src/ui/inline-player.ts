import type { PlayerPolicy } from '../integrations/embeds/contract';
import { mountPlayer } from './player-load';

interface Place {
  view: HTMLElement;
  signal: AbortSignal;
  manual: boolean;
  active(): boolean;
  visible(): boolean;
  attached(frame: HTMLIFrameElement): void;
  loaded(): void;
  warning(message?: string): void;
  failed(message: string): void;
  paused(message: string): void;
  checkVisibility(): void;
  lost(): void;
}

// 一覧に接続中の枠だけを、同じカードの詳細に貸す。別の許可や別の投稿には使わない。
const available = new Map<string, (detail: Place, dialog: HTMLDialogElement) => boolean>();
const playing = new WeakSet<HTMLIFrameElement>();

export function isPlaying(frame: HTMLIFrameElement) {
  return playing.has(frame);
}

function move(frame: HTMLIFrameElement, view: HTMLElement) {
  const parent = view as HTMLElement & { moveBefore?(node: Node, before: Node | null): void };
  if (!frame.isConnected || !view.isConnected || !parent.moveBefore) return false;
  try {
    // append で移すと iframe が再読み込みされ、再生位置も失われる。
    parent.moveBefore(frame, null);
    return true;
  } catch {
    return false;
  }
}

export async function mountInlinePlayer(
  policy: PlayerPolicy,
  frame: HTMLIFrameElement,
  key: string,
  place: Place,
) {
  const dialog = place.view.closest('dialog');
  const reuse = policy.reuseInDetail && !place.manual;
  if (reuse && dialog && available.get(key)?.(place, dialog)) return;

  const session = new AbortController();
  const places = new Set([place]);
  let current = place;
  let loaded = false;
  let warning: string | undefined;

  function leave(owner: Place) {
    if (!places.delete(owner)) return;
    if (available.get(key) === borrow && owner === place) available.delete(key);
    if (!places.size) {
      session.abort();
      frame.remove();
    } else if (owner === current) {
      current = place;
      // 詳細が close を経ずに差し替わった場合は、一覧の次回表示時に作り直す。
      if (!move(frame, place.view)) place.lost();
      else place.checkVisibility();
    }
  }

  function borrow(detail: Place, box: HTMLDialogElement) {
    if (current !== place || !move(frame, detail.view)) return false;
    places.add(detail);
    current = detail;
    detail.attached(frame);
    if (loaded) detail.loaded();
    if (warning) detail.warning(warning);
    const restore = () => leave(detail);
    detail.signal.addEventListener('abort', restore, { once: true });
    // ダイアログの通常の close 処理が DOM を外すより先に返す。
    box.addEventListener('close', restore, { once: true, capture: true, signal: detail.signal });
    return true;
  }

  place.signal.addEventListener('abort', () => leave(place), { once: true });
  frame.addEventListener(
    'load',
    () => {
      loaded = true;
      for (const owner of places) owner.loaded();
    },
    { once: true, signal: session.signal },
  );
  await mountPlayer(policy, frame, {
    signal: session.signal,
    manual: place.manual,
    active: () => current.active(),
    visible: () => current.visible(),
    playback(active) {
      if (active) playing.add(frame);
      else playing.delete(frame);
      // 詳細への貸出中は返却時に一覧の解放条件を確認する。
      if (current === place) place.checkVisibility();
    },
    attach() {
      place.view.append(frame);
      place.attached(frame);
      if (reuse && !dialog) available.set(key, borrow);
    },
    paused: place.paused,
    warning(message) {
      warning = message;
      for (const owner of places) owner.warning(message);
    },
    failed(message) {
      for (const owner of [...places]) owner.failed(message);
    },
  });
}
