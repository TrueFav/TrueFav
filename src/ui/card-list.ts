import { canSupplementWithEmbed } from '../lib/card-external';
import type { Favorite } from '../lib/types';

export type PreservedPlayer = { row: HTMLElement; player: Element };
type Entry = {
  row: HTMLElement;
  player: Element | null;
  card: Favorite;
  viewKey: string;
};

// 外部プレーヤーの中身は読まない。操作中の枠、広く見える枠、画面上端のカードの順で基準にする。
function visibleAnchor(entries: Iterable<Entry>) {
  let best: { id: string; row: HTMLElement; target: Element; top: number } | undefined;
  let score = -Infinity;
  for (const { card, row, player } of entries) {
    const frame = player?.querySelector('iframe');
    const target = frame ?? row;
    const { top, bottom } = target.getBoundingClientRect();
    const visible = Math.min(innerHeight, bottom) - Math.max(0, top);
    if (visible <= 0) continue;
    const candidate = { id: card.id, row, target, top };
    if (frame && frame === document.activeElement) return candidate;
    const priority = frame ? visible : -Math.abs(top);
    if (priority > score) {
      best = candidate;
      score = priority;
    }
  }
  return best;
}

function preservePlayer(old: Entry, card: Favorite): PreservedPlayer | undefined {
  const { row, player } = old;
  if (!player || old.card.kind !== card.kind || old.card.url !== card.url || !canSupplementWithEmbed(card))
    return;
  // iframe は親を外すだけでも再読み込みになる。同じ枠の周りだけを作り直す。
  for (const child of [...row.children]) if (child !== player) child.remove();
  return { row, player };
}

type MovableParent = HTMLElement & { moveBefore?(node: Node, before: Node | null): void };

function place(parent: MovableParent, row: HTMLElement, before: Element | null) {
  if (row === before) return;
  if (row.isConnected && parent.isConnected && typeof parent.moveBefore === 'function')
    parent.moveBefore(row, before);
  else parent.insertBefore(row, before);
}

// 移動APIのない端末でも基準のカード自体を抜き差ししない。順序の変わらない行には触れない。
function arrange(parent: HTMLElement, rows: HTMLElement[], anchor?: HTMLElement) {
  const at = anchor?.parentElement === parent ? rows.indexOf(anchor) : -1;
  for (let i = at - 1; i >= 0; i--) {
    if (rows[i].nextElementSibling !== rows[i + 1]) place(parent, rows[i], rows[i + 1]);
  }
  for (let i = at + 1; i < rows.length; i++) {
    const next = i ? rows[i - 1].nextElementSibling : parent.firstElementChild;
    place(parent, rows[i], next);
  }
}

// 一覧に出したカードだけを保持する。カード以外に表示を左右する設定や検索条件は呼び出し元が渡す。
export function createCardList<T = void>(
  list: HTMLElement,
  release?: (row: HTMLElement, replacing: boolean) => T,
) {
  let current = new Map<string, Entry>();
  let groupRow: HTMLElement | undefined;
  function beginDraw(keepPosition: boolean) {
    const previous = current;
    const anchor = visibleAnchor(previous.values());
    const rows: HTMLElement[] = [];
    current = new Map();

    // 同期で追加された分だけ表示を延ばす。大量の取り込みで全件を描画しないよう、次の1ページまで。
    function extendLimit(items: readonly Favorite[], limit: number, pageSize: number) {
      if (!keepPosition || !anchor || items.length <= limit) return limit;
      const index = items.findIndex((item) => item.id === anchor.id);
      return index >= limit && index < limit + pageSize ? index + 1 : limit;
    }

    function rowFor(
      card: Favorite,
      viewKey: string,
      build: (preserved?: PreservedPlayer, resources?: T) => HTMLElement,
      allowPlayer = true,
    ) {
      const old = previous.get(card.id);
      previous.delete(card.id);
      // 全件を再読込すると参照が変わる。更新時刻だけに頼らず、同時刻の編集も比較する。
      if (
        old &&
        (!old.player || allowPlayer) &&
        old.viewKey === viewKey &&
        (old.card === card || JSON.stringify(old.card) === JSON.stringify(card))
      ) {
        current.set(card.id, old);
        return old.row;
      }
      const resources = old && release?.(old.row, true);
      const row = build(old && allowPlayer ? preservePlayer(old, card) : undefined, resources);
      const player = row.querySelector(':scope > truefav-preview, :scope > truefav-short-link');
      current.set(card.id, { row, player, card, viewKey });
      return row;
    }

    function show(group?: { container: HTMLElement; count: number }) {
      for (const { row } of previous.values()) release?.(row, false);
      const retained = new Set<Element>(rows);
      // ピンの段をまたぐ場合も、行の移動が済むまで元の親を切り離さない。
      for (const child of [...list.children]) if (child !== groupRow && !retained.has(child)) child.remove();
      if (groupRow) for (const child of [...groupRow.children]) if (!retained.has(child)) child.remove();
      if (group) {
        const { container, count } = group;
        if (!container.parentElement) list.prepend(container);
        arrange(container, rows.slice(0, count), anchor?.row);
        arrange(list, [container, ...rows.slice(count)], anchor?.row);
      } else {
        arrange(list, rows, anchor?.row);
      }
      if (groupRow !== group?.container) groupRow?.remove();
      groupRow = group?.container;
      if (keepPosition && anchor) {
        const target = anchor.target.isConnected ? anchor.target : current.get(anchor.id)?.row;
        if (target) {
          const delta = target.getBoundingClientRect().top - anchor.top;
          if (Math.abs(delta) >= 1) window.scrollBy({ top: delta, behavior: 'instant' });
        }
      }
    }

    return { rowFor, rows, show, extendLimit };
  }

  // 同期時の基準と同じカードを使う。次回はプレーヤーが読み込まれる前にカードの位置を合わせる。
  function capture() {
    const anchor = visibleAnchor(current.values());
    if (!anchor) return;
    const { card, row } = current.get(anchor.id)!;
    return { id: card.id, savedAt: card.savedAt, top: row.getBoundingClientRect().top, count: current.size };
  }

  return { beginDraw, capture, row: (id: string) => current.get(id)?.row };
}
